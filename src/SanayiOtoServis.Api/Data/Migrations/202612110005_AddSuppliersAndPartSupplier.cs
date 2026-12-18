using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612110005_AddSuppliersAndPartSupplier")]
public sealed class AddSuppliersAndPartSupplier : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "Suppliers" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "Name" text NOT NULL,
                "Phone" text NULL,
                "Email" text NULL,
                "Notes" text NULL
            );
            """);
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_Suppliers_TenantId_Name\" ON \"Suppliers\" (\"TenantId\", \"Name\");");
        migrationBuilder.Sql("""
            ALTER TABLE "InventoryParts" ADD COLUMN IF NOT EXISTS "SupplierId" uuid NULL;
            CREATE INDEX IF NOT EXISTS "IX_InventoryParts_TenantId_SupplierId" ON "InventoryParts" ("TenantId", "SupplierId");
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP INDEX IF EXISTS \"IX_InventoryParts_TenantId_SupplierId\";");
        migrationBuilder.Sql("ALTER TABLE \"InventoryParts\" DROP COLUMN IF EXISTS \"SupplierId\";");
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"Suppliers\";");
    }
}
