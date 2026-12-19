using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612170001_AddBranchPricesAndPurchaseOrderBranch")]
public sealed class AddBranchPricesAndPurchaseOrderBranch : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "BranchPartPrices" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "BranchId" uuid NOT NULL,
                "PartId" uuid NOT NULL,
                "SalePrice" numeric(14,2) NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_BranchPartPrices_TenantId_BranchId_PartId" ON "BranchPartPrices" ("TenantId", "BranchId", "PartId");

            ALTER TABLE "PurchaseOrders" ADD COLUMN IF NOT EXISTS "BranchId" uuid NULL;
            UPDATE "PurchaseOrders" t SET "BranchId" = (
                SELECT br."Id" FROM "Branches" br WHERE br."TenantId" = t."TenantId" ORDER BY br."CreatedAt", br."Id" LIMIT 1)
            WHERE t."BranchId" IS NULL;
            DO $$
            BEGIN
              IF NOT EXISTS (SELECT 1 FROM "PurchaseOrders" WHERE "BranchId" IS NULL) THEN
                ALTER TABLE "PurchaseOrders" ALTER COLUMN "BranchId" SET NOT NULL;
              END IF;
            END $$;
            CREATE INDEX IF NOT EXISTS "IX_PurchaseOrders_TenantId_BranchId" ON "PurchaseOrders" ("TenantId", "BranchId");
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"BranchPartPrices\";");
        migrationBuilder.Sql("ALTER TABLE \"PurchaseOrders\" DROP COLUMN IF EXISTS \"BranchId\";");
    }
}
