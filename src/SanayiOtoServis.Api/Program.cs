using System.Security.Claims;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;
using SanayiOtoServis.Api.Features;

var builder = WebApplication.CreateBuilder(args);
if (string.Equals(builder.Configuration["LOG_FORMAT"], "json", StringComparison.OrdinalIgnoreCase))
{
    builder.Logging.ClearProviders();
    builder.Logging.AddJsonConsole(options =>
    {
        options.IncludeScopes = true;
        options.UseUtcTimestamp = true;
        options.TimestampFormat = "yyyy-MM-ddTHH:mm:ss.fffZ";
    });
}
var connectionString = builder.Configuration.GetConnectionString("Main")
    ?? Environment.GetEnvironmentVariable("DATABASE_URL")
    ?? "Host=localhost;Port=5432;Database=oto_servis;Username=postgres;Password=postgres";

builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<TenantScope>();
builder.Services.AddSingleton<RequestMetrics>();
builder.Services.AddSingleton<RealtimeStream>();
builder.Services.AddSingleton<MaintenanceState>();
builder.Services.AddSingleton<IDocumentStorage, LocalPrivateDocumentStorage>();
builder.Services.AddSingleton<PasswordVaultService>();
builder.Services.AddSingleton<MfaSecretProtector>();
builder.Services.AddSingleton<MfaChallengeService>();
builder.Services.AddHealthChecks()
    .AddCheck<DatabaseHealthCheck>("database")
    .AddCheck<DocumentStorageHealthCheck>("documents");
var dataProtectionPath = builder.Configuration["DATA_PROTECTION_PATH"];
if (string.IsNullOrWhiteSpace(dataProtectionPath))
    dataProtectionPath = Path.Combine(builder.Environment.ContentRootPath, ".data-protection-keys");
Directory.CreateDirectory(dataProtectionPath);
builder.Services.AddDataProtection().PersistKeysToFileSystem(new DirectoryInfo(dataProtectionPath)).SetApplicationName("SanayiOtoServis");
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownIPNetworks.Clear();
    options.KnownProxies.Clear();
    // Only the Compose network that hosts nginx may set X-Forwarded-*.
    // Trusting every proxy would let a client spoof its address with a crafted
    // X-Forwarded-For header and evade the per-IP rate limiter.
    var trustedNetworks = builder.Configuration["FORWARDED_TRUSTED_NETWORKS"];
    if (string.IsNullOrWhiteSpace(trustedNetworks))
        trustedNetworks = "172.28.0.0/24";
    foreach (var cidr in trustedNetworks.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
    {
        if (!System.Net.IPNetwork.TryParse(cidr, out var network))
            throw new InvalidOperationException($"FORWARDED_TRUSTED_NETWORKS geçersiz CIDR değeri: {cidr}");
        options.KnownIPNetworks.Add(network);
    }
});
builder.Services.AddDbContext<AppDbContext>(options => options.UseNpgsql(connectionString));
builder.Services.ConfigureHttpJsonOptions(options => options.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));
// __Host- cookies are only accepted by browsers over HTTPS and cannot be scoped by
// a parent domain. Development keeps the plain name so HTTP localhost workflows
// continue to work without special browser flags.
var sessionCookieName = builder.Environment.IsDevelopment() ? "oto-servis-session" : "__Host-oto-servis-session";
builder.Services.AddAuthentication("app-cookie").AddCookie("app-cookie", options =>
{
    options.Cookie.Name = sessionCookieName;
    options.Cookie.HttpOnly = true;
    options.Cookie.Path = "/";
    options.Cookie.SameSite = SameSiteMode.Lax;
    options.Cookie.SecurePolicy = builder.Environment.IsDevelopment() ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
    // Absolute, role-based lifetimes are set at sign-in. Disabling sliding renewal
    // prevents a privileged session from silently living forever.
    options.ExpireTimeSpan = TimeSpan.FromDays(14);
    options.SlidingExpiration = false;
    options.Events.OnRedirectToLogin = context => { context.Response.StatusCode = StatusCodes.Status401Unauthorized; return Task.CompletedTask; };
    options.Events.OnRedirectToAccessDenied = context => { context.Response.StatusCode = StatusCodes.Status403Forbidden; return Task.CompletedTask; };
}).AddCookie("support-return", options =>
{
    // Keeps the platform operator's own principal while a support session is active so that
    // logging out of the support session restores the previous account instead of the login screen.
    options.Cookie.Name = builder.Environment.IsDevelopment() ? "oto-servis-support-return" : "__Host-oto-servis-support-return";
    options.Cookie.HttpOnly = true;
    options.Cookie.Path = "/";
    options.Cookie.SameSite = SameSiteMode.Lax;
    options.Cookie.SecurePolicy = builder.Environment.IsDevelopment() ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
    options.ExpireTimeSpan = TimeSpan.FromHours(12);
    options.SlidingExpiration = false;
    options.Events.OnRedirectToLogin = context => { context.Response.StatusCode = StatusCodes.Status401Unauthorized; return Task.CompletedTask; };
    options.Events.OnRedirectToAccessDenied = context => { context.Response.StatusCode = StatusCodes.Status403Forbidden; return Task.CompletedTask; };
});
builder.Services.AddAuthorization(options =>
{
    options.AddPolicy("Shop", policy => policy.RequireAuthenticatedUser().RequireClaim("app_role", "Shop").RequireClaim("tenant_id"));
    options.AddPolicy("Portal", policy => policy.RequireAuthenticatedUser().RequireClaim("app_role", "Portal"));
    options.AddPolicy("PlatformOwner", policy => policy.RequireAuthenticatedUser().RequireClaim("platform_owner", "true"));
    options.AddPolicy("Manager", policy => policy.RequireAuthenticatedUser().RequireAssertion(context => context.User.HasClaim("app_role", "Shop") && context.User.FindFirst("membership_role")?.Value is "Owner" or "Manager"));
    options.AddPolicy("Owner", policy => policy.RequireAuthenticatedUser().RequireAssertion(context => context.User.HasClaim("app_role", "Shop") && context.User.FindFirst("membership_role")?.Value is "Owner"));
    options.AddPolicy("Finance", policy => policy.RequireAuthenticatedUser().RequireAssertion(context => context.User.HasClaim("app_role", "Shop") && context.User.FindFirst("membership_role")?.Value is "Owner" or "Manager" or "Accountant"));
});
var allowedOrigins = (builder.Configuration["CLIENT_ORIGIN"] ?? "http://localhost:5173,http://localhost:8081")
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
builder.Services.AddCors(options => options.AddPolicy("client", policy => policy.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()));
var apiRateLimitPerMinute = int.TryParse(builder.Configuration["RATE_LIMIT_API_PER_MINUTE"], out var configuredRateLimit)
    ? Math.Clamp(configuredRateLimit, 10, 10_000)
    : 300;
// Endpoint-specific policies are not affected by the global API budget above, so
// each one is configurable separately. The defaults keep production strict; the
// E2E suite (one IP, many logins/imports) raises them through the environment.
var authRateLimitPerMinute = int.TryParse(builder.Configuration["RATE_LIMIT_AUTH_PER_MINUTE"], out var configuredAuthRateLimit)
    ? Math.Clamp(configuredAuthRateLimit, 1, 10_000)
    : 10;
var importRateLimitPerMinute = int.TryParse(builder.Configuration["RATE_LIMIT_IMPORT_PER_MINUTE"], out var configuredImportRateLimit)
    ? Math.Clamp(configuredImportRateLimit, 1, 10_000)
    : 20;
var privacyRateLimitPerMinute = int.TryParse(builder.Configuration["RATE_LIMIT_PRIVACY_PER_MINUTE"], out var configuredPrivacyRateLimit)
    ? Math.Clamp(configuredPrivacyRateLimit, 1, 10_000)
    : 10;
builder.Services.AddRateLimiter(options =>
{
    options.AddPolicy("auth", context => RateLimitPartition.GetFixedWindowLimiter(context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions { PermitLimit = authRateLimitPerMinute, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    // Spreadsheet parsing and bulk writes are intentionally slower than normal API
    // calls; keep a separate budget so an import cannot consume the whole API limit.
    options.AddPolicy("import", context => RateLimitPartition.GetFixedWindowLimiter(context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions { PermitLimit = importRateLimitPerMinute, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    // KVKK export/anonymization is a sensitive, low-frequency operation; keep a
    // separate budget so a repeated export cannot exhaust the normal API limit.
    options.AddPolicy("privacy", context => RateLimitPartition.GetFixedWindowLimiter(context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions { PermitLimit = privacyRateLimitPerMinute, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    // Health probes must not consume the general API budget; a failing database
    // should be visible to the monitor, not hidden behind a 429 from the monitor itself.
    options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(context =>
    {
        if (context.Request.Path.StartsWithSegments("/api/v1/health"))
            return RateLimitPartition.GetNoLimiter("health");
        return RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = apiRateLimitPerMinute,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            });
    });
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = async (context, cancellationToken) =>
    {
        context.HttpContext.Response.Headers["Retry-After"] = "60";
        var logger = context.HttpContext.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("RateLimiter");
        logger.LogWarning("Rate limit exceeded for {Method} {Path} from {RemoteIp} request={RequestId}",
            context.HttpContext.Request.Method,
            context.HttpContext.Request.Path,
            context.HttpContext.Connection.RemoteIpAddress,
            context.HttpContext.TraceIdentifier);
        await context.HttpContext.Response.WriteAsJsonAsync(new
        {
            message = "Çok fazla istek gönderildi. Lütfen kısa bir süre sonra tekrar deneyin."
        }, cancellationToken);
    };
});
builder.Services.AddHostedService<BillingWorker>();
builder.Services.AddHostedService<EmailOutboxWorker>();
builder.Services.AddHostedService<MaintenanceReminderWorker>();
builder.Services.AddHostedService<AppointmentReminderWorker>();
builder.Services.AddHostedService<SmsOutboxWorker>();
builder.Services.AddHttpClient("sms", client => client.Timeout = TimeSpan.FromSeconds(20));
builder.Services.AddSingleton<ISmsSender, WebhookSmsSender>();
builder.Services.AddSingleton<IPaymentGateway, UnconfiguredPaymentGateway>();

var app = builder.Build();
const string ContentSecurityPolicy = "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'";
app.Use(async (context, next) =>
{
    var started = System.Diagnostics.Stopwatch.GetTimestamp();
    var incomingRequestId = context.Request.Headers["X-Request-Id"].ToString().Trim();
    if (incomingRequestId.Length is > 0 and <= 128 && !incomingRequestId.Any(char.IsControl))
        context.TraceIdentifier = incomingRequestId;
    context.Response.Headers["X-Request-Id"] = context.TraceIdentifier;
    try
    {
        await next();
    }
    finally
    {
        var elapsed = System.Diagnostics.Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        context.RequestServices.GetRequiredService<RequestMetrics>().Record(DateTimeOffset.UtcNow, context.Request.Method, context.Request.Path, context.Response.StatusCode, context.TraceIdentifier);
        app.Logger.LogInformation("HTTP {Method} {Path} {StatusCode} {ElapsedMs}ms request={RequestId}",
            context.Request.Method, context.Request.Path, context.Response.StatusCode, Math.Round(elapsed), context.TraceIdentifier);
    }
});
app.UseForwardedHeaders();
app.UseExceptionHandler(error => error.Run(async context =>
{
    var exception = context.Features.Get<Microsoft.AspNetCore.Diagnostics.IExceptionHandlerFeature>()?.Error;
    var badRequest = exception is BadHttpRequestException { StatusCode: >= 400 and < 500 };
    var status = badRequest ? ((BadHttpRequestException)exception!).StatusCode : StatusCodes.Status500InternalServerError;
    var traceId = System.Diagnostics.Activity.Current?.Id ?? context.TraceIdentifier;
    context.Response.StatusCode = status;
    context.Response.ContentType = "application/problem+json";
    await context.Response.WriteAsJsonAsync(new
    {
        title = badRequest ? "İstek biçimi geçersiz" : "Beklenmeyen sunucu hatası",
        detail = badRequest ? "Gönderilen JSON veya enum değeri geçersiz. Form bilgilerini kontrol edip tekrar deneyin." : "İşlem tamamlanamadı. Destek ekibine izleme kimliğini iletebilirsiniz.",
        status,
        traceId
    });
}));
app.Use(async (context, next) =>
{
    context.Response.OnStarting(() =>
    {
        context.Response.Headers["X-Content-Type-Options"] = "nosniff";
        context.Response.Headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
        context.Response.Headers["X-Frame-Options"] = "DENY";
        context.Response.Headers["Cross-Origin-Opener-Policy"] = "same-origin";
        context.Response.Headers["Content-Security-Policy"] = ContentSecurityPolicy;
        context.Response.Headers["Permissions-Policy"] = "camera=(self), microphone=(), geolocation=()";
        if (!app.Environment.IsDevelopment() && context.Request.IsHttps)
            context.Response.Headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
        if (context.Request.Path.StartsWithSegments("/api")) context.Response.Headers["Cache-Control"] = "private, no-store";
        return Task.CompletedTask;
    });
    var origin = context.Request.Headers["Origin"].ToString();
    var isWrite = !HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method) && !HttpMethods.IsOptions(context.Request.Method);
    if (isWrite && context.Request.Path.StartsWithSegments("/api") && context.Request.Path.Value?.EndsWith("/payments/webhook", StringComparison.OrdinalIgnoreCase) != true && !string.IsNullOrWhiteSpace(origin) && !allowedOrigins.Contains(origin, StringComparer.OrdinalIgnoreCase))
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        await context.Response.WriteAsJsonAsync(new { message = "İstek kaynağı izinli değil." }, context.RequestAborted);
        return;
    }
    await next();
});
// Count every API request before CSRF/session work so that a flood of invalid
// CSRF requests cannot bypass the general budget.
app.UseRateLimiter();
app.UseCors("client");
app.Use(async (context, next) =>
{
    var sessionPresent = context.Request.Cookies.ContainsKey(sessionCookieName);
    if (sessionPresent) Csrf.EnsureCookie(context);

    var isWrite = !HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method) && !HttpMethods.IsOptions(context.Request.Method);
    if (isWrite && sessionPresent && context.Request.Path.StartsWithSegments("/api") && !IsCsrfExempt(context.Request.Path)
        && !Csrf.IsValid(context))
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        await context.Response.WriteAsJsonAsync(new { message = "Güvenlik doğrulaması başarısız. Sayfayı yenileyip tekrar deneyin." }, context.RequestAborted);
        return;
    }
    await next();
});
app.UseAuthentication();
app.Use(async (context, next) =>
{
    var tenant = context.RequestServices.GetRequiredService<TenantScope>();
    var tenantClaim = context.User.FindFirstValue("tenant_id");
    tenant.TenantId = Guid.TryParse(tenantClaim, out var tenantId) ? tenantId : null;
    var userClaim = context.User.FindFirstValue(ClaimTypes.NameIdentifier);
    tenant.UserId = Guid.TryParse(userClaim, out var userId) ? userId : null;
    if (tenant.TenantId is Guid overrideTenant)
    {
        var overrideDb = context.RequestServices.GetRequiredService<AppDbContext>();
        var overrideRows = await overrideDb.TenantFeatureOverrides.AsNoTracking()
            .Where(x => x.TenantId == overrideTenant)
            .Select(x => new { x.FeatureCode, x.IsEnabled })
            .ToListAsync(context.RequestAborted);
        tenant.FeatureOverrides = overrideRows.ToDictionary(x => x.FeatureCode, x => x.IsEnabled, StringComparer.OrdinalIgnoreCase);
    }
    if (tenant.TenantId is Guid branchTenant && context.User.FindFirstValue("app_role") == "Shop")
    {
        var branchDb = context.RequestServices.GetRequiredService<AppDbContext>();
        var branchIds = await branchDb.Branches.AsNoTracking()
            .Where(x => x.TenantId == branchTenant && x.IsActive)
            .OrderBy(x => x.CreatedAt).ThenBy(x => x.Name)
            .Select(x => x.Id).ToListAsync(context.RequestAborted);
        tenant.DefaultBranchId = branchIds.Count > 0 ? branchIds[0] : null;
        var membershipRole = context.User.FindFirstValue("membership_role");
        var privileged = membershipRole is null or "Owner" or "Manager" or "Accountant";
        HashSet<Guid> allowed;
        if (privileged) allowed = [.. branchIds];
        else
        {
            var assigned = await branchDb.MembershipBranches.AsNoTracking()
                .Where(x => x.TenantId == branchTenant && x.UserId == tenant.UserId)
                .Select(x => x.BranchId).ToListAsync(context.RequestAborted);
            allowed = assigned.Count > 0 ? [.. branchIds.Where(assigned.Contains)] : [.. branchIds];
        }
        tenant.AllowedBranchIds = allowed;
        var requested = context.Request.Headers["X-Branch-Id"].ToString().Trim();
        var fallback = allowed.FirstOrDefault();
        if (string.Equals(requested, "all", StringComparison.OrdinalIgnoreCase))
        {
            tenant.BranchId = privileged ? null : (fallback == Guid.Empty ? null : fallback);
        }
        else if (Guid.TryParse(requested, out var requestedBranch))
        {
            if (!allowed.Contains(requestedBranch))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                await context.Response.WriteAsJsonAsync(new { message = "Seçilen şube bu hesap için yetkili değil." }, context.RequestAborted);
                return;
            }
            tenant.BranchId = requestedBranch;
        }
        else
        {
            tenant.BranchId = privileged ? null : (fallback == Guid.Empty ? null : fallback);
        }
    }

    if (!IsSessionStampExempt(context.Request.Path) && tenant.UserId is Guid activeUser)
    {
        var db = context.RequestServices.GetRequiredService<AppDbContext>();
        var stamp = context.User.FindFirstValue("session_stamp");
        var sessionValid = !string.IsNullOrWhiteSpace(stamp) && await db.Users.AsNoTracking()
            .AnyAsync(x => x.Id == activeUser && x.SessionStamp == stamp, context.RequestAborted);
        if (!sessionValid)
        {
            await context.SignOutAsync("app-cookie");
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            await context.Response.WriteAsJsonAsync(new { message = "Oturumunuzun süresi doldu. Lütfen yeniden giriş yapın." }, context.RequestAborted);
            return;
        }

        if (context.User.FindFirstValue("app_role") == "Shop" && tenant.TenantId is Guid activeTenant)
        {
            var member = await db.Memberships.IgnoreQueryFilters().AnyAsync(x => x.TenantId == activeTenant && x.UserId == activeUser && x.IsActive, context.RequestAborted);
            if (!member)
            {
                await context.SignOutAsync("app-cookie");
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                await context.Response.WriteAsJsonAsync(new { message = "İşletme üyeliğiniz kaldırılmış veya devre dışı bırakılmış." }, context.RequestAborted);
                return;
            }

            // Platform lifecycle: a suspended business stays readable but cannot write;
            // a closed business cannot use the app at all. Auth endpoints (logout, MFA,
            // password) stay reachable so the user can always sign out.
            var businessStatus = await db.Businesses.AsNoTracking().Where(x => x.Id == activeTenant).Select(x => x.Status).SingleOrDefaultAsync(context.RequestAborted);
            var isAuthPath = context.Request.Path.StartsWithSegments("/api/v1/auth");
            var isReadRequest = HttpMethods.IsGet(context.Request.Method) || HttpMethods.IsHead(context.Request.Method) || HttpMethods.IsOptions(context.Request.Method);
            if (!isAuthPath && businessStatus == "Closed")
            {
                await context.SignOutAsync("app-cookie");
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                await context.Response.WriteAsJsonAsync(new { message = "İşletme hesabı kapatıldı. Platform yöneticisiyle iletişime geçin." }, context.RequestAborted);
                return;
            }
            if (!isAuthPath && !isReadRequest && businessStatus == "Suspended")
            {
                context.Response.StatusCode = StatusCodes.Status423Locked;
                await context.Response.WriteAsJsonAsync(new { message = "İşletme hesabı askıya alındı; şu anda yalnızca görüntüleme yapılabilir." }, context.RequestAborted);
                return;
            }
        }
    }
    await next();
});
app.UseAuthorization();
// Maintenance mode blocks writes for everyone except platform owners. Reads, auth
// (so users can always sign out), health probes and the payment webhook stay open.
app.Use(async (context, next) =>
{
    var maintenance = context.RequestServices.GetRequiredService<MaintenanceState>();
    var isWrite = !HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method) && !HttpMethods.IsOptions(context.Request.Method);
    if (maintenance.IsActiveAt(DateTimeOffset.UtcNow) && isWrite && context.User.Identity?.IsAuthenticated == true
        && !context.User.HasClaim("platform_owner", "true")
        && !context.Request.Path.StartsWithSegments("/api/v1/auth")
        && !context.Request.Path.StartsWithSegments("/api/v1/health")
        && !context.Request.Path.StartsWithSegments("/api/v1/payments/webhook"))
    {
        context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
        await context.Response.WriteAsJsonAsync(new { message = maintenance.Message ?? "Sistem bakımda. Kısa süre içinde tekrar deneyin." }, context.RequestAborted);
        return;
    }
    await next();
});
app.Use(async (context, next) =>
{
    var path = context.Request.Path.Value ?? "";
    var isShop = context.User.FindFirstValue("app_role") == "Shop";
    var isRead = HttpMethods.IsGet(context.Request.Method) || HttpMethods.IsHead(context.Request.Method) || HttpMethods.IsOptions(context.Request.Method);
    var isCheckout = path.StartsWith("/api/v1/billing/invoices/", StringComparison.OrdinalIgnoreCase) && path.EndsWith("/checkout", StringComparison.OrdinalIgnoreCase);
    if (!isShop || path.StartsWith("/api/v1/auth", StringComparison.OrdinalIgnoreCase) || path.EndsWith("/payments/webhook", StringComparison.OrdinalIgnoreCase))
    {
        await next();
        return;
    }

    var requiredFeature = RequiredPlanFeature(path);
    if (requiredFeature is null && (isRead || isCheckout))
    {
        await next();
        return;
    }

    var tenantScope = context.RequestServices.GetRequiredService<TenantScope>();
    var tenantId = tenantScope.TenantId;
    var db = context.RequestServices.GetRequiredService<AppDbContext>();
    var subscription = await db.Subscriptions.IgnoreQueryFilters().Where(x => x.TenantId == tenantId).OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync(context.RequestAborted);

    if (requiredFeature is not null && !tenantScope.HasFeature(subscription?.PlanCode, requiredFeature))
    {
        var planName = SubscriptionPlans.NameOf(subscription?.PlanCode) ?? "Başlangıç";
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        await context.Response.WriteAsJsonAsync(new { message = $"Bu özellik {planName} planına dahil değil. Planınızı yükseltmek için Abonelik ekranını açın." }, context.RequestAborted);
        return;
    }

    if (isRead || isCheckout)
    {
        await next();
        return;
    }

    var locked = subscription?.Status == SubscriptionStatus.ReadOnly;
    if (subscription?.Status == SubscriptionStatus.PastDue)
    {
        locked = await db.Invoices.IgnoreQueryFilters().Where(x => x.TenantId == tenantId && x.SubscriptionId == subscription.Id && x.Status != InvoiceStatus.Paid && x.Status != InvoiceStatus.Void)
            .AnyAsync(x => x.DueAt.AddDays(3) < DateTimeOffset.UtcNow, context.RequestAborted);
        if (locked) { subscription.Status = SubscriptionStatus.ReadOnly; await db.SaveChangesAsync(context.RequestAborted); }
    }
    if (locked)
    {
        context.Response.StatusCode = StatusCodes.Status423Locked;
        await context.Response.WriteAsJsonAsync(new { message = "Ödeme gecikmesi nedeniyle işletme hesabı salt okunur. Faturalama ekranını açıp ödemenizi tamamlayın." }, context.RequestAborted);
        return;
    }
    await next();
});

var api = app.MapGroup("/api/v1");
api.MapGet("/health", () => Results.Ok(new { status = "ok", service = "sanayi-oto-servis-api" })).AllowAnonymous();
api.MapHealthChecks("/health/ready", new Microsoft.AspNetCore.Diagnostics.HealthChecks.HealthCheckOptions
{
    Predicate = _ => true,
    ResponseWriter = async (context, report) =>
    {
        context.Response.ContentType = "application/json";
        await context.Response.WriteAsJsonAsync(new
        {
            status = report.Status.ToString(),
            checks = report.Entries.Select(x => new
            {
                name = x.Key,
                status = x.Value.Status.ToString(),
                description = x.Value.Description
            })
        });
    }
}).AllowAnonymous();
api.MapGet("/me", async (HttpContext context, AppDbContext db, TenantScope tenant, MaintenanceState maintenance) =>
{
    var role = context.User.FindFirstValue("app_role");
    Subscription? subscription = null;
    if (role == "Shop" && Guid.TryParse(context.User.FindFirstValue("tenant_id"), out _))
        subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
    var planCode = role == "Shop" ? subscription?.PlanCode ?? SubscriptionPlans.All[0].Code : null;
    var now = DateTimeOffset.UtcNow;
    var paymentRequired = role == "Shop" && subscription is not null && subscription.MonthlyPrice > 0
        && subscription.Status != SubscriptionStatus.Cancelled
        && (subscription.Status is SubscriptionStatus.PastDue or SubscriptionStatus.ReadOnly
            || (subscription.Status == SubscriptionStatus.Trial && subscription.TrialEndsAt <= now));
    var planFeatures = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    if (planCode is not null) foreach (var feature in SubscriptionPlans.FeaturesFor(planCode)) planFeatures.Add(feature);
    if (role == "Shop")
        foreach (var (feature, enabled) in tenant.FeatureOverrides)
        {
            if (enabled) planFeatures.Add(feature);
            else planFeatures.Remove(feature);
        }
    var branches = new List<BranchSummaryDto>();
    if (role == "Shop")
        branches = await db.Branches.AsNoTracking().Where(x => tenant.AllowedBranchIds.Contains(x.Id))
            .OrderBy(x => x.CreatedAt).Select(x => new BranchSummaryDto(x.Id, x.Name, x.City, x.District, x.IsActive)).ToListAsync();
    var purchaseApprovalLimit = role == "Shop" && tenant.TenantId is Guid limitTenant
        ? await db.Businesses.Where(x => x.Id == limitTenant).Select(x => x.PurchaseApprovalLimit).SingleOrDefaultAsync()
        : 0m;
    return Results.Ok(new
    {
        userId = context.User.FindFirstValue(ClaimTypes.NameIdentifier),
        displayName = context.User.FindFirstValue(ClaimTypes.Name),
        email = context.User.FindFirstValue(ClaimTypes.Email),
        role,
        tenantId = context.User.FindFirstValue("tenant_id"),
        membershipRole = context.User.FindFirstValue("membership_role"),
        platformOwner = context.User.HasClaim("platform_owner", "true"),
        supportSession = context.User.HasClaim(x => x.Type == "support_actor_id"),
        supportReason = context.User.FindFirstValue("support_reason"),
        planCode,
        planName = SubscriptionPlans.NameOf(planCode),
        billingCycle = subscription?.BillingCycle,
        planFeatures,
        maxUsers = planCode is null ? null : SubscriptionPlans.MaxUsersFor(planCode),
        branches,
        branchId = tenant.BranchId,
        defaultBranchId = tenant.DefaultBranchId,
        purchaseApprovalLimit,
        maintenanceActive = maintenance.IsActiveAt(DateTimeOffset.UtcNow),
        maintenanceMessage = maintenance.Message,
        maintenanceStartsAt = maintenance.StartsAt,
        maintenanceEndsAt = maintenance.EndsAt,
        subscriptionStatus = subscription?.Status.ToString(),
        trialEndsAt = subscription?.TrialEndsAt,
        paymentRequired,
        readOnly = subscription?.Status == SubscriptionStatus.ReadOnly
    });
}).RequireAuthorization();
api.MapAuthEndpoints();
api.MapWorkshopEndpoints();
api.MapTemplateEndpoints();
api.MapMaintenanceEndpoints();
api.MapSearchEndpoints();
api.MapNotificationEndpoints();
api.MapPurchaseOrderEndpoints();
api.MapPrivacyEndpoints();
api.MapDataImportEndpoints();
api.MapOperationsEndpoints();
api.MapReportsEndpoints();
api.MapPlatformHealthEndpoints();
api.MapPlatformControlsEndpoints();
api.MapBranchEndpoints();
api.MapSupportEndpoints();
api.MapStockTransferEndpoints();
api.MapLaborServiceEndpoints();
api.MapAnnouncementEndpoints();
api.MapRealtimeEndpoints();
api.MapTeamEndpoints();
api.MapPortalEndpoints();
api.MapProfileEndpoints();
api.MapPlatformEndpoints();
PaymentWebhookEndpoints.Map(api);

// Login/registration and challenge-token endpoints must work before a valid session
// exists. Everything else, including MFA management, is subject to session-stamp
// invalidation after a password reset or forced logout.
static bool IsSessionStampExempt(PathString path) =>
    path.StartsWithSegments("/api/v1/auth/login")
    || path.StartsWithSegments("/api/v1/auth/logout")
    || path.StartsWithSegments("/api/v1/auth/portal-register")
    || path.StartsWithSegments("/api/v1/auth/portal-claim")
    || path.StartsWithSegments("/api/v1/auth/team-register")
    || path.StartsWithSegments("/api/v1/auth/mfa/verify")
    || path.StartsWithSegments("/api/v1/auth/mfa/enable");

static bool IsCsrfExempt(PathString path) =>
    path.StartsWithSegments("/api/v1/auth/login")
    || path.StartsWithSegments("/api/v1/auth/portal-claim")
    || path.StartsWithSegments("/api/v1/auth/team-register")
    || path.StartsWithSegments("/api/v1/auth/mfa/verify")
    || path.StartsWithSegments("/api/v1/auth/mfa/enable")
    || path.StartsWithSegments("/api/v1/payments/webhook");

static string? RequiredPlanFeature(string path)
{
    if (path.StartsWith("/api/v1/appointments", StringComparison.OrdinalIgnoreCase)) return SubscriptionPlans.Appointments;
    if (path.StartsWith("/api/v1/inventory", StringComparison.OrdinalIgnoreCase)) return SubscriptionPlans.Inventory;
    if (path.StartsWith("/api/v1/cash-entries", StringComparison.OrdinalIgnoreCase)) return SubscriptionPlans.Finance;
    if (path.StartsWith("/api/v1/reports", StringComparison.OrdinalIgnoreCase)) return SubscriptionPlans.Reports;
    if (path.StartsWith("/api/v1/team", StringComparison.OrdinalIgnoreCase)) return SubscriptionPlans.Team;
    if (path.StartsWith("/api/v1/portal-invites", StringComparison.OrdinalIgnoreCase)) return SubscriptionPlans.Portal;
    if (path.Contains("/claim-link", StringComparison.OrdinalIgnoreCase)
        || path.Contains("/shared-history", StringComparison.OrdinalIgnoreCase)
        || path.Contains("/publish-history", StringComparison.OrdinalIgnoreCase)) return SubscriptionPlans.Portal;
    return null;
}

await using (var scope = app.Services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.EnsureCreatedAsync();
    await db.Database.MigrateAsync();
    await PlatformOwnerSeeder.SeedAsync(scope.ServiceProvider, app.Configuration, app.Logger);
    await E2eSeed.SeedAsync(scope.ServiceProvider, app.Environment, app.Configuration, app.Logger);
    await PlanCatalog.SeedAndLoadAsync(db);
    await BranchEndpoints.EnsureDefaultBranchesAsync(db);
    await BranchStockLedger.EnsureBackfillAsync(db);
    var maintenanceSettings = await db.PlatformSettings.AsNoTracking().ToDictionaryAsync(x => x.Key, x => x.Value);
    app.Services.GetRequiredService<MaintenanceState>().Apply(
        string.Equals(maintenanceSettings.GetValueOrDefault("maintenance.enabled"), "true", StringComparison.OrdinalIgnoreCase),
        maintenanceSettings.GetValueOrDefault("maintenance.message"),
        DateTimeOffset.TryParse(maintenanceSettings.GetValueOrDefault("maintenance.startsAt"), out var maintenanceStart) ? maintenanceStart : null,
        DateTimeOffset.TryParse(maintenanceSettings.GetValueOrDefault("maintenance.endsAt"), out var maintenanceEnd) ? maintenanceEnd : null);
}

app.Run();
