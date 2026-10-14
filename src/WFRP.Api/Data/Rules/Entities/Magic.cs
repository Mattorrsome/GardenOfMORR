namespace WFRP.Api.Data.Rules.Entities;

public class Lore : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string Type { get; set; } = "";
    public int? LoreSkillId { get; set; }
    public Skill? LoreSkill { get; set; }
    public string? LoreSkillSpecialisation { get; set; }
    public bool IsNpcOnly { get; set; }
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;
    public List<Spell> Spells { get; set; } = [];
}

public class Spell : IBookScoped
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public int LoreId { get; set; }
    public Lore Lore { get; set; } = null!;
    public string Name { get; set; } = "";
    public int CastingNumber { get; set; }
    public string CastingTime { get; set; } = "";

    /// <summary>Null means the book prints no such line — not "none", not zero.</summary>
    public string? Range { get; set; }
    public string? Target { get; set; }
    public string? Duration { get; set; }
    public string? Ingredient { get; set; }
    public int? IngredientBonus { get; set; }
    public string Description { get; set; } = "";
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;
}
