using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612180001_AddPurchaseApprovalLimit")]
public sealed class AddPurchaseApprovalLimit : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" ADD COLUMN IF NOT EXISTS \"PurchaseApprovalLimit\" numeric(14,2) NOT NULL DEFAULT 0;");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" DROP COLUMN IF EXISTS \"PurchaseApprovalLimit\";");
    }
}
