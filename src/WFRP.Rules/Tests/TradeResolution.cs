using WFRP.Rules.Derived;

namespace WFRP.Rules.Tests;

/// <summary>
/// Resolves the characteristic a <c>Trade (X)</c> specialisation tests against.
/// Per `DW-16`, the <c>Trade</c> skill row's own <c>Characteristic</c> field is a
/// schema-required placeholder and is wrong for six of the seven specialisations —
/// the real mapping lives in <c>data/mappings/trade_characteristics.json</c> and is
/// injected here, never hardcoded a second time inside <c>WFRP.Rules</c>.
/// </summary>
public static class TradeResolution
{
    public static Result<Characteristic> ResolveTradeCharacteristic(
        string specialisation,
        IReadOnlyDictionary<string, string> tradeCharacteristics)
    {
        ArgumentNullException.ThrowIfNull(specialisation);
        ArgumentNullException.ThrowIfNull(tradeCharacteristics);

        if (!tradeCharacteristics.TryGetValue(specialisation, out var abbreviation))
        {
            return Result<Characteristic>.Refuse(
                "trade-specialisation-unknown",
                $"'{specialisation}' is not one of the printed Trade specialisations.",
                "specialisation");
        }

        if (!Enum.TryParse<Characteristic>(abbreviation, out var characteristic))
        {
            throw new FormatException(
                $"trade_characteristics.json maps '{specialisation}' to '{abbreviation}', which is not a recognised characteristic.");
        }

        return Result<Characteristic>.Success(characteristic);
    }
}
