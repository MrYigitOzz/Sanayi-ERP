using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612110001_AddWorkOrderTemplatesAndReminderTracking")]
public sealed class AddWorkOrderTemplatesAndReminderTracking : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE "WorkOrderActivities" ADD COLUMN IF NOT EXISTS "ReminderQueuedAt" timestamptz NULL;
            """);
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "WorkOrderTemplates" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "Name" text NOT NULL,
                "Description" text NULL
            );
            """);
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "WorkOrderTemplateLines" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "TemplateId" uuid NOT NULL,
                "Type" text NOT NULL,
                "Description" text NOT NULL,
                "Quantity" numeric(14,3) NOT NULL,
                "UnitPrice" numeric(14,2) NOT NULL,
                "PartId" uuid NULL,
                CONSTRAINT "FK_WorkOrderTemplateLines_WorkOrderTemplates_TemplateId"
                    FOREIGN KEY ("TemplateId") REFERENCES "WorkOrderTemplates" ("Id") ON DELETE CASCADE
            );
            """);
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_WorkOrderTemplates_TenantId_Name\" ON \"WorkOrderTemplates\" (\"TenantId\", \"Name\");");
        migrationBuilder.Sql("CREATE INDEX IF NOT EXISTS \"IX_WorkOrderTemplateLines_TenantId_TemplateId\" ON \"WorkOrderTemplateLines\" (\"TenantId\", \"TemplateId\");");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"WorkOrderTemplateLines\";");
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"WorkOrderTemplates\";");
        migrationBuilder.Sql("ALTER TABLE \"WorkOrderActivities\" DROP COLUMN IF EXISTS \"ReminderQueuedAt\";");
    }
}
