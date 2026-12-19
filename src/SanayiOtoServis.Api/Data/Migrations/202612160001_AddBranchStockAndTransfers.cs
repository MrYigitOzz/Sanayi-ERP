using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612160001_AddBranchStockAndTransfers")]
public sealed class AddBranchStockAndTransfers : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "BranchStocks" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "BranchId" uuid NOT NULL,
                "PartId" uuid NOT NULL,
                "QuantityOnHand" numeric(14,3) NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_BranchStocks_TenantId_BranchId_PartId" ON "BranchStocks" ("TenantId", "BranchId", "PartId");

            CREATE TABLE IF NOT EXISTS "StockTransfers" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "Number" text NOT NULL,
                "FromBranchId" uuid NOT NULL,
                "ToBranchId" uuid NOT NULL,
                "Status" text NOT NULL,
                "Note" text NULL,
                "ReceivedAt" timestamptz NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_StockTransfers_TenantId_Number" ON "StockTransfers" ("TenantId", "Number");

            CREATE TABLE IF NOT EXISTS "StockTransferLines" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "TransferId" uuid NOT NULL,
                "PartId" uuid NOT NULL,
                "Quantity" numeric(14,3) NOT NULL,
                CONSTRAINT "FK_StockTransferLines_StockTransfers_TransferId"
                    FOREIGN KEY ("TransferId") REFERENCES "StockTransfers" ("Id") ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS "IX_StockTransferLines_TenantId_TransferId" ON "StockTransferLines" ("TenantId", "TransferId");

            -- Existing stock belongs to each business's central branch.
            INSERT INTO "BranchStocks" ("Id","TenantId","CreatedAt","CreatedByUserId","BranchId","PartId","QuantityOnHand")
            SELECT gen_random_uuid(), p."TenantId", now(), NULL,
                   (SELECT br."Id" FROM "Branches" br WHERE br."TenantId" = p."TenantId" ORDER BY br."CreatedAt", br."Id" LIMIT 1),
                   p."Id", p."QuantityOnHand"
            FROM "InventoryParts" p
            WHERE EXISTS (SELECT 1 FROM "Branches" br WHERE br."TenantId" = p."TenantId")
              AND NOT EXISTS (SELECT 1 FROM "BranchStocks" s WHERE s."PartId" = p."Id");
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"StockTransferLines\";");
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"StockTransfers\";");
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"BranchStocks\";");
    }
}
