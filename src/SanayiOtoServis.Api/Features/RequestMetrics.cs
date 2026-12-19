namespace SanayiOtoServis.Api.Features;

/// <summary>
/// In-memory request counters for the platform health panel. The API runs as a single
/// instance, so a process-local ring is enough; counters reset on restart.
/// </summary>
public sealed class RequestMetrics
{
    private const int MaxSamples = 500;
    private readonly object _gate = new();
    private readonly Queue<RequestSample> _samples = new();

    public void Record(DateTimeOffset at, string method, string path, int statusCode, string requestId)
    {
        lock (_gate)
        {
            _samples.Enqueue(new RequestSample(at, method, path.Length > 200 ? path[..200] : path, statusCode, requestId));
            while (_samples.Count > MaxSamples) _samples.Dequeue();
        }
    }

    public RequestMetricsSnapshot Snapshot(DateTimeOffset now)
    {
        lock (_gate)
        {
            while (_samples.Count > 0 && _samples.Peek().At < now.AddHours(-1)) _samples.Dequeue();
            var all = _samples.ToList();
            RequestWindow Window(TimeSpan span)
            {
                var since = now - span;
                var rows = all.Where(x => x.At >= since).ToList();
                return new RequestWindow(rows.Count, rows.Count(x => x.StatusCode >= 500));
            }
            return new RequestMetricsSnapshot(
                Window(TimeSpan.FromMinutes(5)),
                Window(TimeSpan.FromHours(1)),
                all.Where(x => x.StatusCode >= 500).OrderByDescending(x => x.At).Take(20).ToList());
        }
    }
}

public sealed record RequestSample(DateTimeOffset At, string Method, string Path, int StatusCode, string RequestId);
public sealed record RequestWindow(int Total, int Errors5xx);
public sealed record RequestMetricsSnapshot(RequestWindow Last5Minutes, RequestWindow LastHour, List<RequestSample> RecentErrors);
