namespace WFRP.Api.Data.Rules.Entities;

/// <summary>
/// Every content row is attributable to a book (AD-7) — and carrying the FK on an interface is
/// what lets <see cref="RulesDbContext"/> add the book query filter to every such entity in one
/// loop instead of one line per table that a new table could be added without (AD-10).
/// </summary>
public interface IBookScoped
{
    int Id { get; }
    int SourceBookId { get; }
}

public class SourceBook
{
    public int Id { get; set; }
    public string Code { get; set; } = "";
    public string Title { get; set; } = "";
    public string? Description { get; set; }
}

public class Race : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;
}

public class Skill : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string Characteristic { get; set; } = "";
    public string Type { get; set; } = "";
    public string Description { get; set; } = "";
    public bool IsGrouped { get; set; }
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;
}

public class Talent : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public int? MaxTimes { get; set; }
    public bool IsTrait { get; set; }
    public bool HasUnextractedRules { get; set; }
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;
    public List<TestBonus> TestBonuses { get; set; } = [];
    public List<TalentProfileBonus> ProfileBonuses { get; set; } = [];
}

/// <summary>What a talent adds to the Starting Profile (2026-11-17): Very Strong S +5, Hardy W +1, ….</summary>
public class TalentProfileBonus
{
    public int Id { get; set; }
    public int TalentId { get; set; }
    public Talent Talent { get; set; } = null!;
    public string Characteristic { get; set; } = "";
    public int Bonus { get; set; }
}

public class SpecialRule : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string Text { get; set; } = "";
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;
    public List<TestBonus> TestBonuses { get; set; } = [];
}

/// <summary>
/// An authored test bonus a talent or special rule grants (docs/superpowers/specs/2026-11-03-skill-totals-design.md):
/// exactly one owner, aimed at exactly one skill or characteristic. <c>Condition</c> null means always on.
/// </summary>
public class TestBonus
{
    public int Id { get; set; }
    public int? TalentId { get; set; }
    public Talent? Talent { get; set; }
    public int? SpecialRuleId { get; set; }
    public SpecialRule? SpecialRule { get; set; }
    public int? SkillId { get; set; }
    public Skill? Skill { get; set; }

    /// <summary>JSON array of specialisation names, or null for every specialisation.</summary>
    public string? Specialisations { get; set; }
    public string? Characteristic { get; set; }
    public int Bonus { get; set; }
    public string? Condition { get; set; }
}

public class Insanity : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;
}

public class PermanentInjury : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;
}

public class CriticalEffect : IBookScoped
{
    public int Id { get; set; }
    public string Location { get; set; } = "";
    public int EffectNumber { get; set; }
    public string Text { get; set; } = "";
    public bool IsPermanent { get; set; }
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;
}
