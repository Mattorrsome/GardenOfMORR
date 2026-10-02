namespace WFRP.Rules.Dice;

/// <summary>A GM-supplied die that does not fit the die being rolled (a 0, or an 11 on a d10).
/// Bad input at the trust boundary, not data corruption: the caller maps it to a 400.</summary>
public sealed class PresetDieOutOfRangeException(int value, int sides)
    : Exception($"A supplied die of {value} cannot come from a d{sides}.")
{
    public int Value { get; } = value;
    public int Sides { get; } = sides;
}

/// <summary>
/// Dice the GM already rolled at the table, used in place of rolling: each <c>Roll(sides)</c> takes
/// the next supplied value for that die size, then the next <paramref name="any"/> value, and only
/// then falls back to <paramref name="fallback"/>. Keyed by sides so interleaved rolls (Ulric's Fury
/// alternates d10 damage and d100 confirms) need no ordering knowledge from the caller.
/// </summary>
public sealed class PresetDieSource(
    IDieSource fallback,
    IReadOnlyDictionary<int, IReadOnlyList<int>>? bySides = null,
    IReadOnlyList<int>? any = null) : IDieSource
{
    private readonly Dictionary<int, Queue<int>> _bySides =
        (bySides ?? new Dictionary<int, IReadOnlyList<int>>()).ToDictionary(p => p.Key, p => new Queue<int>(p.Value));

    private readonly Queue<int> _any = new(any ?? []);

    public int Roll(int sides)
    {
        if (_bySides.TryGetValue(sides, out var queue) && queue.Count > 0)
        {
            return Checked(queue.Dequeue(), sides);
        }

        return _any.Count > 0 ? Checked(_any.Dequeue(), sides) : fallback.Roll(sides);
    }

    private static int Checked(int value, int sides) =>
        value >= 1 && value <= sides ? value : throw new PresetDieOutOfRangeException(value, sides);
}
