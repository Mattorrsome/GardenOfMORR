namespace WFRP.Api.Data.Rules.Entities;

public class RandomTable : IBookScoped
{
    public int Id { get; set; }

    /// <summary>Book-namespaced (`WFRPCore:9-1`). A bare number is never a key.</summary>
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";

    /// <summary>Null means the table is a lookup, not a roll table.</summary>
    public string? DieExpression { get; set; }
    public int SourceBookId { get; set; }
    public SourceBook SourceBook { get; set; } = null!;
    public int? SupersededBy { get; set; }
    public RandomTable? Successor { get; set; }
    public List<RandomTableEntry> Entries { get; set; } = [];
}

public class RandomTableEntry
{
    public int Id { get; set; }
    public int TableId { get; set; }
    public RandomTable Table { get; set; } = null!;
    public string? ColumnKey { get; set; }
    public int RollMin { get; set; }
    public int RollMax { get; set; }
    public string Result { get; set; } = "";

    /// <summary>A polymorphic slug pointer with no single FK target; resolved at build time.</summary>
    public string? ResultRef { get; set; }
}
