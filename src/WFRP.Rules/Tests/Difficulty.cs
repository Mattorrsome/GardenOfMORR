namespace WFRP.Rules.Tests;

/// <summary>The printed test difficulty steps (`Character Rules Summary.md` "Test difficulty").</summary>
public enum Difficulty
{
    VeryEasy,
    Easy,
    Routine,
    Average,
    Challenging,
    Hard,
    VeryHard,
}

public static class Difficulties
{
    /// <summary>+30 Very Easy, +20 Easy, +10 Routine, 0 Average, -10 Challenging, -20 Hard, -30 Very Hard.</summary>
    public static int Modifier(Difficulty difficulty) => difficulty switch
    {
        Difficulty.VeryEasy => 30,
        Difficulty.Easy => 20,
        Difficulty.Routine => 10,
        Difficulty.Average => 0,
        Difficulty.Challenging => -10,
        Difficulty.Hard => -20,
        Difficulty.VeryHard => -30,
        _ => throw new ArgumentOutOfRangeException(nameof(difficulty)),
    };
}
