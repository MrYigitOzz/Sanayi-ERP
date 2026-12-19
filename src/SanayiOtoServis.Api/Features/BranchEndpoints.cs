using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Branch directory. Every business starts with a central branch; extra branches need the
/// multiBranch plan feature. The selected branch is sent by the client as X-Branch-Id and
/// resolved into TenantScope by the request pipeline.
/// </summary>
public static class BranchEndpoints
{
    public static void MapBranchEndpoints(this RouteGroupBuilder api)
    {
        var shop = api.MapGroup("/branches").RequireAuthorization("Shop");

        shop.MapGet("", async (AppDbContext db, TenantScope scope) =>
        {
            var rows = await db.Branches.AsNoTracking().Where(x => scope.AllowedBranchIds.Contains(x.Id))
                .OrderBy(x => x.CreatedAt).ThenBy(x => x.Name).ToListAsync();
            var branchIds = rows.Select(x => x.Id).ToList();
            var counts = await db.MembershipBranches.Where(x => branchIds.Contains(x.BranchId))
                .GroupBy(x => x.BranchId)
                .Select(group => new { BranchId = group.Key, Count = group.Count() })
                .ToDictionaryAsync(x => x.BranchId, x => x.Count);
            return Results.Ok(rows.Select(x => new BranchDto(x.Id, x.Name, x.City, x.District, x.AddressLine, x.Phone, x.IsActive,
                counts.GetValueOrDefault(x.Id), x.Id == scope.DefaultBranchId)));
        });

        shop.MapPost("", async (BranchRequest request, AppDbContext db, TenantScope scope) =>
        {
            var error = Validate(request, requireName: true);
            if (error is not null) return Results.BadRequest(new { message = error });
            var name = request.Name!.Trim();
            if (await db.Branches.AnyAsync(x => x.Name == name)) return Results.Conflict(new { message = "Bu adla bir şube zaten var." });
            if (await db.Branches.CountAsync() >= 1)
            {
                var subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
                if (!scope.HasFeature(subscription?.PlanCode, SubscriptionPlans.MultiBranch))
                    return Results.Json(new { code = "plan_required", message = "Çoklu şube Kurumsal plana dahildir. İkinci şubeyi açmak için planınızı yükseltin." }, statusCode: StatusCodes.Status403Forbidden);
            }
            var branch = new Branch
            {
                Name = name,
                City = Trim(request.City),
                District = Trim(request.District),
                AddressLine = Trim(request.AddressLine),
                Phone = Trim(request.Phone),
                IsActive = true
            };
            db.Branches.Add(branch);
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "Branch", EntityId = branch.Id,
                FieldName = "Created", AfterValue = branch.Name, Reason = "Yeni şube oluşturuldu."
            });
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/branches/{branch.Id}", new BranchDto(branch.Id, branch.Name, branch.City, branch.District, branch.AddressLine, branch.Phone, branch.IsActive, 0, false));
        }).RequireAuthorization("Manager");

        shop.MapPut("/{id:guid}", async (Guid id, BranchRequest request, AppDbContext db, TenantScope scope) =>
        {
            var branch = await db.Branches.SingleOrDefaultAsync(x => x.Id == id);
            if (branch is null) return Results.NotFound();
            var error = Validate(request, requireName: true);
            if (error is not null) return Results.BadRequest(new { message = error });
            var name = request.Name!.Trim();
            if (await db.Branches.AnyAsync(x => x.Id != id && x.Name == name)) return Results.Conflict(new { message = "Bu adla başka bir şube var." });
            var deactivating = request.IsActive == false && branch.IsActive;
            if (deactivating && !await db.Branches.AnyAsync(x => x.Id != id && x.IsActive))
                return Results.Conflict(new { message = "Son aktif şube kapatılamaz." });
            var before = $"{branch.Name} · {(branch.IsActive ? "aktif" : "kapalı")}";
            branch.Name = name;
            branch.City = Trim(request.City);
            branch.District = Trim(request.District);
            branch.AddressLine = Trim(request.AddressLine);
            branch.Phone = Trim(request.Phone);
            if (request.IsActive is bool isActive) branch.IsActive = isActive;
            db.AuditEvents.Add(new AuditEvent
            {
                TenantId = scope.TenantId, UserId = scope.UserId, EntityType = "Branch", EntityId = branch.Id,
                FieldName = "Updated", BeforeValue = before, AfterValue = $"{branch.Name} · {(branch.IsActive ? "aktif" : "kapalı")}",
                Reason = "Şube bilgileri güncellendi."
            });
            await db.SaveChangesAsync();
            return Results.Ok(new { branch.Id, branch.Name, branch.IsActive });
        }).RequireAuthorization("Manager");
    }

    /// <summary>Creates the central branch for any business that has none (startup and platform provisioning).</summary>
    public static async Task EnsureDefaultBranchesAsync(AppDbContext db, CancellationToken ct = default)
    {
        var businessIds = await db.Businesses.AsNoTracking().Select(x => x.Id).ToListAsync(ct);
        var covered = (await db.Branches.IgnoreQueryFilters().AsNoTracking().Select(x => x.TenantId).Distinct().ToListAsync(ct)).ToHashSet();
        var missing = businessIds.Where(id => !covered.Contains(id)).ToList();
        if (missing.Count == 0) return;
        var rows = await db.Businesses.AsNoTracking().Where(x => missing.Contains(x.Id))
            .Select(x => new { x.Id, x.City, x.District, x.AddressLine, x.Phone }).ToListAsync(ct);
        foreach (var business in rows)
            db.Branches.Add(new Branch
            {
                TenantId = business.Id, Name = "Merkez", City = business.City, District = business.District,
                AddressLine = business.AddressLine, Phone = business.Phone, IsActive = true
            });
        await db.SaveChangesAsync(ct);
    }

    private static string? Validate(BranchRequest request, bool requireName)
    {
        if (requireName && (string.IsNullOrWhiteSpace(request.Name) || request.Name.Trim().Length > 120)) return "Şube adı 1–120 karakter olmalıdır.";
        if ((request.City?.Trim().Length ?? 0) > 80 || (request.District?.Trim().Length ?? 0) > 80) return "İl ve ilçe en fazla 80 karakter olabilir.";
        if ((request.AddressLine?.Trim().Length ?? 0) > 300) return "Adres en fazla 300 karakter olabilir.";
        if ((request.Phone?.Trim().Length ?? 0) > 32) return "Telefon en fazla 32 karakter olabilir.";
        return null;
    }

    private static string? Trim(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}

public sealed record BranchRequest(string? Name, string? City, string? District, string? AddressLine, string? Phone, bool? IsActive);
public sealed record BranchDto(Guid Id, string Name, string? City, string? District, string? AddressLine, string? Phone, bool IsActive, int UserCount, bool IsDefault);
public sealed record BranchSummaryDto(Guid Id, string Name, string? City, string? District, bool IsActive);
