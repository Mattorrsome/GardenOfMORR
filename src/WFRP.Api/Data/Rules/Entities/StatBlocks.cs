namespace WFRP.Api.Data.Rules.Entities;

public class StatBlock : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string Kind { get; set; } = "";
    public string? Description { get; set; }
    public string? Faction { get; set; }
    public int? RaceId { get; set; }
    public Race? Race { get; set; }

    /// <summary>
    /// Polymorphic: may name a <see cref="Career"/> or a <see cref="CreatureCareer"/> row and has
    /// no FK. Resolved to a tagged reference in the projection, never returned as a bare string.
    /// </summary>
    public string? CareerSlug { get; set; }
    public string? SlaughterMarginPrinted { get; set; }
    public double? SlaughterMarginComputed { get; set; }
    public string HitLocationTableCode { get; set; } = "";
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;

    public StatBlockCharacteristics? Characteristics { get; set; }
    public List<StatBlockSkill> Skills { get; set; } = [];
    public List<StatBlockTalent> Talents { get; set; } = [];
    public List<StatBlockWeapon> Weapons { get; set; } = [];
    public List<StatBlockArmour> Armour { get; set; } = [];
    public List<StatBlockTrapping> Trappings { get; set; } = [];
    public List<StatBlockSpecialRule> SpecialRules { get; set; } = [];
    public List<StatBlockLore> Lores { get; set; } = [];
    public List<StatBlockSpell> Spells { get; set; } = [];
}

/// <summary>
/// Every column is nullable and <c>NULL</c> is not <c>0</c> (AD-14): the books print `–` for a
/// characteristic the creature does not possess and `0` for one it possesses at zero.
/// </summary>
public class StatBlockCharacteristics
{
    public int Id { get; set; }
    public int StatBlockId { get; set; }
    public StatBlock StatBlock { get; set; } = null!;
    public int? WS { get; set; }
    public int? BS { get; set; }
    public int? S { get; set; }
    public int? T { get; set; }
    public int? Ag { get; set; }
    public int? Int { get; set; }
    public int? WP { get; set; }
    public int? Fel { get; set; }
    public int? A { get; set; }
    public int? W { get; set; }
    public int? SB { get; set; }
    public int? TB { get; set; }
    public int? M { get; set; }
    public int? Mag { get; set; }
    public int? IP { get; set; }
    public int? FP { get; set; }
}

public class StatBlockSkill
{
    public int Id { get; set; }
    public int StatBlockId { get; set; }
    public StatBlock StatBlock { get; set; } = null!;
    public int GroupIndex { get; set; }
    public int SkillId { get; set; }
    public Skill Skill { get; set; } = null!;
    public string? Specialisation { get; set; }
    public int Mastery { get; set; }
}

public class StatBlockTalent
{
    public int Id { get; set; }
    public int StatBlockId { get; set; }
    public StatBlock StatBlock { get; set; } = null!;
    public int GroupIndex { get; set; }
    public int TalentId { get; set; }
    public Talent Talent { get; set; } = null!;

    /// <summary>`Scales (3)`'s printed number.</summary>
    public int? Parameter { get; set; }
}

public class StatBlockWeapon
{
    public int Id { get; set; }
    public int StatBlockId { get; set; }
    public StatBlock StatBlock { get; set; } = null!;
    public int GroupIndex { get; set; }
    public int WeaponId { get; set; }
    public Weapon Weapon { get; set; } = null!;
    public int? Quantity { get; set; }
    public string? Note { get; set; }

    /// <summary>This creature's own printed damage (`Horns (SB-1 Damage)`), overriding the weapon's.</summary>
    public string? DamageFormula { get; set; }
}

public class StatBlockArmour
{
    public int Id { get; set; }
    public int StatBlockId { get; set; }
    public StatBlock StatBlock { get; set; } = null!;
    public string ArmourText { get; set; } = "";
    public int APHead { get; set; }
    public int APArms { get; set; }
    public int APBody { get; set; }
    public int APLegs { get; set; }
}

public class StatBlockTrapping
{
    public int Id { get; set; }
    public int StatBlockId { get; set; }
    public StatBlock StatBlock { get; set; } = null!;
    public string Text { get; set; } = "";
    public int? TrappingId { get; set; }
    public Trapping? Trapping { get; set; }
    public int? Quantity { get; set; }
}

public class StatBlockSpecialRule
{
    public int Id { get; set; }
    public int StatBlockId { get; set; }
    public StatBlock StatBlock { get; set; } = null!;
    public int SpecialRuleId { get; set; }
    public SpecialRule SpecialRule { get; set; } = null!;
}

/// <summary>A lore the block can cast any spell from, derived at ingest from a printed `Petty Magic (X)`/`Dark Lore (X)` talent.</summary>
public class StatBlockLore
{
    public int Id { get; set; }
    public int StatBlockId { get; set; }
    public StatBlock StatBlock { get; set; } = null!;
    public int LoreId { get; set; }
    public Lore Lore { get; set; } = null!;
}

/// <summary>A single spell granted by a printed `Lesser Magic (X, Y)` talent.</summary>
public class StatBlockSpell
{
    public int Id { get; set; }
    public int StatBlockId { get; set; }
    public StatBlock StatBlock { get; set; } = null!;
    public int SpellId { get; set; }
    public Spell Spell { get; set; } = null!;
}
