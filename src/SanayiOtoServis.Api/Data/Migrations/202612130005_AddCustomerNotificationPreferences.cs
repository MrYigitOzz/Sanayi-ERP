using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612130005_AddCustomerNotificationPreferences")]
public sealed class AddCustomerNotificationPreferences : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE "Customers" ADD COLUMN IF NOT EXISTS "NotifyEmail" boolean NOT NULL DEFAULT true;
            ALTER TABLE "Customers" ADD COLUMN IF NOT EXISTS "NotifySms" boolean NOT NULL DEFAULT true;
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Customers\" DROP COLUMN IF EXISTS \"NotifyEmail\";");
        migrationBuilder.Sql("ALTER TABLE \"Customers\" DROP COLUMN IF EXISTS \"NotifySms\";");
    }
}
