# Advancement minors 2 — design (short)

**Intent.** Clear the four minors deferred from the advancement-minors final review (2026-11-24), so none
can bite later. Each fix sits at its root cause and carries one test that fails first.

**Approaches.** Fix each at the line that causes it (chosen), versus guarding every caller or catching
exceptions at the endpoint. Both alternatives spread wider for the same effect.

## Goals

1. **Groups for a careerless character.** `CharacterAdvancementEndpoints.cs` reads the starting career
   with `owned!.Document["careerHistory"]?[0]`, which throws on an empty history.
   - Fix: read it only when the history has an entry, using the idiom at `CharacterEndpoints.cs:529`.
   - With no career, the starting-career exemption doesn't apply, so the request takes the normal
     book-filtered path and never returns a 500.
   - Test: a character with `careerHistory: []` asks for `career-options/{slug}/groups` and does not get a 500.
2. **Duplicate lore labels.** `AdvancementStateLoader.cs` builds the lore-skill labels with `ToDictionary`,
   which throws on a duplicate key.
   - Fix: use `TryAdd`, so the first label wins.
   - Test: two known lores that share one lore skill, and `/advancement` returns 200.
3. **Preview memory.** `usePreviewShown` saves `gom.preview` only at `lg` and up. Below `lg` the preview
   always starts closed, so the stored choice is never needed there.
   - Test: toggling below `lg` leaves the stored value unchanged.
4. **Save during a write.** The Creation Save button is disabled while an advancement write is in flight,
   using `useAdvancementWriting`. This applies on both the PC and NPC builders and includes renaming a locked row.
   - Test on each page: hold the write, Save is disabled; release it, Save is enabled.

## Non-goals

Re-entering an earlier career; two specs on one "any two" pick option; the XP strip's tooltip text while pending.

## Constraints

- Spine AD-3: no refusal or exception may surface as a 500.
- AD-10: the book-filter exemption stays narrow.
- Web: AXE-clean, WCAG AA, every button tooltipped.
- Never regenerate seeds.

## Left to the builder

Exact test names, the fixture shape for the shared lore skill, and which existing API test helpers to reuse.
