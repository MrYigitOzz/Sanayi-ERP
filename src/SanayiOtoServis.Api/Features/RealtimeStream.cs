using System.Security.Claims;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// In-process fan-out for Server-Sent Events. The API runs as a single instance, so a
/// subscriber list is enough; slow readers drop their oldest events instead of blocking
/// publishers.
/// </summary>
public sealed class RealtimeStream
{
    private readonly object _gate = new();
    private readonly List<Subscription> _subscribers = [];

    public Subscription Subscribe()
    {
        var subscription = new Subscription(this);
        lock (_gate) _subscribers.Add(subscription);
        return subscription;
    }

    public void Publish(RealtimeEvent realtimeEvent)
    {
        List<Subscription> targets;
        lock (_gate) targets = [.. _subscribers];
        foreach (var target in targets) target.TryWrite(realtimeEvent);
    }

    private void Remove(Subscription subscription)
    {
        lock (_gate) _subscribers.Remove(subscription);
    }

    public sealed class Subscription(RealtimeStream owner) : IDisposable
    {
        private readonly Channel<RealtimeEvent> _channel = Channel.CreateBounded<RealtimeEvent>(
            new BoundedChannelOptions(16) { FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true });

        public ChannelReader<RealtimeEvent> Reader => _channel.Reader;
        internal void TryWrite(RealtimeEvent realtimeEvent) => _channel.Writer.TryWrite(realtimeEvent);

        public void Dispose()
        {
            owner.Remove(this);
            _channel.Writer.TryComplete();
        }
    }
}

/// <summary>
/// All: every session. Platform: platform owners. TenantId: members of that business.
/// VehicleId: owners of that vehicle (portal).
/// </summary>
public sealed record RealtimeEvent(string Type, Guid? TenantId = null, Guid? VehicleId = null, bool Platform = false, bool All = false);

public static class RealtimeEndpoints
{
    public static void MapRealtimeEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/events/stream", async (HttpContext http, RealtimeStream stream, TenantScope scope, ClaimsPrincipal user, AppDbContext db) =>
        {
            http.Response.ContentType = "text/event-stream";
            http.Response.Headers.CacheControl = "no-cache";
            http.Response.Headers["X-Accel-Buffering"] = "no";
            var tenantId = scope.TenantId;
            var isPlatform = user.HasClaim("platform_owner", "true");
            var vehicleIds = user.FindFirstValue("app_role") == "Portal" && scope.UserId is Guid ownerId
                ? await db.VehicleOwnerships.Where(x => x.UserId == ownerId && x.ValidTo == null).Select(x => x.VehicleId).ToListAsync(http.RequestAborted)
                : [];
            using var subscription = stream.Subscribe();
            await WriteEventAsync(http, "ready", new { at = DateTimeOffset.UtcNow }, http.RequestAborted);
            try
            {
                while (!http.RequestAborted.IsCancellationRequested)
                {
                    using var timeout = CancellationTokenSource.CreateLinkedTokenSource(http.RequestAborted);
                    timeout.CancelAfter(TimeSpan.FromSeconds(20));
                    try
                    {
                        var realtimeEvent = await subscription.Reader.ReadAsync(timeout.Token);
                        var matches = realtimeEvent.All
                            || (realtimeEvent.Platform && isPlatform)
                            || (realtimeEvent.TenantId is Guid target && target == tenantId)
                            || (realtimeEvent.VehicleId is Guid vehicle && vehicleIds.Contains(vehicle));
                        if (matches) await WriteEventAsync(http, "change", new { type = realtimeEvent.Type, at = DateTimeOffset.UtcNow }, http.RequestAborted);
                    }
                    catch (OperationCanceledException) when (!http.RequestAborted.IsCancellationRequested)
                    {
                        await http.Response.WriteAsync(": ping\n\n", http.RequestAborted);
                        await http.Response.Body.FlushAsync(http.RequestAborted);
                    }
                }
            }
            catch (OperationCanceledException) { }
            return Results.Empty;
        }).RequireAuthorization();
    }

    private static async Task WriteEventAsync(HttpContext http, string name, object data, CancellationToken cancellationToken)
    {
        var payload = JsonSerializer.Serialize(data, JsonSerializerOptions.Web);
        await http.Response.WriteAsync($"event: {name}\ndata: {payload}\n\n", cancellationToken);
        await http.Response.Body.FlushAsync(cancellationToken);
    }
}
