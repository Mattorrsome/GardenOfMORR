namespace WFRP.Api.Export.Sheet;

public enum Align { Left, Center }

/// <summary>One place on the sheet, in PDF points, top-left origin. <see cref="X"/>/<see cref="Width"/> span
/// the column; <see cref="Y"/> is the text top at <see cref="FontSize"/> (a shrunk value stays centred on
/// it); <see cref="Height"/> is the row pitch wrapped text steps by. A tick box is X/Y/Width square.</summary>
public sealed record SheetBox(int Page, double X, double Y, double Width, double Height, double FontSize, Align Align = Align.Left, bool Bold = false);

/// <summary>
/// Where every value goes on <c>MI_WFRPCharSheet133.pdf</c> (pages are 0 = profile, 1 = equipment, 2 = spells).
/// Read off the sheet's own vector geometry (PyMuPDF <c>get_text('words')</c> / <c>get_drawings()</c>) and
/// calibrated with the user over seven rounds (<c>sheet-fill-v7.html</c>): mockup left/top = X/Y here,
/// centred values are given by their centre.
/// </summary>
public static class SheetFields
{
    public const double Row = 13.5;

    /// <summary>Caveat's x-height is smaller than the mockup's Segoe Print: every text size here is
    /// drawn this much larger, centred on the same line (shrink-to-fit still caps it to its box).</summary>
    public const double CaveatScale = 1.3;

    private static SheetBox L(int page, double left, double top, double width, double size, bool bold = false) =>
        new(page, left, top, width, Row, size, Align.Left, bold);

    private static SheetBox C(int page, double centre, double top, double width, double size, bool bold = false) =>
        new(page, centre - width / 2, top, width, Row, size, Align.Center, bold);

    private static SheetBox Tick(int page, double left, double top, double size = 8) => new(page, left, top, size, size, 0);

    // ---- page 1: personal details --------------------------------------------------------
    public static readonly SheetBox Name = L(0, 58, 47, 234, 9);
    public static readonly SheetBox Race = L(0, 54, 60.5, 238, 9);
    public static readonly SheetBox CareerPath = L(0, 82, 74, 210, 9);
    public static readonly SheetBox Experience = L(0, 77, 132.5, 215, 9);
    public static readonly SheetBox Gender = L(0, 62, 180, 86, 9);

    // ---- page 1: profile -----------------------------------------------------------------
    public static readonly string[] MainKeys = ["WS", "BS", "S", "T", "Ag", "Int", "WP", "Fel"];
    public static readonly string[] SecondaryKeys = ["A", "W", "SB", "TB", "M", "Mag", "IP", "FP"];

    /// <summary>The sheet prints these Starting values itself (A 1, Mag 0, IP 0).</summary>
    public static readonly HashSet<string> PrePrintedStarting = ["A", "Mag", "IP"];

    private static (double Centre, bool Main) Column(string key) =>
        Array.IndexOf(MainKeys, key) is var m and >= 0 ? (90 + 27 * m, true) : (90 + 27 * Array.IndexOf(SecondaryKeys, key), false);

    public static SheetBox ProfileStarting(string key)
    {
        var (centre, main) = Column(key);
        return C(0, centre, main ? 319.5 : 414, 26, 9);
    }

    public static SheetBox ProfileAdvance(string key)
    {
        var (centre, main) = Column(key);
        return C(0, centre, main ? 333 : 427.5, 26, 9);
    }

    public static SheetBox ProfileCurrent(string key)
    {
        var (centre, main) = Column(key);
        return C(0, centre, main ? 346 : 440.5, 26, 10, bold: true);
    }

    public const double AdvanceBoxSize = 3.4;

    /// <summary>The small advance boxes under each column, in tick order (row by row, left to right).</summary>
    public static readonly IReadOnlyDictionary<string, SheetBox[]> AdvanceBoxes = new Dictionary<string, SheetBox[]>
    {
        ["WS"] = Boxes(0, 359.5, 3, 2), ["BS"] = Boxes(1, 359.5, 3, 2), ["S"] = Boxes(2, 359.5, 3, 0), ["T"] = Boxes(3, 359.5, 3, 0),
        ["Ag"] = Boxes(4, 359.5, 3, 2), ["Int"] = Boxes(5, 359.5, 3, 1), ["WP"] = Boxes(6, 359.5, 3, 2), ["Fel"] = Boxes(7, 359.5, 3, 1),
        ["A"] = Boxes(0, 454.1, 0, 2), ["W"] = Boxes(1, 454.1, 3, 0, rows: 1), ["M"] = Boxes(4, 454.1, 0, 1), ["Mag"] = Boxes(5, 454.1, 3, 0, rows: 1),
    };

    /// <summary><paramref name="full"/> boxes per full row (two rows, or one), then a short row of
    /// <paramref name="last"/> (2 offset between, 1 centred).</summary>
    private static SheetBox[] Boxes(int column, double top, int full, int last, int rows = 2)
    {
        var left = 76.5 + 27 * column;
        double[] fullX = [4.7, 11.4, 18.2];
        double[] lastX = last == 1 ? [11.4] : [8.1, 14.8];
        var fullRows = full == 0 ? 0 : rows;
        var boxes = Enumerable.Range(0, fullRows).SelectMany(r => fullX.Take(full).Select(x => (X: x, Y: top + 6.8 * r)))
            .Concat(lastX.Take(last).Select(x => (X: x, Y: top + 6.8 * fullRows)));
        return [.. boxes.Select(b => Tick(0, left + b.X, b.Y, AdvanceBoxSize))];
    }

    // ---- page 1: talents (rows 517 + 13.5n; name 27–126, description 126–292) ---------------
    public const int TalentRows = 18;

    public static SheetBox TalentName(int row) => L(0, 30, 519.5 + Row * row, 94, 9);

    public static SheetBox TalentDescription(int row) => L(0, 129, 520 + Row * row, 160, 7.5);

    // ---- page 1: skills (basic rows 126 + 13.5n, advanced 423 + 13.5n; 20 printed + 5 blank) ---
    public const double BasicTop = 126;
    public const double AdvancedTop = 423;
    public const int AdvancedRows = 25;

    public static SheetBox SkillTaken(double rowTop) => Tick(0, 322.5, rowTop + 2.5);

    public static SheetBox SkillName(double rowTop) => L(0, 335, rowTop + 2.5, 78, 9);

    public static SheetBox SkillTotal(double rowTop) => C(0, 426.4, rowTop + 2, 22, 10, bold: true);

    public static SheetBox SkillPlus10(double rowTop) => Tick(0, 468.5, rowTop + 2.5);

    public static SheetBox SkillPlus20(double rowTop) => Tick(0, 491, rowTop + 2.5);

    public static SheetBox SkillRelated(double rowTop) => L(0, 507, rowTop + 3, 43, 7.5);

    public static SheetBox SkillCharacteristic(double rowTop) => C(0, 568, rowTop + 2, 32, 9);

    // ---- page 2: trappings (three item/location/enc groups × 9 rows) -----------------------
    public static readonly double[] TrappingRowTops = [59, 72.2, 85.5, 99, 112.5, 126.2, 139.8, 153.2, 166.5];
    private static readonly double[] TrappingItemLeft = [31, 218, 402.8];
    private static readonly double[] TrappingEncCentre = [198.5, 383.25, 569.5];

    public static int TrappingSlots => TrappingRowTops.Length * TrappingItemLeft.Length;

    /// <summary>Slot n fills the first group's rows top to bottom, then the next group.</summary>
    public static SheetBox TrappingItem(int n) => L(1, TrappingItemLeft[n / 9], TrappingRowTops[n % 9] + 3, 104, 9);

    public static SheetBox TrappingEnc(int n) => C(1, TrappingEncCentre[n / 9], TrappingRowTops[n % 9] + 3, 28, 9);

    public static readonly SheetBox MaxEnc = C(1, 198, 182.5, 28, 9);
    public static readonly SheetBox TotalEnc = C(1, 569, 182.5, 28, 9);

    // ---- page 2: weapons (7 entries 40.5 apart; group 171, damage 224, range 254, reload 281) ----
    public static readonly double[] WeaponTops = [247.5, 288, 328.5, 369, 409.5, 450, 490.5];

    public static SheetBox WeaponName(int i) => L(1, 31, WeaponTops[i] + 1.5, 102, 9);

    public static SheetBox WeaponGroup(int i) => C(1, 171, WeaponTops[i] + 1.5, 70, 9);

    public static SheetBox WeaponDamage(int i) => C(1, 224, WeaponTops[i] + 1.5, 32, 9);

    public static SheetBox WeaponRange(int i) => C(1, 254, WeaponTops[i] + 2.5, 26, 7.5);

    public static SheetBox WeaponReload(int i) => C(1, 281, WeaponTops[i] + 2.5, 25, 7.5);

    public static SheetBox WeaponQualities(int i) => L(1, 78, WeaponTops[i] + 16, 214, 9);

    // ---- page 2: armour table and the figure's boxes (table rect 247.8–328.2, row lines 261/274.2/288.2/301.5/315) ----
    public static readonly double[] ArmourRowTops = [247.8, 261, 274.2, 288.2, 301.5, 315];

    public static SheetBox ArmourType(int i) => L(1, 324, ArmourRowTops[i] + 2, 102, 9);

    public static SheetBox ArmourLocations(int i) => C(1, 479.5, ArmourRowTops[i] + 2, 100, 9);

    public static SheetBox ArmourEnc(int i) => C(1, 544.7, ArmourRowTops[i] + 2, 26, 9);

    public static SheetBox ArmourAp(int i) => C(1, 571.5, ArmourRowTops[i] + 2, 26, 9);

    public static readonly SheetBox Head = C(1, 351, 357.5, 26, 10, bold: true);
    public static readonly SheetBox RightArm = C(1, 351, 402.5, 26, 10, bold: true);
    public static readonly SheetBox Body = C(1, 351, 447.5, 26, 10, bold: true);
    public static readonly SheetBox RightLeg = C(1, 351, 492.5, 26, 10, bold: true);
    public static readonly SheetBox LeftArm = C(1, 553, 384.5, 26, 10, bold: true);
    public static readonly SheetBox LeftLeg = C(1, 553, 438.5, 26, 10, bold: true);
    public static readonly SheetBox DodgeBlow = C(1, 553, 492.5, 26, 10, bold: true);

    /// <summary>m, armoured m, move/disengage, charge, run, running leap, standing leap, flying.</summary>
    public static readonly SheetBox[] Movement =
        [.. new[] { 40.5, 74.5, 108.6, 142.7, 176.7, 210.8, 245, 279 }.Select(c => C(1, c, 573.5, 26, 9))];

    public static readonly SheetBox Wounds = L(1, 318, 554, 40, 10, bold: true);

    public static readonly SheetBox CombatWS = C(1, 508.5, 550, 26, 10, bold: true);
    public static readonly SheetBox CombatBS = C(1, 535.5, 550, 26, 10, bold: true);
    public static readonly SheetBox CombatAg = C(1, 562.5, 550, 26, 10, bold: true);
    public static readonly SheetBox CombatSB = C(1, 508.5, 577, 26, 10, bold: true);
    public static readonly SheetBox CombatTB = C(1, 535.5, 577, 26, 10, bold: true);
    public static readonly SheetBox CombatFP = C(1, 562.5, 577, 26, 10, bold: true);

    public static readonly SheetBox Gold = L(1, 114, 686, 45, 9);
    public static readonly SheetBox Silver = L(1, 117, 713, 45, 9);
    public static readonly SheetBox Brass = L(1, 107, 740, 45, 9);

    // ---- page 3: spell grimoire (38 rows 58.5 + 13.5n; name 27–144, CN 144–198, time 198–254,
    // ingredients 254–360, description 360–562) ---------------------------------------------
    public const int SpellRows = 38;

    private static double SpellTop(int row) => 58.5 + Row * row;

    public static SheetBox SpellName(int row) => L(2, 30, SpellTop(row) + 2.5, 112, 9);

    public static SheetBox SpellCn(int row) => C(2, 171.2, SpellTop(row) + 2.5, 50, 9);

    public static SheetBox SpellTime(int row) => L(2, 201, SpellTop(row) + 2.5, 51, 9);

    public static SheetBox SpellIngredients(int row) => L(2, 257, SpellTop(row) + 3, 101, 7.5);

    public static SheetBox SpellDescription(int row) => L(2, 363, SpellTop(row) + 3, 197, 7.5);
}
