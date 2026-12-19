using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612210001_AddServiceRatings")]
public sealed class AddServiceRatings : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "ServiceRatings" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "WorkOrderId" uuid NOT NULL,
                "CustomerId" uuid NOT NULL,
                "Score" integer NOT NULL,
                "Comment" text NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_ServiceRatings_TenantId_WorkOrderId" ON "ServiceRatings" ("TenantId", "WorkOrderId");
            CREATE INDEX IF NOT EXISTS "IX_ServiceRatings_TenantId_CreatedAt" ON "ServiceRatings" ("TenantId", "CreatedAt");
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"ServiceRatings\";");
    }
}
