using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612130009_AddFeatureOverridesAndPlatformSettings")]
public sealed class AddFeatureOverridesAndPlatformSettings : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "TenantFeatureOverrides" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "FeatureCode" text NOT NULL,
                "IsEnabled" boolean NOT NULL,
                "Note" text NULL,
                "UpdatedAt" timestamptz NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_TenantFeatureOverrides_TenantId_FeatureCode" ON "TenantFeatureOverrides" ("TenantId", "FeatureCode");
            CREATE TABLE IF NOT EXISTS "PlatformSettings" (
                "Key" text PRIMARY KEY,
                "Value" text NOT NULL,
                "UpdatedAt" timestamptz NOT NULL,
                "UpdatedByUserId" uuid NULL
            );
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"TenantFeatureOverrides\";");
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"PlatformSettings\";");
    }
}
