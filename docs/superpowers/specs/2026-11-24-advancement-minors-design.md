# Advancement minors — design

Short design (a small change). Clears the minor findings left from the Plan 2 (advancement server) and
Plan 3 (advancement tab) final reviews, so the advancement feature ships with no known loose ends.
Parent spec: `docs/superpowers/specs/2026-11-17-advancement-design.md`.

## Goals

Server (`WFRP.Rules` / `WFRP.Api`):

1. **M-1** Finish checks each talent group against the talents held *so far in the finish*
   (`current`), not the starting talents — two groups offering the same talent no longer refuse the second.
2. **M-2** Finish checks each pick belongs to its group (`Groups.Matches`); a pick naming another group's
   option, or an Arcane Lore skill, is refused (AD-3 refusal, not bought).
3. **M-3** `careerEntry` into the character's current career is refused in `EnterCareer` (it cost 200 XP
   and reset the once-per-career mastery limit; only the web picker hid it).
4. **M-6** `SaveAndRespondAsync` checks the reload result's `IsSuccess` instead of reading `.Value`
   blind — a failure becomes the error envelope, never a 500.
5. **Arcane Lore undo** The `/advancement` projection adds an "Arcane Lore" skill group: the lore skills
   of the Arcane Lores the character knows, each with status, buy and `undoIndex`, like any other group.
   The web shows it through the existing skill chips — no new component.
6. **Starting trappings, disabled book** `GET career-options/{slug}/groups` ignores the book filter for
   the character's own starting career (as `/career/trappings` already does), so "Add {Career}
   trappings" no longer 404s. The exemption stays centralised in the saved-character resolver (AD-10).

Web (`WFRP.Web`):

7. **One pending flag** A single "an advancement write is in flight" flag covers buys, the XP and
   trappings PUTs (`useFieldPut`) and the career dialogs. While it is set:
   - every action button on the tab is `aria-disabled` (no second PUT from a stale version, no spurious
     409 banner);
   - a career dialog cannot be re-sent after Escape (its trigger respects the same flag);
   - **the Creation step controls are disabled** (decided: option A), so a purchase landing mid-edit can
     never lock the character under unsaved step edits.
8. **Wildcard text box** typing in a pick-one group's wildcard text updates its spec only when that
   option is already picked; it never switches the pick (AD-16).
9. **Spec prompt kept on refusal** the spec prompt closes on success only; a refusal leaves the typed
   text in place beside the error.
10. **Preview below lg** (decided: option A) the remembered "shown" preview applies at lg and up only;
    below lg the preview always starts closed.

## Non-goals

- **M-5** (text trapping quantity always 1): deliberate — the text carries its own count, as on the web.
  No change.
- Any new advancement feature or UI component.

## Constraints

Spine AD-3, AD-10, AD-13, AD-16; AXE-clean and WCAG AA; every button keeps its scheme class and tooltip;
disabled controls use `aria-disabled` (actions) or `disabled` (form steps) as today; seeds untouched.
Each fix lands test-first.

## Approaches

- **A. One plan, one branch, server tasks then web tasks** — picked. One review, one merge; about six tasks.
- B. Two plans (server, web) — two reviews and merges for small fixes; overhead not worth it.
- C. Fix directly, no plan — skips the per-task gate and final review across two codebases.

## Left to the builder

Where the shared pending flag lives (tab level, passed down, is the natural fit); test names; the exact
refusal codes and messages for M-2 and M-3 (follow the existing envelope codes' style).
