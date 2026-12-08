using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace WFRP.Api.Migrations
{
    /// <inheritdoc />
    public partial class PlayersRollInitiative : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "PlayersRollInitiative",
                table: "AppUsers",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "PlayersRollInitiative",
                table: "AppUsers");
        }
    }
}
