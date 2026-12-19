namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Process-wide maintenance switch with an optional planned window. Loaded from
/// PlatformSettings at startup and updated by the platform console; checks are
/// lock-free via an immutable snapshot.
/// </summary>
public sealed class MaintenanceState
{
    private MaintenanceSnapshot _current = new(false, null, null, null);

    public bool Enabled => _current.Enabled;
    public string? Message => _current.Message;
    public DateTimeOffset? StartsAt => _current.StartsAt;
    public DateTimeOffset? EndsAt => _current.EndsAt;

    public bool IsActiveAt(DateTimeOffset now) =>
        _current.Enabled
        && (_current.StartsAt is null || _current.StartsAt <= now)
        && (_current.EndsAt is null || _current.EndsAt > now);

    public void Apply(bool enabled, string? message, DateTimeOffset? startsAt = null, DateTimeOffset? endsAt = null) =>
        _current = new MaintenanceSnapshot(enabled, string.IsNullOrWhiteSpace(message) ? null : message.Trim(), startsAt, endsAt);
}

public sealed record MaintenanceSnapshot(bool Enabled, string? Message, DateTimeOffset? StartsAt, DateTimeOffset? EndsAt);
