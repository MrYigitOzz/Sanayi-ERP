using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612130003_AddVehicleOwnershipNickname")]
public sealed class AddVehicleOwnershipNickname : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"VehicleOwnerships\" ADD COLUMN IF NOT EXISTS \"Nickname\" text NULL;");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"VehicleOwnerships\" DROP COLUMN IF EXISTS \"Nickname\";");
    }
}
