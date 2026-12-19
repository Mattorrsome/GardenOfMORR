using PdfSharp.Drawing;
using PdfSharp.Fonts;
using PdfSharp.Pdf;
using PdfSharp.Pdf.IO;

namespace WFRP.Api.Export.Sheet;

/// <summary>
/// `export.pdf`: the character written onto the real WFRP2e sheet (<c>MI_WFRPCharSheet133.pdf</c>) in
/// navy Caveat at <see cref="SheetFields"/>. Pages 1–2 always, 3 (Spell Grimoire) only with spells, never 4.
/// Text that is too wide shrinks in 0.5 pt steps to 5 pt, then truncates with "…"; entries with no row
/// left are dropped and logged once (no overflow page).
/// </summary>
public static class SheetPdf
{
    /// <summary>The sheet and font, copied beside the app (the repo's <c>Sources/</c> is not deployed).</summary>
    public static readonly string AssetDirectory = Path.Combine(AppContext.BaseDirectory, "Export", "Sheet");

    private static readonly byte[] SheetBytes = File.ReadAllBytes(Path.Combine(AssetDirectory, "MI_WFRPCharSheet133.pdf"));
    private static readonly XSolidBrush Ink = new(XColor.FromArgb(0x22, 0x35, 0x5e));
    private const double MinSize = 5;

    /// <summary>Text top to baseline, as a share of the font size (the mockup's CSS line box).</summary>
    private const double Baseline = 0.8;

    static SheetPdf()
    {
        // Once per process, before the first XFont: PDFsharp must never look for an OS font.
        GlobalFontSettings.FontResolver ??= new SheetFontResolver();
    }

    public static byte[] Render(CharacterSheet sheet, ILogger log) => Render(sheet, log, calibrate: false);

    /// <param name="calibrate">Also draws a 10-pt grid and every box's outline (tools: <c>SheetPdfTests.WriteCalibrationSheet</c>).</param>
    internal static byte[] Render(CharacterSheet sheet, ILogger log, bool calibrate)
    {
        // Modified in place, not imported page by page: importing drops the catalog's /OCProperties,
        // and the sheet's hidden layers (alternate headers, 1e logo, guides) would all print.
        using var output = PdfReader.Open(new MemoryStream(SheetBytes, writable: false), PdfDocumentOpenMode.Modify);
        var pages = sheet.Spells.Count > 0 ? 3 : 2;
        while (output.PageCount > pages)
        {
            output.Pages.RemoveAt(output.PageCount - 1);
        }

        var gfx = Enumerable.Range(0, pages).Select(i => XGraphics.FromPdfPage(output.Pages[i])).ToList();
        if (calibrate)
        {
            gfx.ForEach(Grid);
        }

        var dropped = new List<string>();
        var writer = new Writer(gfx, calibrate);
        Page1(writer, sheet, dropped);
        Page2(writer, sheet, dropped);
        if (pages == 3)
        {
            Page3(writer, sheet, dropped);
        }

        gfx.ForEach(g => g.Dispose());
        if (dropped.Count > 0)
        {
            log.LogWarning("Character sheet PDF: {Count} entries had no row left and were dropped: {Dropped}",
                dropped.Count, string.Join(", ", dropped));
        }

        using var stream = new MemoryStream();
        output.Save(stream);
        return stream.ToArray();
    }

    private static void Page1(Writer w, CharacterSheet sheet, List<string> dropped)
    {
        w.Text(SheetFields.Name, sheet.Name);
        w.Text(SheetFields.Race, sheet.Race);
        w.Text(SheetFields.CareerPath, sheet.CareerPath);
        w.Text(SheetFields.Experience, sheet.Experience);
        w.Text(SheetFields.Gender, sheet.Gender);

        foreach (var (key, column) in sheet.Profile)
        {
            if (!SheetFields.MainKeys.Contains(key) && !SheetFields.SecondaryKeys.Contains(key))
            {
                continue;
            }

            if (!SheetFields.PrePrintedStarting.Contains(key))
            {
                w.Text(SheetFields.ProfileStarting(key), column.Starting?.ToString());
            }

            w.Text(SheetFields.ProfileAdvance(key), column.Advance);
            w.Text(SheetFields.ProfileCurrent(key), column.Current?.ToString());
            foreach (var box in SheetFields.AdvanceBoxes.GetValueOrDefault(key, []).Take(column.BoxesTicked))
            {
                w.Tick(box);
            }
        }

        var row = 0;
        foreach (var talent in sheet.Talents)
        {
            if (row >= SheetFields.TalentRows)
            {
                dropped.Add(talent.Name);
                continue;
            }

            w.Text(SheetFields.TalentName(row), talent.Name);
            row += w.Wrapped(SheetFields.TalentDescription, row, SheetFields.TalentRows, talent.Description, int.MaxValue);
        }

        var blank = CharacterSheetProjection.AdvancedOnSheet.Length;
        foreach (var skill in sheet.Skills)
        {
            double top;
            if (skill.OnSheet && Array.IndexOf(CharacterSheetProjection.BasicOnSheet, skill.Name) is var b and >= 0)
            {
                top = SheetFields.BasicTop + SheetFields.Row * b;
            }
            else if (skill.OnSheet && Array.IndexOf(CharacterSheetProjection.AdvancedOnSheet, skill.Name) is var a and >= 0)
            {
                top = SheetFields.AdvancedTop + SheetFields.Row * a;
            }
            else if (blank < SheetFields.AdvancedRows)
            {
                // Not printed on the sheet: a blank row at the foot of the advanced block (the basic block has none).
                top = SheetFields.AdvancedTop + SheetFields.Row * blank++;
                w.Text(SheetFields.SkillName(top), skill.Name);
                w.Text(SheetFields.SkillCharacteristic(top), $"({skill.Characteristic})");
            }
            else
            {
                dropped.Add(skill.Name);
                continue;
            }

            w.Tick(SheetFields.SkillTaken(top));
            w.Text(SheetFields.SkillTotal(top), skill.Total?.ToString());
            if (skill.Plus10)
            {
                w.Tick(SheetFields.SkillPlus10(top));
            }

            if (skill.Plus20)
            {
                w.Tick(SheetFields.SkillPlus20(top));
            }

            w.Text(SheetFields.SkillRelated(top), skill.RelatedTalents);
        }
    }

    private static void Page2(Writer w, CharacterSheet sheet, List<string> dropped)
    {
        for (var i = 0; i < sheet.Trappings.Count; i++)
        {
            if (i >= SheetFields.TrappingSlots)
            {
                dropped.Add(sheet.Trappings[i].Item);
                continue;
            }

            w.Text(SheetFields.TrappingItem(i), sheet.Trappings[i].Item);
            w.Text(SheetFields.TrappingEnc(i), sheet.Trappings[i].Enc?.ToString());
        }

        w.Text(SheetFields.MaxEnc, sheet.MaxEnc?.ToString());
        w.Text(SheetFields.TotalEnc, sheet.TotalEnc.ToString());

        for (var i = 0; i < sheet.Weapons.Count; i++)
        {
            var weapon = sheet.Weapons[i];
            if (i >= SheetFields.WeaponTops.Length)
            {
                dropped.Add(weapon.Name);
                continue;
            }

            w.Text(SheetFields.WeaponName(i), weapon.Name);
            w.Text(SheetFields.WeaponGroup(i), weapon.Group);
            w.Text(SheetFields.WeaponDamage(i), weapon.Damage);
            w.Text(SheetFields.WeaponRange(i), weapon.Range);
            w.Text(SheetFields.WeaponReload(i), weapon.Reload);
            w.Text(SheetFields.WeaponQualities(i), weapon.Qualities);
        }

        for (var i = 0; i < sheet.Armour.Count; i++)
        {
            var armour = sheet.Armour[i];
            if (i >= SheetFields.ArmourRowTops.Length)
            {
                dropped.Add(armour.Type);
                continue;
            }

            w.Text(SheetFields.ArmourType(i), armour.Type);
            w.Text(SheetFields.ArmourLocations(i), armour.Locations);
            w.Text(SheetFields.ArmourEnc(i), armour.Enc?.ToString());
            w.Text(SheetFields.ArmourAp(i), armour.Ap?.ToString());
        }

        var ap = sheet.ArmourPoints;
        w.Text(SheetFields.Head, ap.Head.ToString());
        w.Text(SheetFields.RightArm, ap.RightArm.ToString());
        w.Text(SheetFields.LeftArm, ap.LeftArm.ToString());
        w.Text(SheetFields.Body, ap.Body.ToString());
        w.Text(SheetFields.RightLeg, ap.RightLeg.ToString());
        w.Text(SheetFields.LeftLeg, ap.LeftLeg.ToString());
        w.Text(SheetFields.DodgeBlow, sheet.DodgeBlow);

        if (sheet.Movement is { } m)
        {
            string[] rates = [$"{m.Move}", $"{m.Armoured}", $"{m.Disengage}", $"{m.Charge}", $"{m.Run}", $"{m.RunningLeap}", $"{m.StandingLeap}", "—"];
            for (var i = 0; i < rates.Length; i++)
            {
                w.Text(SheetFields.Movement[i], rates[i]);
            }
        }

        w.Text(SheetFields.Wounds, sheet.Wounds?.ToString());
        var c = sheet.Combat;
        w.Text(SheetFields.CombatWS, c.WS?.ToString());
        w.Text(SheetFields.CombatBS, c.BS?.ToString());
        w.Text(SheetFields.CombatAg, c.Ag?.ToString());
        w.Text(SheetFields.CombatSB, c.SB?.ToString());
        w.Text(SheetFields.CombatTB, c.TB?.ToString());
        w.Text(SheetFields.CombatFP, (sheet.Fate ?? c.FP)?.ToString());

        w.Text(SheetFields.Gold, sheet.Money.Gc.ToString());
        w.Text(SheetFields.Silver, sheet.Money.S.ToString());
        w.Text(SheetFields.Brass, sheet.Money.P.ToString());
    }

    private static void Page3(Writer w, CharacterSheet sheet, List<string> dropped)
    {
        var row = 0;
        foreach (var spell in sheet.Spells)
        {
            if (row >= SheetFields.SpellRows)
            {
                dropped.Add(spell.Name);
                continue;
            }

            w.Text(SheetFields.SpellName(row), spell.Name);
            w.Text(SheetFields.SpellCn(row), spell.Cn?.ToString());
            w.Text(SheetFields.SpellTime(row), spell.CastingTime);
            w.Text(SheetFields.SpellIngredients(row), spell.Ingredients);
            // ponytail: three rows per spell description, then "…"; full text lives in export.md.
            row += w.Wrapped(SheetFields.SpellDescription, row, SheetFields.SpellRows, spell.Description, 3);
        }
    }

    private static void Grid(XGraphics g)
    {
        var faint = new XPen(XColor.FromArgb(60, 255, 0, 0), 0.2);
        var strong = new XPen(XColor.FromArgb(140, 255, 0, 0), 0.4);
        var label = new XFont(SheetFontResolver.Family, 5);
        for (var v = 0; v <= 792; v += 10)
        {
            var pen = v % 50 == 0 ? strong : faint;
            if (v <= 612)
            {
                g.DrawLine(pen, v, 0, v, 792);
            }

            g.DrawLine(pen, 0, v, 612, v);
            if (v % 50 == 0)
            {
                g.DrawString($"{v}", label, XBrushes.Red, v + 1, 6);
                g.DrawString($"{v}", label, XBrushes.Red, 1, v - 1);
            }
        }
    }

    private sealed class Writer(List<XGraphics> pages, bool calibrate)
    {
        private static readonly XPen Outline = new(XColor.FromArgb(160, 0, 128, 255), 0.3);

        public void Text(SheetBox box, string? text)
        {
            if (string.IsNullOrWhiteSpace(text))
            {
                return;
            }

            var g = pages[box.Page];
            var (fitted, size) = Fit(g, Clean(text), box);
            var font = Font(size, box.Bold);
            var x = box.Align == Align.Center ? box.X + (box.Width - g.MeasureString(fitted, font).Width) / 2 : box.X;
            // A shrunk value stays centred on the line it was placed for.
            var top = box.Y + (box.FontSize - size) / 2;
            g.DrawString(fitted, font, Ink, x, top + Baseline * size, XStringFormats.BaseLineLeft);
            if (calibrate)
            {
                g.DrawRectangle(Outline, box.X, box.Y, box.Width, box.FontSize);
            }
        }

        /// <summary>A hand-drawn tick: Caveat has no ✓.</summary>
        public void Tick(SheetBox box)
        {
            var g = pages[box.Page];
            var s = box.Width;
            var pen = new XPen(Ink.Color, Math.Max(0.4, s / 9)) { LineCap = XLineCap.Round, LineJoin = XLineJoin.Round };
            g.DrawLines(pen, [new(box.X + 0.1 * s, box.Y + 0.55 * s), new(box.X + 0.4 * s, box.Y + 0.9 * s), new(box.X + 0.95 * s, box.Y + 0.05 * s)]);
            if (calibrate)
            {
                g.DrawRectangle(Outline, box.X, box.Y, s, s);
            }
        }

        /// <summary>Word-wraps <paramref name="text"/> at the box's size into rows <paramref name="row"/>,
        /// <paramref name="row"/>+1… (at most <paramref name="maxLines"/>, never past <paramref name="rows"/>),
        /// ending a cut-short text in "…". Returns the rows used (at least 1).</summary>
        public int Wrapped(Func<int, SheetBox> boxAt, int row, int rows, string? text, int maxLines)
        {
            var first = boxAt(row);
            var lines = Lines(pages[first.Page], Clean(text ?? ""), first);
            var fit = Math.Min(lines.Count, Math.Min(maxLines, rows - row));
            if (fit < lines.Count)
            {
                lines[fit - 1] += "…";
            }

            for (var i = 0; i < fit; i++)
            {
                Text(boxAt(row + i), lines[i]);
            }

            return Math.Max(1, fit);
        }

        private static List<string> Lines(XGraphics g, string text, SheetBox box)
        {
            var lines = new List<string>();
            var line = "";
            foreach (var word in text.Split(' ', StringSplitOptions.RemoveEmptyEntries))
            {
                var candidate = line.Length == 0 ? word : $"{line} {word}";
                if (line.Length > 0 && Width(g, candidate, box.FontSize * SheetFields.CaveatScale, box.Bold) > box.Width)
                {
                    lines.Add(line);
                    line = word;
                }
                else
                {
                    line = candidate;
                }
            }

            if (line.Length > 0)
            {
                lines.Add(line);
            }

            return lines;
        }

        /// <summary>Largest size from the box's down to 5 pt that fits; at 5 pt, cut and end in "…".</summary>
        private static (string Text, double Size) Fit(XGraphics g, string text, SheetBox box)
        {
            for (var size = Math.Round(box.FontSize * SheetFields.CaveatScale * 2) / 2; size >= MinSize; size -= 0.5)
            {
                if (Width(g, text, size, box.Bold) <= box.Width)
                {
                    return (text, size);
                }
            }

            var cut = text.TrimEnd('…');
            while (cut.Length > 0 && Width(g, cut + "…", MinSize, box.Bold) > box.Width)
            {
                cut = cut[..^1];
            }

            return (cut.TrimEnd() + "…", MinSize);
        }

        private static double Width(XGraphics g, string text, double size, bool bold) => g.MeasureString(text, Font(size, bold)).Width;

        private static XFont Font(double size, bool bold) =>
            new(SheetFontResolver.Family, size, bold ? XFontStyleEx.Bold : XFontStyleEx.Regular);

        /// <summary>Caveat has no →: write the arrow by hand.</summary>
        private static string Clean(string text) => text.Replace("→", "->");
    }
}
