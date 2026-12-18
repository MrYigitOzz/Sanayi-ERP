using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612120001_AddReminderSettings")]
public sealed class AddReminderSettings : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE "Businesses" ADD COLUMN IF NOT EXISTS "MaintenanceReminderLeadDays" integer NOT NULL DEFAULT 7;
            ALTER TABLE "Businesses" ADD COLUMN IF NOT EXISTS "MaintenanceReminderLeadKm" integer NOT NULL DEFAULT 500;
            ALTER TABLE "Businesses" ADD COLUMN IF NOT EXISTS "AppointmentReminderHours" integer NOT NULL DEFAULT 24;
            ALTER TABLE "Businesses" ADD COLUMN IF NOT EXISTS "MaintenanceReminderEmail" boolean NOT NULL DEFAULT true;
            ALTER TABLE "Businesses" ADD COLUMN IF NOT EXISTS "MaintenanceReminderSms" boolean NOT NULL DEFAULT true;
            ALTER TABLE "Businesses" ADD COLUMN IF NOT EXISTS "AppointmentReminderEmail" boolean NOT NULL DEFAULT true;
            ALTER TABLE "Businesses" ADD COLUMN IF NOT EXISTS "AppointmentReminderSms" boolean NOT NULL DEFAULT true;
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        foreach (var column in new[] { "MaintenanceReminderLeadDays", "MaintenanceReminderLeadKm", "AppointmentReminderHours", "MaintenanceReminderEmail", "MaintenanceReminderSms", "AppointmentReminderEmail", "AppointmentReminderSms" })
            migrationBuilder.Sql($"ALTER TABLE \"Businesses\" DROP COLUMN IF EXISTS \"{column}\";");
    }
}
