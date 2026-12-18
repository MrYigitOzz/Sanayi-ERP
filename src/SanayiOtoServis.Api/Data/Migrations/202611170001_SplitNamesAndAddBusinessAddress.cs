using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202611170001_SplitNamesAndAddBusinessAddress")]
public sealed class SplitNamesAndAddBusinessAddress : Migration
{
    private const string CompanyKeywordPattern = "(oto|servis|otomotiv|ltd|şti|a\\.ş|ticaret|sanayi|filo|lojistik|nakliyat)";

    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"FirstName\" text NOT NULL DEFAULT '';");
        migrationBuilder.Sql("ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"LastName\" text NOT NULL DEFAULT '';");
        migrationBuilder.Sql("""
            DO $$
            DECLARE
                display_name text;
            BEGIN
                IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Users' AND column_name = 'DisplayName') THEN
                    FOR display_name IN SELECT "DisplayName" FROM "Users" WHERE "FirstName" = '' AND "LastName" = '' AND "DisplayName" <> '' LOOP
                        UPDATE "Users"
                        SET "FirstName" = CASE
                                WHEN position(' ' in btrim(display_name)) > 0
                                    THEN btrim(left(btrim(display_name), length(btrim(display_name)) - position(' ' in reverse(btrim(display_name)))))
                                ELSE btrim(display_name) END,
                            "LastName" = CASE
                                WHEN position(' ' in btrim(display_name)) > 0
                                    THEN right(btrim(display_name), position(' ' in reverse(btrim(display_name))) - 1)
                                ELSE '' END
                        WHERE "DisplayName" = display_name AND "FirstName" = '' AND "LastName" = '';
                    END LOOP;
                    ALTER TABLE "Users" DROP COLUMN "DisplayName";
                END IF;
            END $$;
            """);

        migrationBuilder.Sql("ALTER TABLE \"Customers\" ADD COLUMN IF NOT EXISTS \"FirstName\" text NOT NULL DEFAULT '';");
        migrationBuilder.Sql("ALTER TABLE \"Customers\" ADD COLUMN IF NOT EXISTS \"LastName\" text NOT NULL DEFAULT '';");
        migrationBuilder.Sql("ALTER TABLE \"Customers\" ADD COLUMN IF NOT EXISTS \"CompanyName\" text NULL;");
        migrationBuilder.Sql($"""
            DO $$
            DECLARE
                customer_name text;
                is_company boolean;
            BEGIN
                IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Customers' AND column_name = 'Name') THEN
                    FOR customer_name IN SELECT "Name" FROM "Customers" WHERE "FirstName" = '' AND "LastName" = '' AND "CompanyName" IS NULL AND "Name" <> '' LOOP
                        is_company := btrim(customer_name) ~* '{CompanyKeywordPattern}';
                        UPDATE "Customers"
                        SET "CompanyName" = CASE WHEN is_company THEN btrim(customer_name) ELSE NULL END,
                            "FirstName" = CASE
                                WHEN is_company THEN ''
                                WHEN position(' ' in btrim(customer_name)) > 0
                                    THEN btrim(left(btrim(customer_name), length(btrim(customer_name)) - position(' ' in reverse(btrim(customer_name)))))
                                ELSE btrim(customer_name) END,
                            "LastName" = CASE
                                WHEN is_company THEN ''
                                WHEN position(' ' in btrim(customer_name)) > 0
                                    THEN right(btrim(customer_name), position(' ' in reverse(btrim(customer_name))) - 1)
                                ELSE '' END
                        WHERE "Name" = customer_name AND "FirstName" = '' AND "LastName" = '' AND "CompanyName" IS NULL;
                    END LOOP;
                    ALTER TABLE "Customers" DROP COLUMN "Name";
                END IF;
            END $$;
            """);

        migrationBuilder.Sql("ALTER TABLE \"Businesses\" ADD COLUMN IF NOT EXISTS \"City\" text NOT NULL DEFAULT '';");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" ADD COLUMN IF NOT EXISTS \"District\" text NOT NULL DEFAULT '';");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" ADD COLUMN IF NOT EXISTS \"AddressLine\" text NOT NULL DEFAULT '';");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" ADD COLUMN IF NOT EXISTS \"PostalCode\" text NULL;");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" DROP COLUMN IF EXISTS \"PostalCode\";");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" DROP COLUMN IF EXISTS \"AddressLine\";");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" DROP COLUMN IF EXISTS \"District\";");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" DROP COLUMN IF EXISTS \"City\";");

        migrationBuilder.Sql("ALTER TABLE \"Customers\" ADD COLUMN IF NOT EXISTS \"Name\" text NOT NULL DEFAULT '';");
        migrationBuilder.Sql("UPDATE \"Customers\" SET \"Name\" = COALESCE(NULLIF(\"CompanyName\", ''), btrim(\"FirstName\" || ' ' || \"LastName\")) WHERE \"Name\" = '';");
        migrationBuilder.Sql("ALTER TABLE \"Customers\" DROP COLUMN IF EXISTS \"CompanyName\";");
        migrationBuilder.Sql("ALTER TABLE \"Customers\" DROP COLUMN IF EXISTS \"LastName\";");
        migrationBuilder.Sql("ALTER TABLE \"Customers\" DROP COLUMN IF EXISTS \"FirstName\";");

        migrationBuilder.Sql("ALTER TABLE \"Users\" ADD COLUMN IF NOT EXISTS \"DisplayName\" text NOT NULL DEFAULT '';");
        migrationBuilder.Sql("UPDATE \"Users\" SET \"DisplayName\" = btrim(\"FirstName\" || ' ' || \"LastName\") WHERE \"DisplayName\" = '';");
        migrationBuilder.Sql("ALTER TABLE \"Users\" DROP COLUMN IF EXISTS \"LastName\";");
        migrationBuilder.Sql("ALTER TABLE \"Users\" DROP COLUMN IF EXISTS \"FirstName\";");
    }
}
