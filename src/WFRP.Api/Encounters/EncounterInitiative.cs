using System.Text.Json.Nodes;
using WFRP.Rules.Combat;
using WFRP.Rules.Dice;

namespace WFRP.Api.Encounters;

/// <summary>
/// Initiative operations over an encounter document (already read and validated). The ordering rule is
/// <see cref="Initiative"/>'s; this only moves slots. <c>agility</c> maps combatant id to the Agility that
/// breaks ties (null or absent for a manual entry or an unresolved referent).
/// </summary>
public static class EncounterInitiative
{
    /// <summary>Gives <paramref name="combatantId"/> its initiative and moves it into place among the set
    /// initiatives (unset ones stay last). <c>activeIndex</c> follows the active combatant.</summary>
    public static void Place(
        JsonObject document, string combatantId, int initiative, IReadOnlyDictionary<string, int?> agility, IDieSource dice)
    {
        var combatants = document["combatants"]!.AsArray();
        var active = document["activeIndex"]!.GetValue<int>();
        var activeId = active < combatants.Count ? IdOf(combatants[active]!) : null;

        var slot = combatants.OfType<JsonObject>().First(c => IdOf(c) == combatantId);
        combatants.Remove(slot);
        slot["initiative"] = initiative;
        var ordered = combatants.OfType<JsonObject>().TakeWhile(c => c["initiative"] is not null)
            .Select(c => new InitiativeEntry(c["initiative"]!.GetValue<int>(), agility.GetValueOrDefault(IdOf(c)))).ToList();
        combatants.Insert(Initiative.InsertionIndex(ordered, new InitiativeEntry(initiative, agility.GetValueOrDefault(combatantId)), dice), slot);

        if (activeId is not null)
        {
            document["activeIndex"] = combatants.Select(c => IdOf(c!)).ToList().IndexOf(activeId);
        }
    }

    /// <summary>Rolls Agility + d10 for <paramref name="combatantId"/>, places it and logs the working.</summary>
    public static void Roll(
        JsonObject document, string combatantId, int ag, IReadOnlyDictionary<string, int?> agility, IDieSource dice)
    {
        var (d10, total) = Initiative.Roll(ag, dice);
        Place(document, combatantId, total, agility, dice);
        Log(document, $"{LabelOf(document, combatantId)} initiative: Ag {ag} + {d10} = {total}", "rolled");
    }

    /// <summary>A Fortune point spent on initiative: + the caller's <paramref name="d10"/>, re-placed, logged.
    /// The point itself is the character's.</summary>
    public static void Fortune(
        JsonObject document, string combatantId, int d10, IReadOnlyDictionary<string, int?> agility, IDieSource dice)
    {
        var old = SlotOf(document, combatantId)!["initiative"]!.GetValue<int>();
        Place(document, combatantId, old + d10, agility, dice);
        Log(document, $"{LabelOf(document, combatantId)} spends Fortune: +{d10} initiative ({old} → {old + d10})", "rolled");
    }

    public static void Start(JsonObject document)
    {
        document["phase"] = "combat";
        document["round"] = 1;
        document["activeIndex"] = 0;
        Log(document, "Round 1 begins", "rolled");
    }

    /// <summary>Resets the encounter for a rematch: back to Edit/setup, every combatant at full wounds with no
    /// conditions, critical value or initiative. Labels, notes, refs and the log stay.</summary>
    public static void End(JsonObject document)
    {
        var round = document["round"]!.GetValue<int>();
        document["mode"] = "edit";
        document["phase"] = "setup";
        document["round"] = 1; // the schema floors round at 1, a fresh encounter's value
        document["activeIndex"] = 0;
        foreach (var slot in document["combatants"]!.AsArray().OfType<JsonObject>())
        {
            slot["wounds"]!["current"] = slot["wounds"]!["max"]!.GetValue<int>();
            slot["conditions"] = new JsonArray();
            slot["criticalValue"] = 0;
            slot["initiative"] = null;
        }

        Log(document, $"Combat ended after round {round}. Combatants reset.", "rolled");
    }

    /// <summary>Ids of combatants still without an initiative, in order. Manual entries are exempt: they may stay blank.</summary>
    public static List<string> Unset(JsonObject document) =>
        [.. document["combatants"]!.AsArray().OfType<JsonObject>()
            .Where(c => c["initiative"] is null && c["ref"]?["type"]?.GetValue<string>() != "manual").Select(IdOf)];

    public static JsonObject? SlotOf(JsonObject document, string combatantId) =>
        document["combatants"]!.AsArray().OfType<JsonObject>().FirstOrDefault(c => IdOf(c) == combatantId);

    private static string IdOf(JsonNode slot) => slot["id"]!.GetValue<string>();

    private static string LabelOf(JsonObject document, string combatantId) => SlotOf(document, combatantId)!["label"]!.GetValue<string>();

    private static void Log(JsonObject document, string text, string source) => document["log"]!.AsArray().Add(new JsonObject
    {
        ["ts"] = DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'"),
        ["text"] = text,
        ["source"] = source,
    });
}
