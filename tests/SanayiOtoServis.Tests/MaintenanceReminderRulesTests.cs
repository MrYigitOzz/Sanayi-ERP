using SanayiOtoServis.Api.Features;

namespace SanayiOtoServis.Tests;

public sealed class MaintenanceReminderRulesTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 11, 9, 0, 0, TimeSpan.Zero);

    [Fact]
    public void DateInsideLeadWindow_IsDue()
    {
        Assert.True(MaintenanceReminderRules.IsDue(Now.AddDays(3), null, null, Now));
        Assert.Equal("DueSoon", MaintenanceReminderRules.StatusOf(Now.AddDays(3), null, null, Now));
    }

    [Fact]
    public void DateFarAhead_IsNotDue()
    {
        Assert.False(MaintenanceReminderRules.IsDue(Now.AddDays(30), null, null, Now));
        Assert.Equal("Scheduled", MaintenanceReminderRules.StatusOf(Now.AddDays(30), null, null, Now));
    }

    [Fact]
    public void PastDate_IsDue()
    {
        Assert.Equal("Due", MaintenanceReminderRules.StatusOf(Now.AddDays(-1), null, null, Now));
    }

    [Fact]
    public void MileageAtOrAboveTarget_IsDue()
    {
        Assert.Equal("Due", MaintenanceReminderRules.StatusOf(null, 130_000, 130_000, Now));
        Assert.Equal("Due", MaintenanceReminderRules.StatusOf(null, 130_000, 131_200, Now));
    }

    [Fact]
    public void MileageInsideLeadWindow_IsDueSoon()
    {
        Assert.Equal("DueSoon", MaintenanceReminderRules.StatusOf(null, 130_000, 129_700, Now));
        Assert.False(MaintenanceReminderRules.IsDue(null, 130_000, 129_000, Now));
    }

    [Fact]
    public void MissingMileageReading_OnlyUsesDate()
    {
        Assert.False(MaintenanceReminderRules.IsDue(null, 130_000, null, Now));
        Assert.True(MaintenanceReminderRules.IsDue(Now.AddDays(-2), 130_000, null, Now));
    }

    [Fact]
    public void CustomLeadWindow_WidensTheReminder()
    {
        Assert.False(MaintenanceReminderRules.IsDue(Now.AddDays(20), null, null, Now));
        Assert.True(MaintenanceReminderRules.IsDue(Now.AddDays(20), null, null, Now, leadDays: 30));
    }

    [Fact]
    public void CustomMileageLead_IsApplied()
    {
        Assert.False(MaintenanceReminderRules.IsDue(null, 130_000, 129_000, Now));
        Assert.True(MaintenanceReminderRules.IsDue(null, 130_000, 129_000, Now, mileageLeadKm: 1500));
    }

    [Fact]
    public void LatestMileage_UsesTheHigherOfReadingAndOrderEntry()
    {
        var readings = new Dictionary<Guid, int> { [Guid.NewGuid()] = 120_000 };
        var vehicleId = readings.Keys.Single();
        Assert.Equal(120_000, MaintenanceReminderRules.LatestMileage(readings, vehicleId, 118_000));
        Assert.Equal(121_500, MaintenanceReminderRules.LatestMileage(readings, vehicleId, 121_500));
        Assert.Null(MaintenanceReminderRules.LatestMileage(readings, Guid.NewGuid(), null));
    }
}
