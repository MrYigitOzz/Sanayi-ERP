using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612130008_AddAnnouncements")]
public sealed class AddAnnouncements : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "Announcements" (
                "Id" uuid PRIMARY KEY,
                "Title" text NOT NULL,
                "Body" text NOT NULL,
                "Level" text NOT NULL,
                "IsActive" boolean NOT NULL,
                "StartsAt" timestamptz NOT NULL,
                "EndsAt" timestamptz NULL,
                "TenantId" uuid NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "UpdatedAt" timestamptz NOT NULL
            );
            """);
        migrationBuilder.Sql("CREATE INDEX IF NOT EXISTS \"IX_Announcements_TenantId_IsActive\" ON \"Announcements\" (\"TenantId\", \"IsActive\");");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"Announcements\";");
    }
}
