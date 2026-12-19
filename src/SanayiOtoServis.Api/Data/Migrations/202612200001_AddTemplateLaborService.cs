using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612200001_AddTemplateLaborService")]
public sealed class AddTemplateLaborService : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"WorkOrderTemplateLines\" ADD COLUMN IF NOT EXISTS \"LaborServiceId\" uuid NULL;");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"WorkOrderTemplateLines\" DROP COLUMN IF EXISTS \"LaborServiceId\";");
    }
}
