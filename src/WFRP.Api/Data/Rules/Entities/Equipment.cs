namespace WFRP.Api.Data.Rules.Entities;

public class WeaponQuality : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;
}

public class Weapon : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string Class { get; set; } = "";
    public string? Cost { get; set; }

    /// <summary>Nullable: null means "not commercially available at all" (racial/unique items).</summary>
    public int? Encumbrance { get; set; }
    public string GroupName { get; set; } = "";

    /// <summary>Stored as written (`SB+1`, `3`) and evaluated by WFRP.Rules, never here.</summary>
    public string DamageFormula { get; set; } = "";
    public string? Range { get; set; }
    public string? Reload { get; set; }
    public string? Availability { get; set; }
    public bool TwoHanded { get; set; }

    /// <summary>A body-part weapon (`Claws`, `Horns`): never parries (WFRP.Rules decides).</summary>
    public bool Natural { get; set; }

    /// <summary>The `Unarmed` row: projected into WFRP.Rules as a null damage formula.</summary>
    public bool Unarmed { get; set; }

    /// <summary>Plain-text Special rule; set on every weapon carrying the `special` quality.</summary>
    public string? SpecialRule { get; set; }
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;
    public List<WeaponQualityLink> QualityLinks { get; set; } = [];
}

public class WeaponQualityLink
{
    public int Id { get; set; }
    public int WeaponId { get; set; }
    public Weapon Weapon { get; set; } = null!;
    public int QualityId { get; set; }
    public WeaponQuality Quality { get; set; } = null!;
}

public class Armour : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string Type { get; set; } = "";
    public string? Cost { get; set; }
    public int Encumbrance { get; set; }
    public string LocationsCovered { get; set; } = "";
    public int ArmourPoints { get; set; }
    public string Availability { get; set; } = "";
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;
}

public class Trapping : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string Category { get; set; } = "";
    public string? Cost { get; set; }
    public int Encumbrance { get; set; }
    public string Availability { get; set; } = "";
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;
}
