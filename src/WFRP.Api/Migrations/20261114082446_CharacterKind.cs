using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace WFRP.Api.Migrations
{
    /// <inheritdoc />
    public partial class CharacterKind : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Kind",
                table: "Characters",
                type: "text",
                nullable: true);

            // Hand-added backfill: rows saved before this column existed take kind from their document.
            migrationBuilder.Sql("UPDATE \"Characters\" SET \"Kind\" = \"Document\"->>'kind' WHERE \"Kind\" IS NULL;");

            migrationBuilder.CreateIndex(
                name: "IX_Characters_OwnerId_Kind",
                table: "Characters",
                columns: new[] { "OwnerId", "Kind" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Characters_OwnerId_Kind",
                table: "Characters");

            migrationBuilder.DropColumn(
                name: "Kind",
                table: "Characters");
        }
    }
}
