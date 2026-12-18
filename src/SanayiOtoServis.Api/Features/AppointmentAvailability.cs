using System.Globalization;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Api.Features;

public static class AppointmentAvailability
{
    private static readonly CultureInfo Turkish = CultureInfo.GetCultureInfo("tr-TR");

    public static TimeZoneInfo ResolveTimeZone(Business business)
    {
        try { return TimeZoneInfo.FindSystemTimeZoneById(string.IsNullOrWhiteSpace(business.TimeZone) ? "Europe/Istanbul" : business.TimeZone); }
        catch { return TimeZoneInfo.FindSystemTimeZoneById("Europe/Istanbul"); }
    }

    public static DateOnly LocalDate(DateTimeOffset value, TimeZoneInfo zone) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(value, zone).DateTime);

    public static DateOnly Today(Business business) => LocalDate(DateTimeOffset.UtcNow, ResolveTimeZone(business));

    public static async Task<AppointmentDayAvailabilityDto> GetDayAsync(
        AppDbContext db, Guid tenantId, Business business, DateOnly date, Guid? vehicleId, CancellationToken ct = default)
    {
        var zone = ResolveTimeZone(business);
        var open = ParseTime(business.AppointmentOpenTime, new TimeOnly(9, 0));
        var close = ParseTime(business.AppointmentCloseTime, new TimeOnly(18, 0));
        if (close <= open) close = open.AddHours(9);
        var slotMinutes = Math.Clamp(business.AppointmentSlotMinutes, 15, 240);
        var capacity = Math.Clamp(business.AppointmentCapacityPerSlot, 1, 20);
        var workingDays = ParseWorkingDays(business.AppointmentWorkingDays);
        var today = LocalDate(DateTimeOffset.UtcNow, zone);

        if (date < today)
            return new AppointmentDayAvailabilityDto(date, false, "Geçmiş bir tarih için randevu oluşturulamaz.", slotMinutes, capacity, 0, 0, []);
        if (!workingDays.Contains(IsoDayOfWeek(date)))
            return new AppointmentDayAvailabilityDto(date, false, "Servis bu gün kapalı.", slotMinutes, capacity, 0, 0, []);

        var dayStart = LocalStart(date, TimeOnly.MinValue, zone);
        var dayEnd = LocalStart(date.AddDays(1), TimeOnly.MinValue, zone);
        var appointments = await db.Appointments.IgnoreQueryFilters().AsNoTracking()
            .Where(x => x.TenantId == tenantId && x.StartsAt >= dayStart && x.StartsAt < dayEnd && (x.Status == "Scheduled" || x.Status == "Arrived"))
            .Select(x => new { x.StartsAt, x.VehicleId })
            .ToListAsync(ct);

        var now = DateTimeOffset.UtcNow;
        var slots = new List<AppointmentSlotDto>();
        var totalSlots = 0;
        for (var cursor = date.ToDateTime(open); cursor.AddMinutes(slotMinutes) <= date.ToDateTime(close); cursor = cursor.AddMinutes(slotMinutes))
        {
            totalSlots++;
            var slotStart = LocalStart(date, TimeOnly.FromDateTime(cursor), zone);
            if (slotStart <= now) continue;
            var slotEnd = slotStart.AddMinutes(slotMinutes);
            var overlapping = appointments.Count(x => x.StartsAt >= slotStart && x.StartsAt < slotEnd);
            var vehicleConflict = vehicleId.HasValue && appointments.Any(x => x.VehicleId == vehicleId.Value && x.StartsAt >= slotStart && x.StartsAt < slotEnd);
            var remaining = capacity - overlapping;
            if (vehicleConflict || remaining <= 0) continue;
            var localStart = TimeZoneInfo.ConvertTime(slotStart, zone);
            slots.Add(new AppointmentSlotDto(slotStart, $"{localStart:HH:mm}", remaining));
        }

        return new AppointmentDayAvailabilityDto(date, true, null, slotMinutes, capacity, totalSlots, slots.Count, slots);
    }

    public static async Task<AppointmentBookingCheck> CheckAsync(
        AppDbContext db, Guid tenantId, Business business, DateTimeOffset startsAt, Guid? vehicleId, CancellationToken ct = default)
    {
        var zone = ResolveTimeZone(business);
        var date = LocalDate(startsAt, zone);
        var day = await GetDayAsync(db, tenantId, business, date, vehicleId, ct);
        var utc = startsAt.ToUniversalTime();
        var slot = day.Slots.FirstOrDefault(x => x.StartsAt == utc);
        if (slot is not null) return new AppointmentBookingCheck(true, day, slot, []);
        var alternatives = await FindAlternativesAsync(db, tenantId, business, date, vehicleId, ct: ct);
        return new AppointmentBookingCheck(false, day, null, alternatives);
    }

    public static async Task<List<AppointmentAlternativeDto>> FindAlternativesAsync(
        AppDbContext db, Guid tenantId, Business business, DateOnly fromDate, Guid? vehicleId, int max = 5, CancellationToken ct = default)
    {
        var zone = ResolveTimeZone(business);
        var start = fromDate < LocalDate(DateTimeOffset.UtcNow, zone) ? LocalDate(DateTimeOffset.UtcNow, zone) : fromDate;
        var results = new List<AppointmentAlternativeDto>();
        for (var offset = 0; offset <= 7 && results.Count < max; offset++)
        {
            var day = await GetDayAsync(db, tenantId, business, start.AddDays(offset), vehicleId, ct);
            if (!day.IsOpen) continue;
            foreach (var slot in day.Slots)
            {
                var local = TimeZoneInfo.ConvertTime(slot.StartsAt, zone);
                results.Add(new AppointmentAlternativeDto(slot.StartsAt, $"{local:dd MMM HH:mm}"));
                if (results.Count >= max) break;
            }
        }
        return results;
    }

    public static string AlternativeMessage(IReadOnlyList<AppointmentAlternativeDto> alternatives) =>
        alternatives.Count == 0
            ? "Seçilen saat dolu ve önümüzdeki günlerde uygun saat bulunamadı. Lütfen daha sonra tekrar deneyin."
            : $"Seçilen saat dolu. Uygun saatler: {string.Join(", ", alternatives.Select(x => x.Label))}.";

    public static string FormatMoney(decimal value) => value.ToString("N2", Turkish);

    private static DateTimeOffset LocalStart(DateOnly date, TimeOnly time, TimeZoneInfo zone)
    {
        var local = date.ToDateTime(time, DateTimeKind.Unspecified);
        return new DateTimeOffset(local, zone.GetUtcOffset(local)).ToUniversalTime();
    }

    private static int IsoDayOfWeek(DateOnly date) => date.DayOfWeek == DayOfWeek.Sunday ? 7 : (int)date.DayOfWeek;

    private static TimeOnly ParseTime(string? value, TimeOnly fallback)
    {
        if (TimeOnly.TryParseExact(value?.Trim(), ["HH:mm", "H:mm"], CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed)) return parsed;
        return fallback;
    }

    private static HashSet<int> ParseWorkingDays(string? value)
    {
        var days = (value ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(x => int.TryParse(x, out var day) ? day : 0)
            .Where(x => x is >= 1 and <= 7)
            .ToHashSet();
        return days.Count > 0 ? days : [1, 2, 3, 4, 5, 6];
    }
}

public sealed record AppointmentSlotDto(DateTimeOffset StartsAt, string Label, int Remaining);
public sealed record AppointmentAlternativeDto(DateTimeOffset StartsAt, string Label);
public sealed record AppointmentDayAvailabilityDto(DateOnly Date, bool IsOpen, string? ClosedReason, int SlotMinutes, int Capacity, int TotalSlots, int AvailableSlots, List<AppointmentSlotDto> Slots);
public sealed record AppointmentBookingCheck(bool Available, AppointmentDayAvailabilityDto Day, AppointmentSlotDto? Slot, List<AppointmentAlternativeDto> Alternatives);
