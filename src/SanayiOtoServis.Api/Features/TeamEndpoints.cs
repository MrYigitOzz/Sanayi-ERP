using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

public static class TeamEndpoints
{
    private static readonly string[] Roles = ["Manager", "Advisor", "Technician", "Accountant"];
    public static readonly string[] JobTitles = ["Intern", "Apprentice", "Journeyman", "Mechanic", "AutoElectrician", "BodyTechnician", "Painter", "TireTechnician", "DiagnosticTechnician", "PartsWarehouse", "ServiceAdvisor", "ServiceManager", "Accountant"];

    public static void MapTeamEndpoints(this RouteGroupBuilder api)
    {
        var shop = api.MapGroup("").RequireAuthorization("Shop");
        shop.MapGet("/team/technicians", async (AppDbContext db) =>
        {
            var rows = await db.Memberships.AsNoTracking().Where(x => x.IsActive && x.Role == "Technician")
                .Join(db.Users.AsNoTracking(), m => m.UserId, u => u.Id, (m, u) => new { User = u })
                .OrderBy(x => x.User.FirstName).ThenBy(x => x.User.LastName)
                .Select(x => new { x.User.Id, x.User.FirstName, x.User.LastName }).ToListAsync();
            return Results.Ok(rows.Select(x => new TechnicianOptionDto(x.Id, $"{x.FirstName} {x.LastName}".Trim())).ToList());
        });
        shop.MapGet("/team", async (AppDbContext db) =>
        {
            var rows = await db.Memberships.AsNoTracking().Where(x => x.IsActive)
                .Join(db.Users.AsNoTracking(), m => m.UserId, u => u.Id, (m, u) => new { Membership = m, User = u })
                .OrderBy(x => x.Membership.Role).ThenBy(x => x.User.FirstName).ThenBy(x => x.User.LastName)
                .Select(x => new { x.User.Id, x.User.FirstName, x.User.LastName, x.User.Email, x.Membership.Role, x.Membership.JobTitle, x.Membership.CreatedAt }).ToListAsync();
            return Results.Ok(rows.Select(x => new TeamMemberDto(x.Id, $"{x.FirstName} {x.LastName}".Trim(), x.Email, x.Role, x.JobTitle, x.CreatedAt)).ToList());
        }).RequireAuthorization("Manager");

        shop.MapPost("/team/invites", async (TeamInviteRequest request, AppDbContext db) =>
        {
            var email = AuthEndpoints.NormalizeEmail(request.Email);
            var jobTitle = request.JobTitle ?? (request.Role switch { "Technician" => "Mechanic", "Advisor" => "ServiceAdvisor", "Manager" => "ServiceManager", "Accountant" => "Accountant", _ => null });
            if (!AuthEndpoints.IsValidEmail(email) || !Roles.Contains(request.Role) || jobTitle is null || !JobTitles.Contains(jobTitle)) return Results.BadRequest(new { message = "Geçerli e-posta, erişim yetkisi ve meslek unvanı gerekli." });
            if (await db.Users.AnyAsync(x => x.Email == email)) return Results.Conflict(new { message = "Bu e-posta zaten hesap sahibi. Mevcut hesaba üyelik eklenmesi gerekir." });
            var subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            if (SubscriptionPlans.MaxUsersFor(subscription?.PlanCode) is int maxUsers)
            {
                var activeUsers = await db.Memberships.CountAsync(x => x.IsActive);
                var pendingInvites = await db.TeamInvites.CountAsync(x => x.RedeemedAt == null && x.ExpiresAt > DateTimeOffset.UtcNow);
                if (activeUsers + pendingInvites >= maxUsers)
                    return Results.Conflict(new { message = $"{SubscriptionPlans.NameOf(subscription?.PlanCode) ?? "Mevcut"} planı en fazla {maxUsers} kullanıcıya izin veriyor. Daha fazla ekip üyesi için planınızı yükseltin." });
            }
            var pending = await db.TeamInvites.AnyAsync(x => x.Email == email && x.RedeemedAt == null && x.ExpiresAt > DateTimeOffset.UtcNow);
            if (pending) return Results.Conflict(new { message = "Bu e-posta için süresi dolmamış bir davet zaten var." });
            var token = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
            var invite = new TeamInvite { Email = email, Role = request.Role, JobTitle = jobTitle, TokenHash = AuthEndpoints.HashToken(token), ExpiresAt = DateTimeOffset.UtcNow.AddDays(3) };
            db.TeamInvites.Add(invite);
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/team/invites/{invite.Id}", new { invite.Id, invite.Email, invite.Role, invite.JobTitle, invite.ExpiresAt, token, message = "Davet kodunu çalışanınıza güvenli bir kanaldan iletin. Kod 3 gün geçerlidir." });
        }).RequireAuthorization("Manager");

        shop.MapPatch("/team/{userId:guid}/role", async (Guid userId, TeamRoleRequest request, AppDbContext db, TenantScope scope) =>
        {
            if (!Roles.Contains(request.Role)) return Results.BadRequest(new { message = "Geçerli bir erişim yetkisi seçin." });
            if (scope.UserId == userId) return Results.Conflict(new { message = "Kendi erişim yetkinizi buradan değiştiremezsiniz." });
            var membership = await db.Memberships.SingleOrDefaultAsync(x => x.UserId == userId && x.IsActive);
            if (membership is null) return Results.NotFound();
            if (membership.Role == "Owner") return Results.Conflict(new { message = "İşletme sahibi rolü değiştirilemez." });
            membership.Role = request.Role;
            await db.SaveChangesAsync();
            return Results.Ok(new { userId, role = membership.Role, message = "Rol güncellendi. Değişiklik üyenin sonraki girişinde etkin olur." });
        }).RequireAuthorization("Manager");

        shop.MapDelete("/team/{userId:guid}", async (Guid userId, AppDbContext db, TenantScope scope) =>
        {
            if (scope.UserId == userId) return Results.Conflict(new { message = "Kendi yönetici üyeliğinizi buradan kaldıramazsınız." });
            var membership = await db.Memberships.SingleOrDefaultAsync(x => x.UserId == userId && x.IsActive);
            if (membership is null) return Results.NotFound();
            if (membership.Role == "Owner") return Results.Conflict(new { message = "İşletme sahibi üyeliği kaldırılamaz." });
            membership.IsActive = false;
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization("Manager");
    }
}

public sealed record TeamMemberDto(Guid UserId, string DisplayName, string Email, string Role, string? JobTitle, DateTimeOffset JoinedAt);
public sealed record TechnicianOptionDto(Guid UserId, string DisplayName);
public sealed record TeamInviteRequest(string Email, string Role, string? JobTitle = null);
public sealed record TeamRoleRequest(string Role);
