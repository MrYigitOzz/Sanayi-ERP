using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612130007_AddBusinessLifecycleStatus")]
public sealed class AddBusinessLifecycleStatus : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE "Businesses" ADD COLUMN IF NOT EXISTS "Status" text NOT NULL DEFAULT 'Active';
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" DROP COLUMN IF EXISTS \"Status\";");
    }
}
