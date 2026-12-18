using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612100001_AddDataImportBatches")]
public sealed class AddDataImportBatches : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "DataImportBatches" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "Kind" text NOT NULL,
                "FileName" text NOT NULL,
                "IdempotencyKey" text NOT NULL,
                "TotalRows" integer NOT NULL,
                "CreatedCount" integer NOT NULL,
                "LinkedCount" integer NOT NULL,
                "SkippedCount" integer NOT NULL,
                "FailedCount" integer NOT NULL,
                "ErrorsJson" text NULL
            );
            """);
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_DataImportBatches_TenantId_IdempotencyKey\" ON \"DataImportBatches\" (\"TenantId\", \"IdempotencyKey\");");
        migrationBuilder.Sql("CREATE INDEX IF NOT EXISTS \"IX_DataImportBatches_TenantId_CreatedAt\" ON \"DataImportBatches\" (\"TenantId\", \"CreatedAt\");");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"DataImportBatches\";");
    }
}
