using System.Threading.Channels;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// In-process fan-out for Server-Sent Events. The API runs as a single instance, so a
/// simple subscriber list is enough; each subscriber gets a bounded channel and slow
/// readers drop their oldest events instead of blocking publishers.
/// </summary>
public sealed class AnnouncementStream
{
    private readonly object _gate = new();
    private readonly List<Subscription> _subscribers = [];

    public Subscription Subscribe()
    {
        var subscription = new Subscription(this);
        lock (_gate) _subscribers.Add(subscription);
        return subscription;
    }

    public void Publish(AnnouncementEvent announcement)
    {
        List<Subscription> targets;
        lock (_gate) targets = [.. _subscribers];
        foreach (var target in targets) target.TryWrite(announcement);
    }

    private void Remove(Subscription subscription)
    {
        lock (_gate) _subscribers.Remove(subscription);
    }

    public sealed class Subscription(AnnouncementStream owner) : IDisposable
    {
        private readonly Channel<AnnouncementEvent> _channel = Channel.CreateBounded<AnnouncementEvent>(
            new BoundedChannelOptions(16) { FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true });

        public ChannelReader<AnnouncementEvent> Reader => _channel.Reader;
        internal void TryWrite(AnnouncementEvent announcement) => _channel.Writer.TryWrite(announcement);

        public void Dispose()
        {
            owner.Remove(this);
            _channel.Writer.TryComplete();
        }
    }
}

/// <summary>Type is created, updated or deleted; TenantId null means every business.</summary>
public sealed record AnnouncementEvent(string Type, Guid Id, Guid? TenantId);
