using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202611160003_AddDiagnosticsServiceHistoryAndOdometer")]
public sealed class AddDiagnosticsServiceHistoryAndOdometer : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"Memberships\" ADD COLUMN IF NOT EXISTS \"JobTitle\" text NULL;");
        migrationBuilder.Sql("ALTER TABLE \"TeamInvites\" ADD COLUMN IF NOT EXISTS \"JobTitle\" text NULL;");
        migrationBuilder.Sql("ALTER TABLE \"WorkOrderQualityCheckItems\" ADD COLUMN IF NOT EXISTS \"ShareWithOwner\" boolean NOT NULL DEFAULT false;");
        migrationBuilder.Sql("CREATE TABLE IF NOT EXISTS \"WorkOrderDiagnoses\" (\"Id\" uuid PRIMARY KEY, \"TenantId\" uuid NOT NULL, \"WorkOrderId\" uuid NOT NULL, \"VehicleArea\" text NOT NULL, \"IssueType\" text NOT NULL, \"Outcome\" text NOT NULL, \"Note\" text NULL, \"ShareWithOwner\" boolean NOT NULL DEFAULT false, \"CreatedAt\" timestamptz NOT NULL, \"CreatedByUserId\" uuid NULL);");
        migrationBuilder.Sql("CREATE INDEX IF NOT EXISTS \"IX_WorkOrderDiagnoses_TenantId_WorkOrderId_CreatedAt\" ON \"WorkOrderDiagnoses\" (\"TenantId\", \"WorkOrderId\", \"CreatedAt\");");
        migrationBuilder.Sql("CREATE TABLE IF NOT EXISTS \"WorkOrderActivities\" (\"Id\" uuid PRIMARY KEY, \"TenantId\" uuid NOT NULL, \"WorkOrderId\" uuid NOT NULL, \"Type\" text NOT NULL, \"Summary\" text NOT NULL, \"Note\" text NULL, \"ShareWithOwner\" boolean NOT NULL DEFAULT false, \"DueAtMileage\" integer NULL, \"DueAt\" timestamptz NULL, \"CreatedAt\" timestamptz NOT NULL, \"CreatedByUserId\" uuid NULL);");
        migrationBuilder.Sql("CREATE INDEX IF NOT EXISTS \"IX_WorkOrderActivities_TenantId_WorkOrderId_CreatedAt\" ON \"WorkOrderActivities\" (\"TenantId\", \"WorkOrderId\", \"CreatedAt\");");
        migrationBuilder.Sql("CREATE TABLE IF NOT EXISTS \"VehicleMileageReadings\" (\"Id\" uuid PRIMARY KEY, \"TenantId\" uuid NOT NULL, \"VehicleId\" uuid NOT NULL, \"WorkOrderId\" uuid NOT NULL, \"Mileage\" integer NOT NULL, \"IsManagerOverride\" boolean NOT NULL DEFAULT false, \"OverrideReason\" text NULL, \"CreatedAt\" timestamptz NOT NULL, \"CreatedByUserId\" uuid NULL);");
        migrationBuilder.Sql("CREATE INDEX IF NOT EXISTS \"IX_VehicleMileageReadings_TenantId_VehicleId_CreatedAt\" ON \"VehicleMileageReadings\" (\"TenantId\", \"VehicleId\", \"CreatedAt\");");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"VehicleMileageReadings\";");
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"WorkOrderActivities\";");
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"WorkOrderDiagnoses\";");
        migrationBuilder.Sql("ALTER TABLE \"WorkOrderQualityCheckItems\" DROP COLUMN IF EXISTS \"ShareWithOwner\";");
        migrationBuilder.Sql("ALTER TABLE \"TeamInvites\" DROP COLUMN IF EXISTS \"JobTitle\";");
        migrationBuilder.Sql("ALTER TABLE \"Memberships\" DROP COLUMN IF EXISTS \"JobTitle\";");
    }
}
