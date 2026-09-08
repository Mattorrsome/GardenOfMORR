using WFRP.Rules.Dice;

namespace WFRP.Rules.Tests;

/// <summary>
/// A fixed-seed <see cref="IDieSource"/> for deterministic tests. Wrapping a seeded
/// <see cref="System.Random"/> like this is explicit injection, not the ambient use
/// spine AD-2 forbids inside <c>WFRP.Rules</c> itself.
/// </summary>
public sealed class FixedSeedDieSource(int seed) : IDieSource
{
    private readonly Random _random = new(seed);

    public int Roll(int sides) => _random.Next(1, sides + 1);
}
