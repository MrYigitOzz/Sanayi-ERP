using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612130004_AddEmailChangeConfirmation")]
public sealed class AddEmailChangeConfirmation : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "PendingEmail" text NULL;
            ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "EmailChangeCodeHash" text NULL;
            ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "EmailChangeExpiresAt" timestamptz NULL;
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        foreach (var column in new[] { "PendingEmail", "EmailChangeCodeHash", "EmailChangeExpiresAt" })
            migrationBuilder.Sql($"ALTER TABLE \"Users\" DROP COLUMN IF EXISTS \"{column}\";");
    }
}
