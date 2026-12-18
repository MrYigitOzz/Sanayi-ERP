using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202611250001_AddAppointmentAvailabilityActivityStockAndIncomeSource")]
public sealed class AddAppointmentAvailabilityActivityStockAndIncomeSource : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" ADD COLUMN IF NOT EXISTS \"AppointmentOpenTime\" text NOT NULL DEFAULT '09:00';");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" ADD COLUMN IF NOT EXISTS \"AppointmentCloseTime\" text NOT NULL DEFAULT '18:00';");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" ADD COLUMN IF NOT EXISTS \"AppointmentSlotMinutes\" integer NOT NULL DEFAULT 30;");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" ADD COLUMN IF NOT EXISTS \"AppointmentCapacityPerSlot\" integer NOT NULL DEFAULT 2;");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" ADD COLUMN IF NOT EXISTS \"AppointmentWorkingDays\" text NOT NULL DEFAULT '1,2,3,4,5,6';");

        migrationBuilder.Sql("ALTER TABLE \"WorkOrderActivities\" ADD COLUMN IF NOT EXISTS \"PartId\" uuid NULL;");
        migrationBuilder.Sql("ALTER TABLE \"WorkOrderActivities\" ADD COLUMN IF NOT EXISTS \"Quantity\" numeric(14,3) NOT NULL DEFAULT 1;");

        migrationBuilder.Sql("ALTER TABLE \"CashEntries\" ADD COLUMN IF NOT EXISTS \"SourceKey\" text NULL;");
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_CashEntries_TenantId_SourceKey\" ON \"CashEntries\" (\"TenantId\", \"SourceKey\") WHERE \"SourceKey\" IS NOT NULL;");
        migrationBuilder.Sql("CREATE INDEX IF NOT EXISTS \"IX_CashEntries_TenantId_WorkOrderId\" ON \"CashEntries\" (\"TenantId\", \"WorkOrderId\");");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP INDEX IF EXISTS \"IX_CashEntries_TenantId_WorkOrderId\";");
        migrationBuilder.Sql("DROP INDEX IF EXISTS \"IX_CashEntries_TenantId_SourceKey\";");
        migrationBuilder.Sql("ALTER TABLE \"CashEntries\" DROP COLUMN IF EXISTS \"SourceKey\";");
        migrationBuilder.Sql("ALTER TABLE \"WorkOrderActivities\" DROP COLUMN IF EXISTS \"Quantity\";");
        migrationBuilder.Sql("ALTER TABLE \"WorkOrderActivities\" DROP COLUMN IF EXISTS \"PartId\";");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" DROP COLUMN IF EXISTS \"AppointmentWorkingDays\";");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" DROP COLUMN IF EXISTS \"AppointmentCapacityPerSlot\";");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" DROP COLUMN IF EXISTS \"AppointmentSlotMinutes\";");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" DROP COLUMN IF EXISTS \"AppointmentCloseTime\";");
        migrationBuilder.Sql("ALTER TABLE \"Businesses\" DROP COLUMN IF EXISTS \"AppointmentOpenTime\";");
    }
}
