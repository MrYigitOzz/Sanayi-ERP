using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612190001_AddLaborServices")]
public sealed class AddLaborServices : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "LaborServices" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "Name" text NOT NULL,
                "DefaultPrice" numeric(14,2) NOT NULL,
                "Note" text NULL,
                "IsActive" boolean NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_LaborServices_TenantId_Name" ON "LaborServices" ("TenantId", "Name");

            CREATE TABLE IF NOT EXISTS "BranchLaborPrices" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "BranchId" uuid NOT NULL,
                "LaborServiceId" uuid NOT NULL,
                "Price" numeric(14,2) NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_BranchLaborPrices_TenantId_BranchId_LaborServiceId" ON "BranchLaborPrices" ("TenantId", "BranchId", "LaborServiceId");
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"BranchLaborPrices\";");
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"LaborServices\";");
    }
}
