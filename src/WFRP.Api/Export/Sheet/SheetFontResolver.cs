using PdfSharp.Fonts;

namespace WFRP.Api.Export.Sheet;

/// <summary>Serves the bundled Caveat for every family PDFsharp asks for. Render is Linux with no
/// system fonts, so nothing may fall through to the OS; bold is simulated (Caveat ships one weight).</summary>
public sealed class SheetFontResolver : IFontResolver
{
    public const string Family = "Caveat";

    private static readonly byte[] Caveat = File.ReadAllBytes(Path.Combine(SheetPdf.AssetDirectory, "Caveat-Regular.ttf"));

    public FontResolverInfo ResolveTypeface(string familyName, bool bold, bool italic) => new(Family, bold, italic);

    public byte[] GetFont(string faceName) => Caveat;
}
