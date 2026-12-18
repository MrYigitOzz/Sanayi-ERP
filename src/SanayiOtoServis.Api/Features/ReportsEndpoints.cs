using System.Globalization;
using System.Text;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Advanced reports for the Enterprise plan. Every figure is computed inside the tenant
/// scope of the request; the CSV export is produced from the exact same summary object so
/// the screen and the downloaded file can never disagree.
/// </summary>
public static class ReportsEndpoints
{
    private static readonly CultureInfo Tr = CultureInfo.GetCultureInfo("tr-TR");
    private static readonly string[] MonthNames = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

    public static void MapReportsEndpoints(this RouteGroupBuilder api)
    {
        var shop = api.MapGroup("").RequireAuthorization("Shop");

        shop.MapGet("/reports/summary", async (DateOnly? from, DateOnly? to, AppDbContext db) =>
        {
            var range = ResolveRange(from, to);
            if (range is null) return Results.BadRequest(new { message = "Başlangıç tarihi bitiş tarihinden sonra olamaz." });
            var (start, end) = range.Value;
            return Results.Ok(await BuildReportAsync(db, start, end));
        }).RequireAuthorization("Finance");

        shop.MapGet("/reports/export", async (DateOnly? from, DateOnly? to, AppDbContext db) =>
        {
            var range = ResolveRange(from, to);
            if (range is null) return Results.BadRequest(new { message = "Başlangıç tarihi bitiş tarihinden sonra olamaz." });
            var (start, end) = range.Value;
            var report = await BuildReportAsync(db, start, end);
            var bytes = new UTF8Encoding(encoderShouldEmitUTF8Identifier: true).GetBytes(BuildCsv(report));
            return Results.File(bytes, "text/csv; charset=utf-8", $"raporlar-{start:yyyy-MM-dd}_{end:yyyy-MM-dd}.csv");
        }).RequireAuthorization("Finance");
    }

    private static (DateOnly Start, DateOnly End)? ResolveRange(DateOnly? from, DateOnly? to)
    {
        var today = LocalDate(DateTimeOffset.UtcNow);
        var start = from ?? new DateOnly(today.Year, today.Month, 1);
        var end = to ?? today;
        return start > end ? null : (start, end);
    }

    private static async Task<ReportSummaryDto> BuildReportAsync(AppDbContext db, DateOnly start, DateOnly end)
    {
        var startAt = LocalStart(start);
        var endAt = LocalStart(end.AddDays(1));

        var cashRows = await db.CashEntries.AsNoTracking()
            .Where(x => x.EntryDate >= start && x.EntryDate <= end)
            .Select(x => new { x.Type, x.Amount, x.EntryDate })
            .ToListAsync();

        var orders = await db.WorkOrders.AsNoTracking()
            .Where(x => x.OpenedAt >= startAt && x.OpenedAt < endAt && x.Status != WorkOrderStatus.Cancelled)
            .Select(x => new { x.Id, x.CustomerId, x.AssignedUserId, x.OpenedAt })
            .ToListAsync();

        var lines = await (from line in db.WorkOrderLines.AsNoTracking()
                           join order in db.WorkOrders.AsNoTracking() on line.WorkOrderId equals order.Id
                           where order.OpenedAt >= startAt && order.OpenedAt < endAt && order.Status != WorkOrderStatus.Cancelled
                           select new { line.WorkOrderId, line.Type, line.PartId, line.Description, line.Quantity, line.UnitPrice })
            .ToListAsync();

        var orderCustomer = orders.ToDictionary(x => x.Id, x => x.CustomerId);
        var income = cashRows.Where(x => x.Type == "Income").Sum(x => x.Amount);
        var expense = cashRows.Where(x => x.Type == "Expense").Sum(x => x.Amount);
        var laborRevenue = lines.Where(x => x.Type == WorkLineType.Labor).Sum(x => x.Quantity * x.UnitPrice);
        var partRevenue = lines.Where(x => x.Type == WorkLineType.Part).Sum(x => x.Quantity * x.UnitPrice);
        var workOrderRevenue = laborRevenue + partRevenue;

        // Monthly trend: one row per calendar month in the range, including empty months so
        // the chart keeps a continuous axis.
        var monthly = new List<ReportMonthDto>();
        for (var cursor = new DateOnly(start.Year, start.Month, 1); cursor <= end; cursor = cursor.AddMonths(1))
        {
            var monthStart = cursor;
            var monthEnd = cursor.AddMonths(1).AddDays(-1);
            var monthCash = cashRows.Where(x => x.EntryDate >= monthStart && x.EntryDate <= monthEnd).ToList();
            var monthIncome = monthCash.Where(x => x.Type == "Income").Sum(x => x.Amount);
            var monthExpense = monthCash.Where(x => x.Type == "Expense").Sum(x => x.Amount);
            monthly.Add(new ReportMonthDto(
                $"{cursor:yyyy-MM}", $"{MonthNames[cursor.Month - 1]} {cursor.Year}",
                monthIncome, monthExpense, monthIncome - monthExpense,
                orders.Count(x => LocalDate(x.OpenedAt) >= monthStart && LocalDate(x.OpenedAt) <= monthEnd)));
        }

        // Technician performance: order count plus labour/part revenue produced by the lines
        // of those orders. Orders without an assignee are reported as "Atanmamış".
        var userIds = orders.Where(x => x.AssignedUserId.HasValue).Select(x => x.AssignedUserId!.Value).Distinct().ToList();
        var users = await db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id))
            .Select(u => new { u.Id, u.FirstName, u.LastName }).ToListAsync();
        var technicians = orders.GroupBy(x => x.AssignedUserId).Select(g =>
        {
            var ids = g.Select(x => x.Id).ToHashSet();
            var groupLines = lines.Where(x => ids.Contains(x.WorkOrderId)).ToList();
            var labor = groupLines.Where(x => x.Type == WorkLineType.Labor).Sum(x => x.Quantity * x.UnitPrice);
            var part = groupLines.Where(x => x.Type == WorkLineType.Part).Sum(x => x.Quantity * x.UnitPrice);
            var user = g.Key is Guid userId ? users.FirstOrDefault(u => u.Id == userId) : null;
            return new ReportTechnicianDto(
                g.Key, user is null ? "Atanmamış" : $"{user.FirstName} {user.LastName}".Trim(),
                g.Count(), labor, part, labor + part);
        }).OrderByDescending(x => x.TotalRevenue).ThenByDescending(x => x.OrderCount).ToList();

        // Part margin: revenue from part lines, cost from the part card's current cost price.
        // Lines whose part was deleted still appear, grouped by their description, with zero cost.
        var partLines = lines.Where(x => x.Type == WorkLineType.Part).ToList();
        var partIds = partLines.Where(x => x.PartId.HasValue).Select(x => x.PartId!.Value).Distinct().ToList();
        var partRows = await db.InventoryParts.AsNoTracking().Where(p => partIds.Contains(p.Id))
            .Select(p => new { p.Id, p.Sku, p.Name, p.Size, p.CostPrice }).ToListAsync();
        var partById = partRows.ToDictionary(x => x.Id);
        var parts = partLines
            .GroupBy(x => x.PartId is Guid id ? $"part:{id}" : $"manual:{x.Description.Trim().ToLowerInvariant()}")
            .Select(g =>
            {
                var first = g.First();
                var known = first.PartId is Guid partId && partById.TryGetValue(partId, out var row) ? row : null;
                var quantity = g.Sum(x => x.Quantity);
                var revenue = g.Sum(x => x.Quantity * x.UnitPrice);
                var cost = known is null ? 0 : g.Sum(x => x.Quantity * known.CostPrice);
                var profit = revenue - cost;
                return new ReportPartDto(
                    first.PartId, known?.Sku ?? "—",
                    known is null ? first.Description : $"{known.Name}{(known.Size is null ? "" : $" · {known.Size}")}",
                    quantity, revenue, cost, profit, ReportMath.MarginPercent(revenue, profit));
            })
            .OrderByDescending(x => x.Profit).ThenByDescending(x => x.Revenue)
            .ToList();

        // Customer return rate: active customers are those with an order in the range;
        // a customer counts as returning when they have more than one order in total.
        var customerIds = orders.Select(x => x.CustomerId).Distinct().ToList();
        var customerRows = await db.Customers.AsNoTracking().Where(c => customerIds.Contains(c.Id))
            .Select(c => new { c.Id, c.FirstName, c.LastName, c.CompanyName }).ToListAsync();
        var totalOrdersPerCustomer = await db.WorkOrders.AsNoTracking()
            .Where(x => customerIds.Contains(x.CustomerId) && x.Status != WorkOrderStatus.Cancelled)
            .GroupBy(x => x.CustomerId)
            .Select(g => new { CustomerId = g.Key, Count = g.Count() })
            .ToListAsync();
        var revenuePerCustomer = lines.GroupBy(x => orderCustomer[x.WorkOrderId])
            .ToDictionary(g => g.Key, g => g.Sum(x => x.Quantity * x.UnitPrice));
        var customers = customerIds.Select(id =>
        {
            var row = customerRows.FirstOrDefault(c => c.Id == id);
            var name = row is null ? "Bilinmeyen müşteri"
                : string.IsNullOrWhiteSpace(row.CompanyName) ? $"{row.FirstName} {row.LastName}".Trim() : row.CompanyName;
            return new ReportCustomerDto(
                id, name,
                orders.Count(x => x.CustomerId == id),
                totalOrdersPerCustomer.FirstOrDefault(x => x.CustomerId == id)?.Count ?? 0,
                revenuePerCustomer.GetValueOrDefault(id));
        }).OrderByDescending(x => x.TotalOrderCount).ThenByDescending(x => x.Revenue).Take(50).ToList();

        var activeCustomers = customerIds.Count;
        // Count returning customers over every active customer, not only the top 50 list.
        var returningAll = customerIds.Count(id => (totalOrdersPerCustomer.FirstOrDefault(x => x.CustomerId == id)?.Count ?? 0) > 1);

        return new ReportSummaryDto(
            start, end,
            new ReportTotalsDto(income, expense, income - expense, orders.Count, workOrderRevenue, laborRevenue, partRevenue,
                ReportMath.AverageOrderValue(workOrderRevenue, orders.Count)),
            monthly, technicians, parts, customers,
            new ReportCustomerSummaryDto(activeCustomers, returningAll, ReportMath.ReturnRate(returningAll, activeCustomers)));
    }

    // ---- CSV export -------------------------------------------------------

    private static string BuildCsv(ReportSummaryDto r)
    {
        var sb = new StringBuilder();
        sb.AppendLine($"Servis360 raporları;{r.From:dd.MM.yyyy} - {r.To:dd.MM.yyyy}");
        sb.AppendLine();

        sb.AppendLine("ÖZET");
        sb.AppendLine("Gösterge;Değer");
        sb.AppendLine($"Tahsilat (gelir);{Num(r.Totals.Income)}");
        sb.AppendLine($"Gider;{Num(r.Totals.Expense)}");
        sb.AppendLine($"Net hareket;{Num(r.Totals.Net)}");
        sb.AppendLine($"İş emri sayısı;{r.Totals.WorkOrderCount}");
        sb.AppendLine($"İş emri tutarı;{Num(r.Totals.WorkOrderRevenue)}");
        sb.AppendLine($"İşçilik geliri;{Num(r.Totals.LaborRevenue)}");
        sb.AppendLine($"Parça geliri;{Num(r.Totals.PartRevenue)}");
        sb.AppendLine($"Ortalama iş emri tutarı;{Num(r.Totals.AverageOrderValue)}");
        sb.AppendLine($"Aktif müşteri;{r.CustomerSummary.ActiveCustomers}");
        sb.AppendLine($"Tekrar gelen müşteri;{r.CustomerSummary.ReturningCustomers}");
        sb.AppendLine($"Geri dönüş oranı;{Num(r.CustomerSummary.ReturnRate)} %");
        sb.AppendLine();

        sb.AppendLine("AYLIK HAREKET");
        sb.AppendLine("Ay;Gelir;Gider;Net;İş emri");
        foreach (var row in r.Monthly)
            sb.AppendLine($"{Escape(row.Label)};{Num(row.Income)};{Num(row.Expense)};{Num(row.Net)};{row.WorkOrderCount}");
        sb.AppendLine();

        sb.AppendLine("TEKNİSYEN PERFORMANSI");
        sb.AppendLine("Teknisyen;İş emri;İşçilik;Parça;Toplam");
        foreach (var row in r.Technicians)
            sb.AppendLine($"{Escape(row.Name)};{row.OrderCount};{Num(row.LaborRevenue)};{Num(row.PartRevenue)};{Num(row.TotalRevenue)}");
        sb.AppendLine();

        sb.AppendLine("PARÇA KÂR MARJI (güncel maliyet fiyatına göre)");
        sb.AppendLine("Stok kodu;Parça;Miktar;Satış;Maliyet;Kâr;Marj %");
        foreach (var row in r.Parts)
            sb.AppendLine($"{Escape(row.Sku)};{Escape(row.Name)};{row.Quantity.ToString("0.###", Tr)};{Num(row.Revenue)};{Num(row.Cost)};{Num(row.Profit)};{Num(row.MarginPercent)}");
        sb.AppendLine();

        sb.AppendLine("MÜŞTERİ GERİ DÖNÜŞÜ");
        sb.AppendLine("Müşteri;Dönemdeki iş;Toplam iş;Dönem cirosu");
        foreach (var row in r.Customers)
            sb.AppendLine($"{Escape(row.Name)};{row.OrderCountInRange};{row.TotalOrderCount};{Num(row.Revenue)}");

        return sb.ToString();
    }

    private static string Num(decimal value) => value.ToString("0.00", Tr);

    private static string Escape(string value)
    {
        if (!value.Contains(';') && !value.Contains('"') && !value.Contains('\n') && !value.Contains('\r')) return value;
        return $"\"{value.Replace("\"", "\"\"")}\"";
    }

    // ---- Local time helpers ----------------------------------------------

    private static DateOnly LocalDate(DateTimeOffset value) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(value, TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul")).DateTime);

    private static DateTimeOffset LocalStart(DateOnly date)
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul");
        var local = date.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified);
        return new DateTimeOffset(local, zone.GetUtcOffset(local)).ToUniversalTime();
    }
}

public sealed record ReportSummaryDto(
    DateOnly From, DateOnly To, ReportTotalsDto Totals, List<ReportMonthDto> Monthly,
    List<ReportTechnicianDto> Technicians, List<ReportPartDto> Parts,
    List<ReportCustomerDto> Customers, ReportCustomerSummaryDto CustomerSummary);

public sealed record ReportTotalsDto(
    decimal Income, decimal Expense, decimal Net, int WorkOrderCount,
    decimal WorkOrderRevenue, decimal LaborRevenue, decimal PartRevenue, decimal AverageOrderValue);

public sealed record ReportMonthDto(
    string Month, string Label, decimal Income, decimal Expense, decimal Net, int WorkOrderCount);

public sealed record ReportTechnicianDto(
    Guid? UserId, string Name, int OrderCount, decimal LaborRevenue, decimal PartRevenue, decimal TotalRevenue);

public sealed record ReportPartDto(
    Guid? PartId, string Sku, string Name, decimal Quantity,
    decimal Revenue, decimal Cost, decimal Profit, decimal MarginPercent);

public sealed record ReportCustomerDto(
    Guid CustomerId, string Name, int OrderCountInRange, int TotalOrderCount, decimal Revenue);

public sealed record ReportCustomerSummaryDto(int ActiveCustomers, int ReturningCustomers, decimal ReturnRate);
