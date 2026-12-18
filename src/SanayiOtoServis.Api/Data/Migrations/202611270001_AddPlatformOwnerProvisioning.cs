using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202611270001_AddPlatformOwnerProvisioning")]
public sealed class AddPlatformOwnerProvisioning : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"IsPlatformOwner\" boolean NOT NULL DEFAULT false;");
        migrationBuilder.Sql("ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"SessionStamp\" text NOT NULL DEFAULT '';");
        migrationBuilder.Sql("UPDATE \"Users\" SET \"SessionStamp\" = replace(gen_random_uuid()::text, '-', '') WHERE \"SessionStamp\" = '';");

        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "AccountPasswordSecrets" (
                "Id" uuid PRIMARY KEY,
                "UserId" uuid NOT NULL,
                "ProtectedPassword" text NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "UpdatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "UpdatedByUserId" uuid NULL
            );
            """);
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_AccountPasswordSecrets_UserId\" ON \"AccountPasswordSecrets\" (\"UserId\");");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"AccountPasswordSecrets\";");
        migrationBuilder.Sql("ALTER TABLE \"Users\" DROP COLUMN IF EXISTS \"SessionStamp\";");
        migrationBuilder.Sql("ALTER TABLE \"Users\" DROP COLUMN IF EXISTS \"IsPlatformOwner\";");
    }
}
