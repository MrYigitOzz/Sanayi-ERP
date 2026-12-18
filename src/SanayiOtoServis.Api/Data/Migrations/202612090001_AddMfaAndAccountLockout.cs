using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612090001_AddMfaAndAccountLockout")]
public sealed class AddMfaAndAccountLockout : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"MfaEnabled\" boolean NOT NULL DEFAULT false;");
        migrationBuilder.Sql("ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"TotpSecretProtected\" text NULL;");
        migrationBuilder.Sql("ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"LastTotpStep\" bigint NULL;");
        migrationBuilder.Sql("ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"MfaEnabledAt\" timestamptz NULL;");
        migrationBuilder.Sql("ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"FailedLoginCount\" integer NOT NULL DEFAULT 0;");
        migrationBuilder.Sql("ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"LockoutEnd\" timestamptz NULL;");

        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "MfaRecoveryCodes" (
                "Id" uuid PRIMARY KEY,
                "UserId" uuid NOT NULL,
                "CodeHash" text NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "UsedAt" timestamptz NULL
            );
            """);
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_MfaRecoveryCodes_UserId_CodeHash\" ON \"MfaRecoveryCodes\" (\"UserId\", \"CodeHash\");");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"MfaRecoveryCodes\";");
        migrationBuilder.Sql("ALTER TABLE \"Users\" DROP COLUMN IF EXISTS \"LockoutEnd\";");
        migrationBuilder.Sql("ALTER TABLE \"Users\" DROP COLUMN IF EXISTS \"FailedLoginCount\";");
        migrationBuilder.Sql("ALTER TABLE \"Users\" DROP COLUMN IF EXISTS \"MfaEnabledAt\";");
        migrationBuilder.Sql("ALTER TABLE \"Users\" DROP COLUMN IF EXISTS \"LastTotpStep\";");
        migrationBuilder.Sql("ALTER TABLE \"Users\" DROP COLUMN IF EXISTS \"TotpSecretProtected\";");
        migrationBuilder.Sql("ALTER TABLE \"Users\" DROP COLUMN IF EXISTS \"MfaEnabled\";");
    }
}
