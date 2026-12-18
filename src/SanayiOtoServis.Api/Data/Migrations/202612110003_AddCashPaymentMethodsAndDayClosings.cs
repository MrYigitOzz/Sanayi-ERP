using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612110003_AddCashPaymentMethodsAndDayClosings")]
public sealed class AddCashPaymentMethodsAndDayClosings : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE "CashEntries" ADD COLUMN IF NOT EXISTS "PaymentMethod" text NULL;
            """);
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "CashDayClosings" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "ClosingDate" date NOT NULL,
                "ExpectedCash" numeric(14,2) NOT NULL,
                "ExpectedCard" numeric(14,2) NOT NULL,
                "ExpectedTransfer" numeric(14,2) NOT NULL,
                "ExpectedOther" numeric(14,2) NOT NULL,
                "ExpectedUnspecified" numeric(14,2) NOT NULL,
                "CountedCash" numeric(14,2) NOT NULL,
                "Difference" numeric(14,2) NOT NULL,
                "Note" text NULL,
                "ClosedAt" timestamptz NOT NULL
            );
            """);
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_CashDayClosings_TenantId_ClosingDate\" ON \"CashDayClosings\" (\"TenantId\", \"ClosingDate\");");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"CashDayClosings\";");
        migrationBuilder.Sql("ALTER TABLE \"CashEntries\" DROP COLUMN IF EXISTS \"PaymentMethod\";");
    }
}
