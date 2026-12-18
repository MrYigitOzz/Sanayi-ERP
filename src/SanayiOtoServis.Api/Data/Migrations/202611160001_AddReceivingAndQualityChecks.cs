using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202611160001_AddReceivingAndQualityChecks")]
public sealed class AddReceivingAndQualityChecks : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"InventoryParts\" ADD COLUMN IF NOT EXISTS \"Barcode\" text NULL;");
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_InventoryParts_TenantId_Barcode\" ON \"InventoryParts\" (\"TenantId\", \"Barcode\") WHERE \"Barcode\" IS NOT NULL;");

        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "WorkOrderQualityCheckItems" (
                "Id" uuid NOT NULL,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamp with time zone NOT NULL,
                "CreatedByUserId" uuid NULL,
                "WorkOrderId" uuid NOT NULL,
                "Code" text NOT NULL,
                "Label" text NOT NULL,
                "Result" text NOT NULL,
                "Note" text NULL,
                "CheckedByUserId" uuid NULL,
                "CheckedAt" timestamp with time zone NULL,
                CONSTRAINT "PK_WorkOrderQualityCheckItems" PRIMARY KEY ("Id"),
                CONSTRAINT "FK_WorkOrderQualityCheckItems_WorkOrders_WorkOrderId"
                    FOREIGN KEY ("WorkOrderId") REFERENCES "WorkOrders" ("Id") ON DELETE CASCADE
            );
            """);
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_WorkOrderQualityCheckItems_TenantId_WorkOrderId_Code\" ON \"WorkOrderQualityCheckItems\" (\"TenantId\", \"WorkOrderId\", \"Code\");");

        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "StockReceipts" (
                "Id" uuid NOT NULL,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamp with time zone NOT NULL,
                "CreatedByUserId" uuid NULL,
                "IdempotencyKey" text NOT NULL,
                "PayloadHash" text NOT NULL,
                "SupplierName" text NULL,
                "Reference" text NULL,
                CONSTRAINT "PK_StockReceipts" PRIMARY KEY ("Id")
            );
            """);
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_StockReceipts_TenantId_IdempotencyKey\" ON \"StockReceipts\" (\"TenantId\", \"IdempotencyKey\");");

        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "StockReceiptLines" (
                "Id" uuid NOT NULL,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamp with time zone NOT NULL,
                "CreatedByUserId" uuid NULL,
                "ReceiptId" uuid NOT NULL,
                "PartId" uuid NOT NULL,
                "Quantity" numeric(14,3) NOT NULL,
                CONSTRAINT "PK_StockReceiptLines" PRIMARY KEY ("Id"),
                CONSTRAINT "FK_StockReceiptLines_StockReceipts_ReceiptId"
                    FOREIGN KEY ("ReceiptId") REFERENCES "StockReceipts" ("Id") ON DELETE CASCADE,
                CONSTRAINT "FK_StockReceiptLines_InventoryParts_PartId"
                    FOREIGN KEY ("PartId") REFERENCES "InventoryParts" ("Id") ON DELETE RESTRICT
            );
            """);
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_StockReceiptLines_TenantId_ReceiptId_PartId\" ON \"StockReceiptLines\" (\"TenantId\", \"ReceiptId\", \"PartId\");");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"StockReceiptLines\";");
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"StockReceipts\";");
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"WorkOrderQualityCheckItems\";");
        migrationBuilder.Sql("DROP INDEX IF EXISTS \"IX_InventoryParts_TenantId_Barcode\";");
        migrationBuilder.Sql("ALTER TABLE \"InventoryParts\" DROP COLUMN IF EXISTS \"Barcode\";");
    }
}
