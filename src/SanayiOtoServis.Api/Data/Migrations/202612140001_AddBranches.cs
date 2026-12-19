using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612140001_AddBranches")]
public sealed class AddBranches : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "Branches" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "Name" text NOT NULL,
                "City" text NULL,
                "District" text NULL,
                "AddressLine" text NULL,
                "Phone" text NULL,
                "IsActive" boolean NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_Branches_TenantId_Name" ON "Branches" ("TenantId", "Name");
            CREATE TABLE IF NOT EXISTS "MembershipBranches" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "UserId" uuid NOT NULL,
                "BranchId" uuid NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_MembershipBranches_TenantId_UserId_BranchId" ON "MembershipBranches" ("TenantId", "UserId", "BranchId");

            ALTER TABLE "WorkOrders" ADD COLUMN IF NOT EXISTS "BranchId" uuid NULL;
            ALTER TABLE "Appointments" ADD COLUMN IF NOT EXISTS "BranchId" uuid NULL;
            ALTER TABLE "CashEntries" ADD COLUMN IF NOT EXISTS "BranchId" uuid NULL;
            ALTER TABLE "CashDayClosings" ADD COLUMN IF NOT EXISTS "BranchId" uuid NULL;
            """);

        // Every existing business gets a central branch; all rows are assigned to it so the
        // new scope filter never hides historical data.
        migrationBuilder.Sql("""
            INSERT INTO "Branches" ("Id","TenantId","CreatedAt","CreatedByUserId","Name","City","District","AddressLine","Phone","IsActive")
            SELECT gen_random_uuid(), b."Id", now(), NULL, 'Merkez', b."City", b."District", b."AddressLine", b."Phone", true
            FROM "Businesses" b
            WHERE NOT EXISTS (SELECT 1 FROM "Branches" br WHERE br."TenantId" = b."Id");
            """);
        foreach (var table in new[] { "WorkOrders", "Appointments", "CashEntries", "CashDayClosings" })
        {
            migrationBuilder.Sql($"""
                UPDATE "{table}" t SET "BranchId" = (
                    SELECT br."Id" FROM "Branches" br WHERE br."TenantId" = t."TenantId" ORDER BY br."CreatedAt", br."Id" LIMIT 1)
                WHERE t."BranchId" IS NULL;
                DO $$
                BEGIN
                  IF NOT EXISTS (SELECT 1 FROM "{table}" WHERE "BranchId" IS NULL) THEN
                    ALTER TABLE "{table}" ALTER COLUMN "BranchId" SET NOT NULL;
                  END IF;
                END $$;
                CREATE INDEX IF NOT EXISTS "IX_{table}_TenantId_BranchId" ON "{table}" ("TenantId", "BranchId");
                """);
        }

        migrationBuilder.Sql("""
            DROP INDEX IF EXISTS "IX_CashDayClosings_TenantId_ClosingDate";
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_CashDayClosings_TenantId_BranchId_ClosingDate" ON "CashDayClosings" ("TenantId", "BranchId", "ClosingDate");
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            DROP INDEX IF EXISTS "IX_CashDayClosings_TenantId_BranchId_ClosingDate";
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_CashDayClosings_TenantId_ClosingDate" ON "CashDayClosings" ("TenantId", "ClosingDate");
            ALTER TABLE "WorkOrders" DROP COLUMN IF EXISTS "BranchId";
            ALTER TABLE "Appointments" DROP COLUMN IF EXISTS "BranchId";
            ALTER TABLE "CashEntries" DROP COLUMN IF EXISTS "BranchId";
            ALTER TABLE "CashDayClosings" DROP COLUMN IF EXISTS "BranchId";
            DROP TABLE IF EXISTS "MembershipBranches";
            DROP TABLE IF EXISTS "Branches";
            """);
    }
}
