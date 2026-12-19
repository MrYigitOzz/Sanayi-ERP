using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612130002_AddCorporateCustomerFields")]
public sealed class AddCorporateCustomerFields : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE "Customers" ADD COLUMN IF NOT EXISTS "Kind" text NOT NULL DEFAULT 'Individual';
            ALTER TABLE "Customers" ADD COLUMN IF NOT EXISTS "TaxNumber" text NULL;
            ALTER TABLE "Customers" ADD COLUMN IF NOT EXISTS "TaxOffice" text NULL;
            ALTER TABLE "Customers" ADD COLUMN IF NOT EXISTS "ContactName" text NULL;
            UPDATE "Customers" SET "Kind"='Company' WHERE "CompanyName" IS NOT NULL AND "Kind"='Individual';
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_Customers_TenantId_TaxNumber" ON "Customers" ("TenantId", "TaxNumber") WHERE "TaxNumber" IS NOT NULL;
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP INDEX IF EXISTS \"IX_Customers_TenantId_TaxNumber\";");
        foreach (var column in new[] { "Kind", "TaxNumber", "TaxOffice", "ContactName" })
            migrationBuilder.Sql($"ALTER TABLE \"Customers\" DROP COLUMN IF EXISTS \"{column}\";");
    }
}
