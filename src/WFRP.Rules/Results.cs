namespace WFRP.Rules;

/// <summary>
/// A rule-level refusal (spine AD-3). Carries the verbatim rule text the UI shows,
/// a stable machine-readable code, and the field it concerns. Refusals are returned
/// values, never thrown exceptions.
/// </summary>
public sealed record RuleRefusal(string Code, string Message, string? Field);

/// <summary>
/// The outcome of a rule-level operation that may legally refuse: either a value,
/// or a <see cref="RuleRefusal"/>. Never throws for a game-legal refusal — exceptions
/// stay reserved for programmer error / data corruption.
/// </summary>
public readonly struct Result<T>
{
    private readonly T? _value;

    public bool IsSuccess { get; }
    public RuleRefusal? Refusal { get; }

    public T Value =>
        IsSuccess
            ? _value!
            : throw new InvalidOperationException(
                $"Result has no value; refused with {Refusal!.Code}: {Refusal.Message}");

    private Result(T value)
    {
        _value = value;
        IsSuccess = true;
        Refusal = null;
    }

    private Result(RuleRefusal refusal)
    {
        _value = default;
        IsSuccess = false;
        Refusal = refusal;
    }

    public static Result<T> Success(T value) => new(value);

    public static Result<T> Refuse(RuleRefusal refusal) => new(refusal);

    public static Result<T> Refuse(string code, string message, string? field = null) =>
        new(new RuleRefusal(code, message, field));
}
