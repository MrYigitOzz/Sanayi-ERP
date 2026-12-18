using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using SanayiOtoServis.Api.Data;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Readiness check for the primary database. Liveness stays dependency-free so a
/// database restart does not make the orchestrator kill an otherwise healthy API.
/// </summary>
public sealed class DatabaseHealthCheck(IServiceScopeFactory scopeFactory) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken cancellationToken = default)
    {
        try
        {
            await using var scope = scopeFactory.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return await db.Database.CanConnectAsync(cancellationToken)
                ? HealthCheckResult.Healthy("PostgreSQL bağlantısı kuruldu.")
                : HealthCheckResult.Unhealthy("PostgreSQL bağlantısı kurulamadı.");
        }
        catch (Exception ex)
        {
            return HealthCheckResult.Unhealthy("PostgreSQL bağlantı denetimi başarısız.", ex);
        }
    }
}

/// <summary>
/// Readiness check for the private document volume. A full or read-only volume breaks
/// photo/PDF uploads even while the database remains healthy.
/// </summary>
public sealed class DocumentStorageHealthCheck(IDocumentStorage storage) : IHealthCheck
{
    public Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken cancellationToken = default)
    {
        try
        {
            Directory.CreateDirectory(storage.RootPath);
            var probe = Path.Combine(storage.RootPath, $".health-{Guid.NewGuid():N}");
            File.WriteAllText(probe, "ok");
            File.Delete(probe);
            return Task.FromResult(HealthCheckResult.Healthy("Belge dizini yazılabilir."));
        }
        catch (Exception ex)
        {
            return Task.FromResult(HealthCheckResult.Unhealthy("Belge dizini yazılamıyor.", ex));
        }
    }
}
