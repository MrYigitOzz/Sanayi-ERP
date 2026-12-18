using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612110002_AddSmsOutboxAndAppointmentWorkOrder")]
public sealed class AddSmsOutboxAndAppointmentWorkOrder : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE "Appointments" ADD COLUMN IF NOT EXISTS "WorkOrderId" uuid NULL;
            CREATE INDEX IF NOT EXISTS "IX_Appointments_TenantId_WorkOrderId" ON "Appointments" ("TenantId", "WorkOrderId");
            """);
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "SmsOutbox" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "To" text NOT NULL,
                "Body" text NOT NULL,
                "IdempotencyKey" text NOT NULL,
                "Status" text NOT NULL,
                "SentAt" timestamptz NULL,
                "Attempts" integer NOT NULL,
                "LastError" text NULL,
                "NextAttemptAt" timestamptz NULL
            );
            """);
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_SmsOutbox_TenantId_IdempotencyKey\" ON \"SmsOutbox\" (\"TenantId\", \"IdempotencyKey\");");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"SmsOutbox\";");
        migrationBuilder.Sql("DROP INDEX IF EXISTS \"IX_Appointments_TenantId_WorkOrderId\";");
        migrationBuilder.Sql("ALTER TABLE \"Appointments\" DROP COLUMN IF EXISTS \"WorkOrderId\";");
    }
}
