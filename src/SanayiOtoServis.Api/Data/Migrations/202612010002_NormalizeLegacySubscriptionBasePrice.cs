using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612010002_NormalizeLegacySubscriptionBasePrice")]
public sealed class NormalizeLegacySubscriptionBasePrice : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        // Subscriptions created before the plan catalog was introduced were stored with
        // BaseMonthlyPrice = MonthlyPrice. A comped subscription therefore looked like it had
        // no list price, and a later plan change would silently start charging the business.
        // Restore the catalog list price while keeping the granted monthly price (usually 0),
        // so the absolute discount is preserved when the plan changes.
        migrationBuilder.Sql("""
            UPDATE "Subscriptions"
            SET "BaseMonthlyPrice" = CASE lower("PlanCode")
                WHEN 'starter' THEN 1490
                WHEN 'professional' THEN 2990
                WHEN 'enterprise' THEN 5990
                ELSE "BaseMonthlyPrice"
            END
            WHERE "BaseMonthlyPrice" = 0
              AND "MonthlyPrice" = 0;
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        // Data-only correction; reverting would turn comped subscriptions back into
        // zero-list-price records and could cause unexpected charges on a plan change.
    }
}
