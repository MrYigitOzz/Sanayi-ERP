using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612110004_AddWorkOrderWarranty")]
public sealed class AddWorkOrderWarranty : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE "WorkOrders" ADD COLUMN IF NOT EXISTS "WarrantyMonths" integer NULL;
            ALTER TABLE "WorkOrders" ADD COLUMN IF NOT EXISTS "WarrantyKmLimit" integer NULL;
            ALTER TABLE "WorkOrders" ADD COLUMN IF NOT EXISTS "WarrantyStartMileage" integer NULL;
            ALTER TABLE "WorkOrders" ADD COLUMN IF NOT EXISTS "WarrantyEndsAt" timestamptz NULL;
            CREATE INDEX IF NOT EXISTS "IX_WorkOrders_VehicleId_WarrantyEndsAt" ON "WorkOrders" ("VehicleId", "WarrantyEndsAt");
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP INDEX IF EXISTS \"IX_WorkOrders_VehicleId_WarrantyEndsAt\";");
        migrationBuilder.Sql("ALTER TABLE \"WorkOrders\" DROP COLUMN IF EXISTS \"WarrantyEndsAt\";");
        migrationBuilder.Sql("ALTER TABLE \"WorkOrders\" DROP COLUMN IF EXISTS \"WarrantyStartMileage\";");
        migrationBuilder.Sql("ALTER TABLE \"WorkOrders\" DROP COLUMN IF EXISTS \"WarrantyKmLimit\";");
        migrationBuilder.Sql("ALTER TABLE \"WorkOrders\" DROP COLUMN IF EXISTS \"WarrantyMonths\";");
    }
}
