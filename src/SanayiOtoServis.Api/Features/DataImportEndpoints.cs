using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;
using SanayiOtoServis.Api.Features.DataImport;

namespace SanayiOtoServis.Api.Features;

/// <summary>
/// Admin-only bulk import endpoints. Preview never writes data; commit is
/// idempotent, re-validates every submitted row and records a tenant-scoped batch
/// in the audit history.
/// </summary>
public static class DataImportEndpoints
{
    public const long MaxUploadBytes = 4 * 1024 * 1024;

    public static void MapDataImportEndpoints(this RouteGroupBuilder api)
    {
        var imports = api.MapGroup("/imports")
            .RequireAuthorization("Manager")
            .RequireRateLimiting("import");

        imports.MapGet("", async (int? take, AppDbContext db, CancellationToken cancellationToken) =>
        {
            var limit = Math.Clamp(take ?? 20, 1, 100);
            var rows = await db.DataImportBatches.AsNoTracking()
                .OrderByDescending(x => x.CreatedAt)
                .Take(limit)
                .Select(x => new
                {
                    x.Id,
                    x.Kind,
                    x.FileName,
                    x.TotalRows,
                    x.CreatedCount,
                    x.LinkedCount,
                    x.SkippedCount,
                    x.FailedCount,
                    x.CreatedAt
                })
                .ToListAsync(cancellationToken);
            return Results.Ok(rows);
        });

        imports.MapGet("/template/{kind}", (string kind) =>
        {
            if (!ImportKinds.IsValid(kind)) return Results.BadRequest(new { message = "Geçersiz içe aktarma türü." });
            var csv = Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(SpreadsheetReader.CsvTemplate(kind))).ToArray();
            var fileName = kind switch
            {
                ImportKinds.Customers => "musteriler-sablonu.csv",
                ImportKinds.Vehicles => "araclar-sablonu.csv",
                _ => "stok-sablonu.csv"
            };
            return Results.File(csv, "text/csv; charset=utf-8", fileName);
        });

        imports.MapPost("/preview", async (HttpRequest request, AppDbContext db, TenantScope scope, CancellationToken cancellationToken) =>
        {
            if (!request.HasFormContentType)
                return Results.BadRequest(new { message = "Dosya yüklemek için multipart/form-data isteği gerekli." });

            var form = await request.ReadFormAsync(cancellationToken);
            var kind = form["kind"].ToString();
            if (!ImportKinds.IsValid(kind)) return Results.BadRequest(new { message = "Geçersiz içe aktarma türü." });
            if (kind == ImportKinds.Inventory && !await InventoryAllowedAsync(db, scope, cancellationToken))
                return Results.Json(new { message = PlanMessage("Stok") }, statusCode: StatusCodes.Status403Forbidden);

            var file = form.Files.GetFile("file");
            if (file is null || file.Length == 0) return Results.BadRequest(new { message = "Bir .xlsx veya CSV dosyası seçin." });
            if (file.Length > MaxUploadBytes) return Results.BadRequest(new { message = "Dosya en fazla 4 MB olabilir." });

            var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
            if (extension is not (".xlsx" or ".xlsm" or ".xls" or ".csv" or ".tsv" or ".txt"))
                return Results.BadRequest(new { message = "Desteklenen dosya türleri: .xlsx, .csv, .tsv, .txt." });

            Dictionary<string, string?>? mapping = null;
            var mappingJson = form["mapping"].ToString();
            if (!string.IsNullOrWhiteSpace(mappingJson))
            {
                try
                {
                    mapping = JsonSerializer.Deserialize<Dictionary<string, string?>>(mappingJson, new JsonSerializerOptions(JsonSerializerDefaults.Web));
                }
                catch (JsonException)
                {
                    return Results.BadRequest(new { message = "Sütun eşleştirme bilgisi okunamadı." });
                }
            }

            var fileName = form["fileName"].ToString();
            if (string.IsNullOrWhiteSpace(fileName)) fileName = file.FileName;
            await using var stream = file.OpenReadStream();
            try
            {
                var preview = await ImportService.PreviewAsync(db, kind, fileName, stream, mapping, cancellationToken);
                return Results.Ok(preview);
            }
            catch (ImportException error)
            {
                return Results.BadRequest(new { message = error.Message });
            }
        });

        imports.MapPost("/commit", async (ImportCommitRequest request, AppDbContext db, TenantScope scope, CancellationToken cancellationToken) =>
        {
            if (!ImportKinds.IsValid(request.Kind)) return Results.BadRequest(new { message = "Geçersiz içe aktarma türü." });
            if (request.Kind == ImportKinds.Inventory && !await InventoryAllowedAsync(db, scope, cancellationToken))
                return Results.Json(new { message = PlanMessage("Stok") }, statusCode: StatusCodes.Status403Forbidden);

            try
            {
                var result = await ImportService.CommitAsync(db, request.Kind, request.FileName, request.IdempotencyKey,
                    request.Rows, scope.TenantId, scope.UserId, cancellationToken, scope.OperationBranchId);
                return Results.Ok(result);
            }
            catch (ImportValidationException error)
            {
                return Results.BadRequest(new { message = error.Message, errors = error.Errors });
            }
            catch (ImportException error)
            {
                return Results.BadRequest(new { message = error.Message });
            }
        });
    }

    private static async Task<bool> InventoryAllowedAsync(AppDbContext db, TenantScope scope, CancellationToken cancellationToken)
    {
        if (scope.TenantId is not Guid tenant) return false;
        var planCode = await db.Subscriptions.IgnoreQueryFilters()
            .Where(x => x.TenantId == tenant)
            .OrderByDescending(x => x.CreatedAt)
            .Select(x => x.PlanCode)
            .FirstOrDefaultAsync(cancellationToken);
        return scope.HasFeature(planCode, SubscriptionPlans.Inventory);
    }

    private static string PlanMessage(string area) =>
        $"{area} içe aktarma mevcut abonelik planınıza dahil değil. Planınızı yükseltmek için Abonelik ekranını açın.";
}
