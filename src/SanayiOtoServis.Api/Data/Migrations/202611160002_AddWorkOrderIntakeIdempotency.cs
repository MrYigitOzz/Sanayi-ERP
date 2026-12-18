using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202611160002_AddWorkOrderIntakeIdempotency")]
public sealed class AddWorkOrderIntakeIdempotency : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("ALTER TABLE \"WorkOrders\" ADD COLUMN IF NOT EXISTS \"IntakeIdempotencyKey\" text NULL;");
        migrationBuilder.Sql("ALTER TABLE \"WorkOrders\" ADD COLUMN IF NOT EXISTS \"IntakePayloadHash\" text NULL;");
        migrationBuilder.Sql("CREATE UNIQUE INDEX IF NOT EXISTS \"IX_WorkOrders_TenantId_IntakeIdempotencyKey\" ON \"WorkOrders\" (\"TenantId\", \"IntakeIdempotencyKey\") WHERE \"IntakeIdempotencyKey\" IS NOT NULL;");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP INDEX IF EXISTS \"IX_WorkOrders_TenantId_IntakeIdempotencyKey\";");
        migrationBuilder.Sql("ALTER TABLE \"WorkOrders\" DROP COLUMN IF EXISTS \"IntakePayloadHash\";");
        migrationBuilder.Sql("ALTER TABLE \"WorkOrders\" DROP COLUMN IF EXISTS \"IntakeIdempotencyKey\";");
    }
}
