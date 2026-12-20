using Microsoft.Extensions.Logging;
using UglyToad.PdfPig;
using UglyToad.PdfPig.Content;
using WFRP.Api.Characters;
using WFRP.Api.Export.Sheet;
using WFRP.Rules.Derived;
using Xunit;

namespace WFRP.Api.Tests.Export;

public class SheetPdfTests
{
    private sealed class ListLogger : ILogger
    {
        public List<(LogLevel Level, string Message)> Entries { get; } = [];

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
            Entries.Add((logLevel, formatter(state, exception)));
    }

    private static readonly IReadOnlyDictionary<string, SheetProfileColumn> Profile = new Dictionary<string, SheetProfileColumn>
    {
        ["WS"] = new(31, "+10", 41, 2), ["BS"] = new(28, "+10", 38, 2), ["W"] = new(11, "+2", 13, 2),
        ["SB"] = new(3, null, 3, 0), ["M"] = new(4, "—", 4, 0),
    };

    private static CharacterSheet Sample() => new(
        "Gunther Klopp", "Human", "Male", "Bounty Hunter → Watchman", "Total 1250 · Spent 1100 · Unspent 150",
        Profile,
        [new SheetTalent("Strike Mighty Blow", "+1 damage with melee attacks.")],
        [
            new SheetSkill("Command", "Fel", true, true, 40, false, false, ""),
            new SheetSkill("Dodge Blow", "Ag", false, true, 33, true, false, ""),
            new SheetSkill("Speak Language (Reikspiel)", "Int", false, false, 30, false, false, ""),
        ],
        [new SheetTrapping("Lantern", 20)],
        350, 40,
        [new SheetWeapon("Crossbow", "Crossbow", "4", "30/60", "1 Full", "Impact")],
        [new SheetArmour("Leather Jack", "Body, Arms", 50, 1)],
        new SheetArmourPoints(0, 1, 1, 1, 0, 0), "+10%", new MovementRates(4, 4, 8, 16, 24, 7, 3), 13,
        new SheetCombatScores(41, 38, 33, 3, 4, 2), new CharacterMoneyDto(12, 7, 4), []);

    private static PdfDocument Open(CharacterSheet sheet, ILogger? log = null) =>
        PdfDocument.Open(SheetPdf.Render(sheet, log ?? new ListLogger()));

    /// <summary>The letters of <paramref name="text"/> on <paramref name="page"/>, in drawing order.</summary>
    private static IReadOnlyList<Letter> Find(Page page, string text)
    {
        var letters = page.Letters.Where(l => !string.IsNullOrWhiteSpace(l.Value)).ToList();
        var target = text.Replace(" ", "");
        for (var i = 0; i + target.Length <= letters.Count; i++)
        {
            if (string.Concat(letters.Skip(i).Take(target.Length).Select(l => l.Value)) == target)
            {
                return letters.GetRange(i, target.Length);
            }
        }

        Assert.Fail($"'{text}' not found on page {page.Number}: {string.Concat(letters.Select(l => l.Value))}");
        return [];
    }

    [Fact]
    public void CombatFP_StampsCurrentFate_NotProfileFP()
    {
        using var pdf = Open(Sample() with { Combat = new SheetCombatScores(41, 38, 33, 3, 4, 77), Fate = 88 });
        var page = pdf.GetPage(2);
        Assert.NotEmpty(Find(page, "88"));
        Assert.DoesNotContain("77", string.Concat(page.Letters.Select(l => l.Value)));
    }

    [Fact]
    public void NonCaster_HasTwoPages()
    {
        using var pdf = Open(Sample());
        Assert.Equal(2, pdf.NumberOfPages);
    }

    /// <summary>The sheet's alternate headers, 1e logo and guides live on layers switched off in the
    /// catalog's /OCProperties; lose that and they all print on top of each other.</summary>
    [Fact]
    public void HiddenLayers_StayHidden()
    {
        using var pdf = Open(Sample());

        Assert.True(pdf.Structure.Catalog.CatalogDictionary.ContainsKey(UglyToad.PdfPig.Tokens.NameToken.Create("OCProperties")));
    }

    [Fact]
    public void Caster_HasThreePages_ThirdHasSpellName()
    {
        using var pdf = Open(Sample() with { Spells = [new SheetSpell("Aethyric Armour", 5, "Half action", "A piece of leather (+1)", "Gains 1 AP on all locations.")] });

        Assert.Equal(3, pdf.NumberOfPages);
        Find(pdf.GetPage(3), "Aethyric Armour");
    }

    [Fact]
    public void EmptyCharacter_TwoPages_NoThrow()
    {
        var empty = new CharacterSheet("", "", "", "", "", new Dictionary<string, SheetProfileColumn>(), [], [], [], null, 0, [], [],
            new SheetArmourPoints(0, 0, 0, 0, 0, 0), null, null, null, new SheetCombatScores(null, null, null, null, null, null),
            new CharacterMoneyDto(0, 0, 0), []);

        using var pdf = Open(empty);

        Assert.Equal(2, pdf.NumberOfPages);
    }

    [Fact]
    public void Name_And_NonAscii_Extractable()
    {
        using var pdf = Open(Sample() with { Name = "Jürgen Weiß" });
        var text = string.Concat(pdf.GetPage(1).Letters.Select(l => l.Value));

        Assert.Contains("JürgenWeiß", text.Replace(" ", ""));
        Assert.True(text.Contains('→') || text.Contains("->"), "career path arrow missing");
    }

    [Fact]
    public void LongSkillName_ShrinksToFitBox()
    {
        const string name = "Academic Knowledge (Genealogy/Heraldry)";
        using var pdf = Open(Sample() with { Skills = [new SheetSkill(name, "Int", false, false, 30, false, false, "")] });

        var letters = Find(pdf.GetPage(1), name);
        Assert.True(letters[0].GlyphRectangle.Left >= 334, $"starts at {letters[0].GlyphRectangle.Left}");
        Assert.True(letters[^1].GlyphRectangle.Right <= 414, $"ends at {letters[^1].GlyphRectangle.Right}");
        Assert.True(letters[0].PointSize < 9, $"size {letters[0].PointSize}");
    }

    [Fact]
    public void TalentDescription_WrapsWithinColumn_NotPast292pt()
    {
        const string description = "Gain a +10% bonus to Concealment and Silent Move Tests when in rural or wilderness surroundings of any kind.";
        using var pdf = Open(Sample() with { Talents = [new SheetTalent("Rover", description), new SheetTalent("Sharpshooter", "+10% BS.")] });
        var page = pdf.GetPage(1);

        var letters = Find(page, description);
        Assert.All(letters, l => Assert.InRange(l.GlyphRectangle.Left, 126, 292));
        Assert.All(letters, l => Assert.InRange(l.GlyphRectangle.Right, 126, 292));
        var baselines = letters.Select(l => Math.Round(l.StartBaseLine.Y)).Distinct().ToList();
        Assert.True(baselines.Count > 1, "description did not wrap");
        // The next talent starts on the row after the wrapped description, not on top of it.
        var next = Find(page, "Sharpshooter");
        Assert.True(next[0].StartBaseLine.Y < baselines.Min() - 5);
    }

    [Fact]
    public void Overflow_DropsExtras_LogsOneWarning()
    {
        var log = new ListLogger();
        var talents = Enumerable.Range(1, 25).Select(i => new SheetTalent($"Talent{i:00}", "")).ToList();

        using var pdf = Open(Sample() with { Talents = talents }, log);

        var text = string.Concat(pdf.GetPage(1).Letters.Select(l => l.Value));
        Assert.Contains("Talent18", text);
        Assert.DoesNotContain("Talent19", text);
        var warning = Assert.Single(log.Entries, e => e.Level == LogLevel.Warning);
        Assert.Contains("Talent19", warning.Message);
    }

    /// <summary>Calibration aid: every slot filled, a 10-pt grid and each box outlined. Unskip, run, open
    /// `.superpowers/calibrated.pdf` (and `.superpowers/sample.pdf`, the same sheet without the aids).</summary>
    [Fact(Skip = "Calibration aid: writes .superpowers/calibrated.pdf")]
    public void WriteCalibrationSheet()
    {
        var full = Sample() with
        {
            Profile = SheetFields.MainKeys.Concat(SheetFields.SecondaryKeys)
                .ToDictionary(k => k, k => new SheetProfileColumn(31, "+10", 41, 8)),
            Talents = [.. Enumerable.Range(1, 17).Select(i => new SheetTalent(i == 3 ? "Specialist Weapon Group (Crossbow)" : $"Talent {i}",
                i == 2 ? "+10% Concealment and Silent Move tests in rural or wilderness areas." : $"Short description {i}."))],
            Skills =
            [
                .. CharacterSheetProjection.BasicOnSheet.Select(n => new SheetSkill(n, "Ag", true, true, 40, true, true, "Rover")),
                .. CharacterSheetProjection.AdvancedOnSheet.Select(n => new SheetSkill(n, "Ag", false, true, 30, true, false, "")),
                .. Enumerable.Range(1, 5).Select(i => new SheetSkill($"Speak Language (Reikspiel {i})", "Int", false, false, 30, false, true, "Linguistics")),
            ],
            Trappings = [.. Enumerable.Range(1, 27).Select(i => new SheetTrapping($"Trapping {i}", i))],
            Weapons = [.. Enumerable.Range(1, 7).Select(i => new SheetWeapon($"Weapon {i}", "Crossbow", "SB+1", "30/60", "1 Full", "Impact, Precise"))],
            Armour = [.. Enumerable.Range(1, 5).Select(i => new SheetArmour($"Armour {i}", "Body, Arms", 50, 1))],
            Spells = [.. Enumerable.Range(1, 14).Select(i => new SheetSpell($"Spell {i}", 12, "Half action", "A pinch of salt (+1)",
                "Target must make a Will Power Test or be stunned for 1 round, as the caster's voice booms like thunder across the field."))],
        };
        var dir = Path.Combine(WFRP.Api.Tests.Infrastructure.RulesDbArtifact.RepoRoot, ".superpowers");
        File.WriteAllBytes(Path.Combine(dir, "calibrated.pdf"), SheetPdf.Render(full, new ListLogger(), calibrate: true));
        File.WriteAllBytes(Path.Combine(dir, "sample.pdf"), SheetPdf.Render(full, new ListLogger()));
    }

    [Fact]
    public void Wounds_TopLeftOfBox()
    {
        using var pdf = Open(Sample() with { Wounds = 17 });

        var letters = Find(pdf.GetPage(2), "17");
        // PdfPig is bottom-left origin: the mockup's (318, 554) top-left is y = 792 - 554 = 238.
        Assert.InRange(letters[0].GlyphRectangle.Left, 317, 321);
        Assert.InRange(letters[0].GlyphRectangle.Top, 792 - 560, 792 - 552);
    }
}
