using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace WFRP.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddBlockedAccounts : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "BlockedAccounts",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Provider = table.Column<string>(type: "text", nullable: false),
                    ProviderSubjectId = table.Column<string>(type: "text", nullable: false),
                    CreatedUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_BlockedAccounts", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_BlockedAccounts_Provider_ProviderSubjectId",
                table: "BlockedAccounts",
                columns: new[] { "Provider", "ProviderSubjectId" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "BlockedAccounts");
        }
    }
}
