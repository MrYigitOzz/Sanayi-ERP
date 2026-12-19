namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Process-wide maintenance switch. Loaded from PlatformSettings at startup and updated
/// by the platform console; checks are lock-free via an immutable snapshot.
/// </summary>
public sealed class MaintenanceState
{
    private MaintenanceSnapshot _current = new(false, null);

    public bool Enabled => _current.Enabled;
    public string? Message => _current.Message;

    public void Apply(bool enabled, string? message) =>
        _current = new MaintenanceSnapshot(enabled, string.IsNullOrWhiteSpace(message) ? null : message.Trim());
}

public sealed record MaintenanceSnapshot(bool Enabled, string? Message);
