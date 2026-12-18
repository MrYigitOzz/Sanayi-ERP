using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202611290001_AddSubscriptionPlan")]
public sealed class AddSubscriptionPlan : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" ADD COLUMN IF NOT EXISTS \"PlanCode\" text NOT NULL DEFAULT 'starter';");
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" ADD COLUMN IF NOT EXISTS \"BaseMonthlyPrice\" numeric NOT NULL DEFAULT 0;");
        migrationBuilder.Sql("UPDATE \"Subscriptions\" SET \"PlanCode\" = 'starter' WHERE \"PlanCode\" IS NULL OR \"PlanCode\" = '';");
        migrationBuilder.Sql("UPDATE \"Subscriptions\" SET \"BaseMonthlyPrice\" = \"MonthlyPrice\" WHERE \"BaseMonthlyPrice\" = 0;");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" DROP COLUMN IF EXISTS \"BaseMonthlyPrice\";");
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" DROP COLUMN IF EXISTS \"PlanCode\";");
    }
}
