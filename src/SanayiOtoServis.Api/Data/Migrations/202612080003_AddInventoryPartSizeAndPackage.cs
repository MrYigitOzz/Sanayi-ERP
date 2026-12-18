using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612080003_AddInventoryPartSizeAndPackage")]
public sealed class AddInventoryPartSizeAndPackage : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"InventoryParts\" ADD COLUMN IF NOT EXISTS \"Size\" text NULL;");
        migrationBuilder.Sql("ALTER TABLE \"InventoryParts\" ADD COLUMN IF NOT EXISTS \"UnitsPerPackage\" integer NULL;");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"InventoryParts\" DROP COLUMN IF EXISTS \"UnitsPerPackage\";");
        migrationBuilder.Sql("ALTER TABLE \"InventoryParts\" DROP COLUMN IF EXISTS \"Size\";");
    }
}
