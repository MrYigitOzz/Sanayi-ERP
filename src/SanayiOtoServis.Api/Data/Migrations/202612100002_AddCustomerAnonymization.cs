using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612100002_AddCustomerAnonymization")]
public sealed class AddCustomerAnonymization : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE "Customers" ADD COLUMN IF NOT EXISTS "AnonymizedAt" timestamptz NULL;
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE "Customers" DROP COLUMN IF EXISTS "AnonymizedAt";
            """);
    }
}
