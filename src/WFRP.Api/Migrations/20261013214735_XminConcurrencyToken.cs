using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace WFRP.Api.Migrations
{
    /// <inheritdoc />
    public partial class XminConcurrencyToken : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Story 29b: model/snapshot bookkeeping only. xmin is a Postgres system column, so Npgsql
            // emits no SQL for these operations (`dotnet ef migrations script` shows only the history row).
            migrationBuilder.AddColumn<uint>(
                name: "xmin",
                table: "Encounters",
                type: "xid",
                rowVersion: true,
                nullable: false,
                defaultValue: 0u);

            migrationBuilder.AddColumn<uint>(
                name: "xmin",
                table: "Characters",
                type: "xid",
                rowVersion: true,
                nullable: false,
                defaultValue: 0u);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "xmin",
                table: "Encounters");

            migrationBuilder.DropColumn(
                name: "xmin",
                table: "Characters");
        }
    }
}
