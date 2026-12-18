using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612080001_AddPendingSubscriptionPlan")]
public sealed class AddPendingSubscriptionPlan : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" ADD COLUMN IF NOT EXISTS \"PendingPlanCode\" text NULL;");
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" ADD COLUMN IF NOT EXISTS \"PendingBillingCycle\" text NULL;");
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" ADD COLUMN IF NOT EXISTS \"PendingBaseMonthlyPrice\" numeric NULL;");
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" ADD COLUMN IF NOT EXISTS \"PendingMonthlyPrice\" numeric NULL;");
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" ADD COLUMN IF NOT EXISTS \"PendingEffectiveOn\" date NULL;");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" DROP COLUMN IF EXISTS \"PendingEffectiveOn\";");
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" DROP COLUMN IF EXISTS \"PendingMonthlyPrice\";");
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" DROP COLUMN IF EXISTS \"PendingBaseMonthlyPrice\";");
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" DROP COLUMN IF EXISTS \"PendingBillingCycle\";");
        migrationBuilder.Sql("ALTER TABLE \"Subscriptions\" DROP COLUMN IF EXISTS \"PendingPlanCode\";");
    }
}
