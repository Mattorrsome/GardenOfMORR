using WFRP.Rules.Dice;

namespace WFRP.Api.Generation;

/// <summary>
/// Ambient <see cref="Random"/> wrapped as the injected die source <c>WFRP.Rules</c> requires
/// (AD-2 binds <c>WFRP.Rules</c> itself, not its shell). Fresh per request: `/api/npcs/generate`
/// is stateless (the story's own rule) so there is no seed to persist between calls, and every
/// roll this request needs shares one source the same way a real dice tray would.
/// </summary>
public sealed class RandomDieSource : IDieSource
{
    public int Roll(int sides) => Random.Shared.Next(1, sides + 1);
}
