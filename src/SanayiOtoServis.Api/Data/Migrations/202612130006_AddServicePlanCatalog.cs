using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612130006_AddServicePlanCatalog")]
public sealed class AddServicePlanCatalog : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "ServicePlans" (
                "Id" uuid PRIMARY KEY,
                "Code" text NOT NULL,
                "Name" text NOT NULL,
                "MonthlyPrice" numeric(14,2) NOT NULL,
                "YearlyPrice" numeric(14,2) NOT NULL,
                "Currency" text NOT NULL,
                "Description" text NOT NULL,
                "FeaturesCsv" text NOT NULL,
                "MaxUsers" integer NULL,
                "SortOrder" integer NOT NULL,
                "IsActive" boolean NOT NULL,
                "UpdatedAt" timestamptz NOT NULL
            );
            """);
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_ServicePlans_Code\" ON \"ServicePlans\" (\"Code\");");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"ServicePlans\";");
    }
}
