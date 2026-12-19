using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612150001_AddSupportTicketResolvedAt")]
public sealed class AddSupportTicketResolvedAt : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"SupportTickets\" ADD COLUMN IF NOT EXISTS \"ResolvedAt\" timestamptz NULL;");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"SupportTickets\" DROP COLUMN IF EXISTS \"ResolvedAt\";");
    }
}
