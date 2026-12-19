using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// One compact endpoint for the command palette. Each group is capped so the palette stays
/// fast; the inventory group is only filled when the plan includes stock.
/// </summary>
public static class SearchEndpoints
{
    public static void MapSearchEndpoints(this RouteGroupBuilder api)
    {
        var shop = api.MapGroup("").RequireAuthorization("Shop");

        shop.MapGet("/search", async (string? q, AppDbContext db, TenantScope scope) =>
        {
            var query = q?.Trim() ?? "";
            if (query.Length < 2)
                return Results.Ok(new SearchResultDto(query, [], [], [], []));
            var search = query.ToLowerInvariant();
            var plate = WorkshopEndpoints.NormalizePlate(query).ToLowerInvariant();
            var hasPlate = plate.Length >= 2;

            var customers = await db.Customers.AsNoTracking()
                .Where(x => x.FirstName.ToLower().Contains(search) || x.LastName.ToLower().Contains(search)
                    || (x.CompanyName != null && x.CompanyName.ToLower().Contains(search))
                    || (x.Phone != null && x.Phone.Contains(search))
                    || (x.Email != null && x.Email.ToLower().Contains(search)))
                .OrderBy(x => x.FirstName).ThenBy(x => x.LastName).Take(5)
                .Select(x => new SearchCustomerHit(x.Id, string.IsNullOrWhiteSpace(x.CompanyName) ? (x.FirstName + " " + x.LastName).Trim() : x.CompanyName!, x.Phone, x.Email))
                .ToListAsync();

            var vehicles = await db.Vehicles.AsNoTracking()
                .Where(x => (hasPlate && x.Plate.Replace(" ", "").ToLower().Contains(plate))
                    || (x.Vin != null && x.Vin.ToLower().Contains(search))
                    || (x.Make != null && x.Make.ToLower().Contains(search))
                    || (x.Model != null && x.Model.ToLower().Contains(search)))
                .OrderBy(x => x.Plate).Take(5)
                .Select(x => new SearchVehicleHit(x.Id, x.Plate, x.Make, x.Model, x.ModelYear))
                .ToListAsync();

            var workOrders = await (from order in db.WorkOrders.AsNoTracking()
                                    join customer in db.Customers.AsNoTracking() on order.CustomerId equals customer.Id
                                    join vehicle in db.Vehicles.AsNoTracking() on order.VehicleId equals vehicle.Id
                                    where order.Number.ToLower().Contains(search)
                                        || (order.CustomerComplaint != null && order.CustomerComplaint.ToLower().Contains(search))
                                        || (hasPlate && vehicle.Plate.Replace(" ", "").ToLower().Contains(plate))
                                        || customer.FirstName.ToLower().Contains(search) || customer.LastName.ToLower().Contains(search)
                                        || (customer.CompanyName != null && customer.CompanyName.ToLower().Contains(search))
                                        || (customer.Phone != null && customer.Phone.Contains(search))
                                    orderby order.OpenedAt descending
                                    select new SearchWorkOrderHit(order.Id, order.Number, order.Status.ToString(),
                                        string.IsNullOrWhiteSpace(customer.CompanyName) ? (customer.FirstName + " " + customer.LastName).Trim() : customer.CompanyName!, vehicle.Plate))
                .Take(5).ToListAsync();

            var subscription = await db.Subscriptions.AsNoTracking().OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            var parts = new List<SearchPartHit>();
            if (scope.HasFeature(subscription?.PlanCode, SubscriptionPlans.Inventory))
                parts = await db.InventoryParts.AsNoTracking()
                    .Where(x => x.Sku.ToLower().Contains(search) || x.Name.ToLower().Contains(search)
                        || (x.Barcode != null && x.Barcode.ToLower().Contains(search))
                        || (x.Size != null && x.Size.ToLower().Contains(search)))
                    .OrderBy(x => x.Name).Take(5)
                    .Select(x => new SearchPartHit(x.Id, x.Sku, x.Name, x.Size, x.Unit, x.QuantityOnHand))
                    .ToListAsync();

            return Results.Ok(new SearchResultDto(query, customers, vehicles, workOrders, parts));
        });
    }
}

public sealed record SearchCustomerHit(Guid Id, string Name, string? Phone, string? Email);
public sealed record SearchVehicleHit(Guid Id, string Plate, string? Make, string? Model, int? ModelYear);
public sealed record SearchWorkOrderHit(Guid Id, string Number, string Status, string Customer, string Plate);
public sealed record SearchPartHit(Guid Id, string Sku, string Name, string? Size, string? Unit, decimal QuantityOnHand);
public sealed record SearchResultDto(string Query, List<SearchCustomerHit> Customers, List<SearchVehicleHit> Vehicles, List<SearchWorkOrderHit> WorkOrders, List<SearchPartHit> Parts);
