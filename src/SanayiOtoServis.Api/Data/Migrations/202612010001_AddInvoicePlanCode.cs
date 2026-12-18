using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612010001_AddInvoicePlanCode")]
public sealed class AddInvoicePlanCode : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Invoices\" ADD COLUMN IF NOT EXISTS \"PlanCode\" text NOT NULL DEFAULT 'starter';");
        migrationBuilder.Sql("""
            UPDATE "Invoices" AS i
            SET "PlanCode" = s."PlanCode"
            FROM "Subscriptions" AS s
            WHERE i."SubscriptionId" = s."Id"
              AND (i."PlanCode" IS NULL OR i."PlanCode" = '' OR i."PlanCode" = 'starter');
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Invoices\" DROP COLUMN IF EXISTS \"PlanCode\";");
    }
}
