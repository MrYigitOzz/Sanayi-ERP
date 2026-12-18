using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612130001_AddPurchaseOrders")]
public sealed class AddPurchaseOrders : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "PurchaseOrders" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "Number" text NOT NULL,
                "SupplierId" uuid NULL,
                "Status" text NOT NULL,
                "ExpectedOn" date NULL,
                "Note" text NULL,
                "OrderedAt" timestamptz NULL,
                "ReceivedAt" timestamptz NULL
            );
            """);
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "PurchaseOrderLines" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "PurchaseOrderId" uuid NOT NULL,
                "PartId" uuid NOT NULL,
                "Quantity" numeric(14,3) NOT NULL,
                "ReceivedQuantity" numeric(14,3) NOT NULL,
                "UnitCost" numeric(14,2) NOT NULL,
                CONSTRAINT "FK_PurchaseOrderLines_PurchaseOrders_PurchaseOrderId"
                    FOREIGN KEY ("PurchaseOrderId") REFERENCES "PurchaseOrders" ("Id") ON DELETE CASCADE
            );
            """);
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_PurchaseOrders_TenantId_Number\" ON \"PurchaseOrders\" (\"TenantId\", \"Number\");");
        migrationBuilder.Sql("CREATE INDEX IF NOT EXISTS \"IX_PurchaseOrderLines_TenantId_PurchaseOrderId\" ON \"PurchaseOrderLines\" (\"TenantId\", \"PurchaseOrderId\");");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"PurchaseOrderLines\";");
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"PurchaseOrders\";");
    }
}
