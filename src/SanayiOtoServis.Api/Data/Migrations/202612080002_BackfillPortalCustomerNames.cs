using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612080002_BackfillPortalCustomerNames")]
public sealed class BackfillPortalCustomerNames : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        // Before the claim flow copied account names onto the customer record, a plate-first
        // intake stayed as "Araç Sahibi" even after the owner redeemed a portal invite. Fill
        // those existing records from the active vehicle owner whose account e-mail matches
        // the customer e-mail. Company records and manually entered names are left untouched.
        migrationBuilder.Sql("""
            UPDATE "Customers" AS c
            SET "FirstName" = trim(u."FirstName"),
                "LastName" = trim(u."LastName")
            FROM "Users" AS u
            WHERE c."FirstName" = 'Araç'
              AND c."LastName" = 'Sahibi'
              AND (c."CompanyName" IS NULL OR trim(c."CompanyName") = '')
              AND c."Email" IS NOT NULL
              AND trim(c."Email") <> ''
              AND lower(trim(c."Email")) = lower(trim(u."Email"))
              AND trim(u."FirstName") <> ''
              AND trim(u."LastName") <> ''
              AND EXISTS (
                  SELECT 1
                  FROM "CustomerVehicles" AS cv
                  INNER JOIN "VehicleOwnerships" AS o
                      ON o."VehicleId" = cv."VehicleId"
                     AND o."UserId" = u."Id"
                     AND o."ValidTo" IS NULL
                  WHERE cv."CustomerId" = c."Id"
                    AND cv."TenantId" = c."TenantId"
              );
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        // Data backfill only; the previous placeholder names cannot be reconstructed safely.
    }
}
