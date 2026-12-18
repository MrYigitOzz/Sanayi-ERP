using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Customer-level KVKK endpoints used by the service business. Managers may export;
/// only the business owner may anonymize. Both actions are written to the tenant audit
/// trail.
/// </summary>
public static class PrivacyEndpoints
{
    public static void MapPrivacyEndpoints(this RouteGroupBuilder api)
    {
        var privacy = api.MapGroup("/customers/{customerId:guid}/privacy")
            .RequireAuthorization("Manager")
            .RequireRateLimiting("privacy");

        privacy.MapGet("/export", async (Guid customerId, AppDbContext db, TenantScope scope, CancellationToken ct) =>
        {
            var export = await CustomerPrivacy.ExportAsync(db, scope, customerId, ct);
            return export is null
                ? Results.NotFound(new { message = "Müşteri bulunamadı." })
                : Results.File(export.Content, "application/json; charset=utf-8", export.FileName);
        });

        privacy.MapPost("/anonymize", async (
            Guid customerId,
            AnonymizeCustomerRequest request,
            AppDbContext db,
            TenantScope scope,
            CancellationToken ct) =>
        {
            var reason = request.Reason?.Trim() ?? "";
            if (reason.Length is < CustomerPrivacy.MinimumReasonLength or > CustomerPrivacy.MaximumReasonLength)
                return Results.BadRequest(new { message = $"Gerekçe {CustomerPrivacy.MinimumReasonLength}–{CustomerPrivacy.MaximumReasonLength} karakter olmalı." });
            if (!string.Equals(request.Confirmation?.Trim(), CustomerPrivacy.AnonymizeConfirmation, StringComparison.Ordinal))
                return Results.BadRequest(new { message = "Onay metni eşleşmiyor. Büyük harflerle ANONİMLEŞTİR yazın." });

            var result = await CustomerPrivacy.AnonymizeAsync(db, scope, customerId, reason, ct);
            if (result is null) return Results.NotFound(new { message = "Müşteri bulunamadı." });
            if (result.AlreadyAnonymized)
                return Results.Conflict(new { message = "Bu müşteri daha önce anonimleştirilmiş.", result.AnonymizedAt });
            return Results.Ok(result);
        }).RequireAuthorization("Owner");
    }
}

public sealed record AnonymizeCustomerRequest(string? Reason, string? Confirmation);
