using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612010003_AddBillingCycle")]
public sealed class AddBillingCycle : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" ADD COLUMN IF NOT EXISTS \"BillingCycle\" text NOT NULL DEFAULT 'Monthly';");
        migrationBuilder.Sql("UPDATE \"Subscriptions\" SET \"BillingCycle\" = 'Monthly' WHERE \"BillingCycle\" IS NULL OR \"BillingCycle\" = '' OR \"BillingCycle\" NOT IN ('Monthly', 'Yearly');");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" DROP COLUMN IF EXISTS \"BillingCycle\";");
    }
}
