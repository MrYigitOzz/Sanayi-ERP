using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Labor service catalog with optional per-branch prices. Work order line forms pick
/// from this list, so a branch always offers its own price.
/// </summary>
public static class LaborServiceEndpoints
{
    public static void MapLaborServiceEndpoints(this RouteGroupBuilder api)
    {
        var shop = api.MapGroup("/labor-services").RequireAuthorization("Shop");

        shop.MapGet("", async (AppDbContext db, TenantScope scope) =>
        {
            var services = await db.LaborServices.AsNoTracking().OrderBy(x => x.Name).ToListAsync();
            var overrides = scope.BranchId is Guid branch
                ? await db.BranchLaborPrices.AsNoTracking().Where(x => x.BranchId == branch).ToDictionaryAsync(x => x.LaborServiceId, x => x.Price)
                : new Dictionary<Guid, decimal>();
            return Results.Ok(services.Select(x => new LaborServiceDto(x.Id, x.Name, x.Note, x.DefaultPrice,
                overrides.GetValueOrDefault(x.Id, x.DefaultPrice), overrides.ContainsKey(x.Id), x.IsActive)));
        });

        shop.MapPost("", async (LaborServiceRequest request, AppDbContext db) =>
        {
            var error = Validate(request, out var name);
            if (error is not null) return Results.BadRequest(new { message = error });
            if (await db.LaborServices.AnyAsync(x => x.Name == name)) return Results.Conflict(new { message = "Bu adla bir işçilik hizmeti var." });
            var service = new LaborService { Name = name, DefaultPrice = request.DefaultPrice, Note = Trim(request.Note), IsActive = true };
            db.LaborServices.Add(service);
            await db.SaveChangesAsync();
            return Results.Created($"/api/v1/labor-services/{service.Id}", new LaborServiceDto(service.Id, service.Name, service.Note, service.DefaultPrice, service.DefaultPrice, false, service.IsActive));
        }).RequireAuthorization("Manager");

        shop.MapPut("/{id:guid}", async (Guid id, LaborServiceRequest request, AppDbContext db) =>
        {
            var service = await db.LaborServices.SingleOrDefaultAsync(x => x.Id == id);
            if (service is null) return Results.NotFound();
            var error = Validate(request, out var name);
            if (error is not null) return Results.BadRequest(new { message = error });
            if (await db.LaborServices.AnyAsync(x => x.Id != id && x.Name == name)) return Results.Conflict(new { message = "Bu adla başka bir işçilik hizmeti var." });
            service.Name = name;
            service.DefaultPrice = request.DefaultPrice;
            service.Note = Trim(request.Note);
            if (request.IsActive is bool isActive) service.IsActive = isActive;
            if (request.BranchPrices is { Count: > 0 } branchPrices)
            {
                if (branchPrices.Any(x => x.SalePrice < 0)) return Results.BadRequest(new { message = "Şube fiyatı negatif olamaz." });
                var branchIds = branchPrices.Select(x => x.BranchId).Distinct().ToList();
                if (await db.Branches.CountAsync(x => branchIds.Contains(x.Id)) != branchIds.Count)
                    return Results.BadRequest(new { message = "Fiyat verilen şubelerden biri bu işletmede bulunmuyor." });
                var existing = await db.BranchLaborPrices.Where(x => x.LaborServiceId == id).ToDictionaryAsync(x => x.BranchId);
                foreach (var item in branchPrices)
                {
                    existing.TryGetValue(item.BranchId, out var priceRow);
                    if (item.SalePrice == service.DefaultPrice) { if (priceRow is not null) db.BranchLaborPrices.Remove(priceRow); continue; }
                    if (priceRow is null) db.BranchLaborPrices.Add(new BranchLaborPrice { BranchId = item.BranchId, LaborServiceId = id, Price = item.SalePrice });
                    else priceRow.Price = item.SalePrice;
                }
            }
            await db.SaveChangesAsync();
            return Results.Ok(new { service.Id, service.Name, service.IsActive });
        }).RequireAuthorization("Manager");

        shop.MapGet("/{id:guid}/branch-prices", async (Guid id, AppDbContext db, TenantScope scope) =>
        {
            var service = await db.LaborServices.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id);
            if (service is null) return Results.NotFound();
            var branches = await db.Branches.AsNoTracking().Where(x => scope.AllowedBranchIds.Contains(x.Id))
                .OrderBy(x => x.CreatedAt).ThenBy(x => x.Name).ToListAsync();
            var overrides = await db.BranchLaborPrices.AsNoTracking().Where(x => x.LaborServiceId == id).ToDictionaryAsync(x => x.BranchId, x => x.Price);
            return Results.Ok(branches.Select(x => new BranchPriceDto(x.Id, x.Name, overrides.GetValueOrDefault(x.Id, service.DefaultPrice), overrides.ContainsKey(x.Id))));
        }).RequireAuthorization("Manager");
    }

    private static string? Validate(LaborServiceRequest request, out string name)
    {
        name = request.Name?.Trim() ?? "";
        if (name.Length is 0 or > 120) return "Hizmet adı 1–120 karakter olmalıdır.";
        if (request.DefaultPrice < 0) return "Varsayılan fiyat negatif olamaz.";
        if ((request.Note?.Trim().Length ?? 0) > 300) return "Not en fazla 300 karakter olabilir.";
        return null;
    }

    private static string? Trim(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}

public sealed record LaborServiceRequest(string? Name, decimal DefaultPrice, string? Note, bool? IsActive = null, List<BranchPriceRequest>? BranchPrices = null);
public sealed record LaborServiceDto(Guid Id, string Name, string? Note, decimal DefaultPrice, decimal EffectivePrice, bool IsBranchOverride, bool IsActive);
