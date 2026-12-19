using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SanayiOtoServis.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("202612140002_AddSupportTickets")]
public sealed class AddSupportTickets : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS "SupportTickets" (
                "Id" uuid PRIMARY KEY,
                "TenantId" uuid NOT NULL,
                "CreatedAt" timestamptz NOT NULL,
                "CreatedByUserId" uuid NULL,
                "Subject" text NOT NULL,
                "Message" text NOT NULL,
                "Status" text NOT NULL,
                "Priority" text NOT NULL,
                "Response" text NULL,
                "RespondedAt" timestamptz NULL,
                "RespondedByUserId" uuid NULL,
                "UpdatedAt" timestamptz NOT NULL
            );
            CREATE INDEX IF NOT EXISTS "IX_SupportTickets_TenantId_Status_CreatedAt" ON "SupportTickets" ("TenantId", "Status", "CreatedAt");
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS \"SupportTickets\";");
    }
}
