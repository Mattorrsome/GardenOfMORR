namespace WFRP.Api.Data.Rules.Entities;

public class Career : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string Type { get; set; } = "";
    public string Description { get; set; } = "";

    /// <summary>Stored verbatim and always displayed; never re-derived from the two extracted columns.</summary>
    public string? Note { get; set; }
    public string? RaceRestriction { get; set; }
    public bool RequiresInsanity { get; set; }
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;

    public List<CareerAdvance> Advances { get; set; } = [];
    public List<CareerSkillOption> SkillOptions { get; set; } = [];
    public List<CareerTalentOption> TalentOptions { get; set; } = [];
    public List<CareerTrappingOption> TrappingOptions { get; set; } = [];
    public List<CareerExit> Exits { get; set; } = [];

    /// <summary>The reverse of <see cref="Exits"/>: edges whose <c>ToCareer</c> is this one.</summary>
    public List<CareerExit> Entries { get; set; } = [];
}

public class CareerAdvance
{
    public int Id { get; set; }
    public int CareerId { get; set; }
    public Career Career { get; set; } = null!;
    public string Stat { get; set; } = "";
    public int Value { get; set; }
}

/// <summary>Rows sharing a <c>GroupIndex</c> are alternatives — pick one. Resolution is AD-16's, not the API's.</summary>
public class CareerSkillOption
{
    public int Id { get; set; }
    public int CareerId { get; set; }
    public Career Career { get; set; } = null!;
    public int GroupIndex { get; set; }
    public int SkillId { get; set; }
    public Skill Skill { get; set; } = null!;
    public string? Specialisation { get; set; }
}

public class CareerTalentOption
{
    public int Id { get; set; }
    public int CareerId { get; set; }
    public Career Career { get; set; } = null!;
    public int GroupIndex { get; set; }

    /// <summary>Null for a wildcard (`Lesser Magic (any two)`) or an explicit choose-N option.</summary>
    public int? TalentId { get; set; }
    public Talent? Talent { get; set; }
    public string? WildcardFamily { get; set; }
    public int? WildcardCount { get; set; }
    public int? ChooseN { get; set; }
    public List<CareerTalentOptionFrom> From { get; set; } = [];
}

public class CareerTalentOptionFrom
{
    public int Id { get; set; }
    public int CareerTalentOptionId { get; set; }
    public CareerTalentOption CareerTalentOption { get; set; } = null!;
    public int TalentId { get; set; }
    public Talent Talent { get; set; } = null!;
}

/// <summary>
/// One trapping a career offers: the printed text and count, the trapping/weapon/armour rows it
/// links (2026-11-17), and the printed text those links leave over (<see cref="Remainder"/>).
/// </summary>
public class CareerTrappingOption
{
    public int Id { get; set; }
    public int CareerId { get; set; }
    public Career Career { get; set; } = null!;
    public int GroupIndex { get; set; }
    public string Text { get; set; } = "";
    public int? Quantity { get; set; }
    public string? Remainder { get; set; }
    public List<CareerTrappingOptionItem> Items { get; set; } = [];
}

/// <summary>One row a career trapping option links: exactly the navigation its <see cref="Kind"/> names is set.</summary>
public class CareerTrappingOptionItem : ITrappingLink
{
    public int Id { get; set; }
    public int CareerTrappingOptionId { get; set; }
    public CareerTrappingOption Option { get; set; } = null!;
    public string Kind { get; set; } = "";
    public int? TrappingId { get; set; }
    public Trapping? Trapping { get; set; }
    public int? WeaponId { get; set; }
    public Weapon? Weapon { get; set; }
    public int? ArmourId { get; set; }
    public Armour? Armour { get; set; }
    public int Quantity { get; set; }
    public string? Craftsmanship { get; set; }
}

/// <summary>What both career families' linked items share, so one projection reads either.</summary>
public interface ITrappingLink
{
    string Kind { get; }
    Trapping? Trapping { get; }
    Weapon? Weapon { get; }
    Armour? Armour { get; }
    int Quantity { get; }
    string? Craftsmanship { get; }
}

/// <summary>The career graph: a self-referencing edge table, no separate structure needed.</summary>
public class CareerExit
{
    public int Id { get; set; }
    public int FromCareerId { get; set; }
    public Career FromCareer { get; set; } = null!;
    public int ToCareerId { get; set; }
    public Career ToCareer { get; set; } = null!;
}

public class CreatureCareer : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    /// <summary>Only a vampire may enter it (Thrall, Vampire Count, Vampire Lord).</summary>
    public bool VampireOnly { get; set; }
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;

    public List<CreatureCareerAdvance> Advances { get; set; } = [];
    public List<CreatureCareerSkillOption> SkillOptions { get; set; } = [];
    public List<CreatureCareerTalentOption> TalentOptions { get; set; } = [];
    public List<CreatureCareerTrappingOption> TrappingOptions { get; set; } = [];
    public List<CreatureCareerExit> Exits { get; set; } = [];
}

public class CreatureCareerAdvance
{
    public int Id { get; set; }
    public int CreatureCareerId { get; set; }
    public CreatureCareer CreatureCareer { get; set; } = null!;
    public string Stat { get; set; } = "";
    public int Value { get; set; }
}

public class CreatureCareerSkillOption
{
    public int Id { get; set; }
    public int CreatureCareerId { get; set; }
    public CreatureCareer CreatureCareer { get; set; } = null!;
    public int GroupIndex { get; set; }
    public int SkillId { get; set; }
    public Skill Skill { get; set; } = null!;
    public string? Specialisation { get; set; }
}

public class CreatureCareerTalentOption
{
    public int Id { get; set; }
    public int CreatureCareerId { get; set; }
    public CreatureCareer CreatureCareer { get; set; } = null!;
    public int GroupIndex { get; set; }
    public int? TalentId { get; set; }
    public Talent? Talent { get; set; }
    public string? WildcardFamily { get; set; }
    public int? WildcardCount { get; set; }
    public int? ChooseN { get; set; }
    public List<CreatureCareerTalentOptionFrom> From { get; set; } = [];
}

public class CreatureCareerTalentOptionFrom
{
    public int Id { get; set; }
    public int CreatureCareerTalentOptionId { get; set; }
    public CreatureCareerTalentOption CreatureCareerTalentOption { get; set; } = null!;
    public int TalentId { get; set; }
    public Talent Talent { get; set; } = null!;
}

public class CreatureCareerTrappingOption
{
    public int Id { get; set; }
    public int CreatureCareerId { get; set; }
    public CreatureCareer CreatureCareer { get; set; } = null!;
    public int GroupIndex { get; set; }
    public string Text { get; set; } = "";
    public int? Quantity { get; set; }
    public string? Remainder { get; set; }
    public List<CreatureCareerTrappingOptionItem> Items { get; set; } = [];
}

public class CreatureCareerTrappingOptionItem : ITrappingLink
{
    public int Id { get; set; }
    public int CreatureCareerTrappingOptionId { get; set; }
    public CreatureCareerTrappingOption Option { get; set; } = null!;
    public string Kind { get; set; } = "";
    public int? TrappingId { get; set; }
    public Trapping? Trapping { get; set; }
    public int? WeaponId { get; set; }
    public Weapon? Weapon { get; set; }
    public int? ArmourId { get; set; }
    public Armour? Armour { get; set; }
    public int Quantity { get; set; }
    public string? Craftsmanship { get; set; }
}

public class CreatureCareerExit
{
    public int Id { get; set; }
    public int FromCreatureCareerId { get; set; }
    public CreatureCareer FromCreatureCareer { get; set; } = null!;
    public int ToCreatureCareerId { get; set; }
    public CreatureCareer ToCreatureCareer { get; set; } = null!;
}
