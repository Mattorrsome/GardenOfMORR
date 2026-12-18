using WFRP.Rules.Dice;

namespace WFRP.Rules.Generation;

public enum StartingKitItemKind { Weapon, Trapping, Text }

/// <summary>One line of the universal PC starting kit. <c>Slug</c> is set for Weapon/Trapping;
/// <c>Text</c> for Text lines that have no catalogue entry.</summary>
public sealed record StartingKitItem(StartingKitItemKind Kind, string? Slug, string? Text, int Quantity);

/// <summary>Universal PC starting kit and starting money, per the 2026-12-17 feedback addendum
/// (docs/superpowers/specs). Every player character receives this kit regardless of career.
/// Money is 2d10 gold crowns, summed.</summary>
public static class StartingKit
{
    public static IReadOnlyList<StartingKitItem> Items { get; } =
    [
        new(StartingKitItemKind.Weapon, "dagger", null, 1),
        new(StartingKitItemKind.Weapon, "hand-weapon", null, 1),
        new(StartingKitItemKind.Trapping, "cloak", null, 1),
        new(StartingKitItemKind.Trapping, "backpack", null, 1),
        new(StartingKitItemKind.Trapping, "blanket", null, 1),
        new(StartingKitItemKind.Trapping, "tankard-wooden", null, 1),
        new(StartingKitItemKind.Trapping, "cutlery-wooden", null, 1),
        new(StartingKitItemKind.Text, null, "Common clothing (shirt, breeches, worn boots)", 1),
    ];

    /// <summary>Starting money in gold crowns: 2d10.</summary>
    public static int RollStartingMoney(IDieSource dice) => dice.Roll(10) + dice.Roll(10);
}
