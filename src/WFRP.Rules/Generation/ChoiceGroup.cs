using WFRP.Rules.Dice;

namespace WFRP.Rules.Generation;

/// <summary>One career choice group (`data-model.md:36-47`): rows sharing a <c>GroupIndex</c>
/// are alternatives, caller-projected from `CareerSkillOption`/`CareerTalentOption`/
/// `CareerTrappingOption`. A single-alternative group has no real choice.</summary>
public sealed record ChoiceGroup(int GroupIndex, IReadOnlyList<string> AlternativeSlugs);

/// <summary>Career choice-group resolution (AD-16): lives here, never the client. Resolves
/// from an explicit caller selection if supplied, else by die roll if a die source is
/// supplied for randomisation, else leaves the group unresolved -- a legitimate persisted
/// state, never silently filled.</summary>
public static class ChoiceGroupResolution
{
    public static IReadOnlyDictionary<int, string?> Resolve(
        IReadOnlyList<ChoiceGroup> groups,
        IReadOnlyDictionary<int, string>? explicitSelections,
        IDieSource? randomiseWith)
    {
        var result = new Dictionary<int, string?>();
        foreach (var group in groups)
        {
            if (group.AlternativeSlugs.Count == 0)
            {
                throw new InvalidOperationException(
                    $"Choice group {group.GroupIndex} has no alternatives -- data corruption, not a game outcome.");
            }

            if (group.AlternativeSlugs.Count == 1)
            {
                result[group.GroupIndex] = group.AlternativeSlugs[0];
                continue;
            }

            if (explicitSelections is not null
                && explicitSelections.TryGetValue(group.GroupIndex, out var selected)
                && group.AlternativeSlugs.Contains(selected))
            {
                result[group.GroupIndex] = selected;
                continue;
            }

            if (randomiseWith is not null)
            {
                var index = randomiseWith.Roll(group.AlternativeSlugs.Count) - 1;
                result[group.GroupIndex] = group.AlternativeSlugs[index];
                continue;
            }

            result[group.GroupIndex] = null;
        }

        return result;
    }
}
