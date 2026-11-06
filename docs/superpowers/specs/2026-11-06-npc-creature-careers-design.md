# NPC Maker: creature careers for any NPC — design

Date: 2026-11-06. Source: `2026-11-03_Feedback.md` lines 12 and 16. The user skipped the question round, so every
choice not quoted from the feedback is marked **(call)** and was made by Claude.

## Intent

> "From Bestiary a stat block" and "From a creature stat block + creature career" Should have same behaviour.
> any npc should be able to take creature careers just not Player Characters

> do not include Thrall, Vampire Count and Vampire Lord unless npc is being built as a vampire. or is a vampire.

Old World Bestiary creature careers (Brute, Sneak, Chief, Apprentice Shaman, Shaman, Shaman Lord) and the Night's
Dark Masters vampire careers (Thrall, Vampire Count, Vampire Lord) are in the rules data but nothing can pick them.
The NPC Maker start page still shows the placeholder "Creature-career picking isn't wired up yet".

## Goals

1. The NPC Maker's **Starting career** picker offers creature careers in their own group ("Creature careers"),
   after "Starting careers" and "Other careers", on every NPC entry path. **(call)** "As PC from Scratch" is still
   an NPC, so it gets them too.
2. Thrall, Vampire Count and Vampire Lord appear only when the NPC is a vampire: built with "From Scratch as A
   Vampire" (`draft.vampire` set), or seeded from a bestiary entry that is a vampire.
3. Picking a creature career applies it: its advances, skill choice groups, talent choice groups and trapping
   choice groups, the same way an ordinary career's are presented and resolved today (AD-16: unresolved is a
   legitimate state).
4. A Player Character can never hold a creature career: the Character Builder never offers one, and the save
   boundary refuses one on a `kind: "pc"` document.
5. A bestiary entry seeded into the NPC Maker keeps everything it carries: its skills (with their bonuses),
   talents, weapons, armour, trappings, special rules, lores and spells. They show in the builder's preview and are
   written to the saved NPC. A creature career then layers on top (user: "fix", 2026-11-06).
6. The start page's "From a creature stat block + creature career" card is removed; "From a bestiary entry"
   (renamed from "From a bestiary stat block", done in the separate wording change) is the one path, with the
   creature career picked in the builder's career step like any other career.

## Non-goals

- Career exits and careers after the first (Brute → Chief). The NPC Maker picks one starting career today; that
  stays.
- Any change to the Character Builder beyond the save-boundary refusal (it already only reads `Career`).
- Race eligibility for creature careers (e.g. "Orcs and Goblins only"). The data has no such field and the user
  asked only for the vampire rule.

## Anti-goals

- A vampire career offered to a non-vampire, or any creature career reachable for a PC by any route (UI or API).
- A creature-career pick that leaves the builder stuck on a 400 (today `career_not_found` would wedge step 8 and the
  options query).
- Eligibility logic in the client. The client shows what the options endpoint returns (AD-13/AD-16).

## Constraints

- AD-1/AD-13: rules decisions (which careers are eligible, how advances apply) live in `WFRP.Rules` or the data;
  the API projects; the web app displays.
- AD-10: creature careers are `IBookScoped`; a disabled Old World Bestiary / Night's Dark Masters hides them like any
  other rules row.
- Seed edits are hand edits (`data/seed/creature_career.seed.json`), never an ingest re-run.
- WCAG AA, axe-clean; the picker is the existing `<select>` with a new `<optgroup>`.

## How it works (decided)

### Data: which careers are vampire-only

**(call)** Add `"vampireOnly": true` to the `thrall`, `vampire-count` and `vampire-lord` rows of
`creature_career.seed.json`, with the matching optional boolean in its schema and a `VampireOnly` column built into
`rules.sqlite` / `CreatureCareer`. Data over a hard-coded slug list: the next book's vampire career needs no code.

### What counts as "is a vampire"

- A draft with `vampire` set (the scratch-as-vampire path), or
- **(call)** a draft seeded from a stat block carrying the special rule `vampire-s-curse`. That rule is on exactly
  the five vampire stat blocks (Carstein, Lahmian, Necrarch, Strigoi, Blood Dragon); faction (`Undead`) and race
  (`null`) can't tell a vampire from a zombie. The server decides this from the draft's `statBlockSlug` (below);
  the client sends no vampire flag of its own.

### Carrying a bestiary entry's own content

- **(call)** The draft gains `statBlockSlug` (null on every other path). The server, not the client, loads that
  stat block's skills, talents, weapons, armour, trappings, special rules, lores and spells and returns them on the
  draft as a read-only `statBlockContent` block, using the existing stat-block projection so names, skill totals
  and test lines match the bestiary page (AD-12/AD-13).
- A creature career's skill or talent that the entry already has is not added twice. **(call)** A repeated skill
  becomes +10 mastery, the same as an ordinary career repeat.
- The builder preview (`toStatBlockData`) includes this content instead of the empty
  `weapons`/`armour`/`specialRules` it hard-codes today.
- **Saving (user chose, 2026-11-06):** `character.v2` is frozen and has no field for special rules or lores, and
  stat-block armour (and some trappings) are free text with no slug. A new `character.v3.schema.json` is v2 plus
  one required field, `statBlockSlug` (a stat block slug, or null). Skills, talents, weapons, spells and slugged
  trappings are saved in their existing v2 fields. Special rules, lores, armour text and text-only trappings are
  read from the referenced stat block whenever the saved NPC is shown (preview, `/statblock` projection, export,
  encounters). A v2 document migrates to v3 with `statBlockSlug: null`. Consequence the user accepted: a later
  seed correction to that stat block's rules shows on NPCs saved from it, as slug references already do.
- Reopening a saved NPC (`/npcs/:id`) restores `statBlockSlug`, and the server reloads the entry's content from it.

### API

- `GET /api/npcs/options` gains a `creatureCareers` list (`{ slug, name }`), filtered by `VampireOnly` against the
  draft's vampire state (`vampireType` already sent, plus the new `vampireCreature` query flag).
- `POST /api/npcs/generate` resolves `careerSlug` against `Career` first, then `CreatureCareer` (the same order as
  `CareerReferences`). For a creature career:
  - It refuses a vampire-only career for a non-vampire draft with a named 400, not `career_not_found`.
  - **Advances:** creature career advances are a flat +X on the profile (data-model.md §1.6: "flat +X, no %
    scheme"). They are added straight onto the characteristics when the career is applied, not bought through
    the advance scheme (user confirmed, 2026-11-06), and shown on the draft as the career's contribution.
  - **Choice groups:** skill and trapping options map onto the existing `ChoiceGroup` shape. Talent options that
    name a wildcard family ("any 2 Specialist Weapon Group talents", "any 1 Dark Lore") become a group whose
    candidates are every talent in that family, with `chooseN` = the count. The existing resolver drops options
    with no talent row; that must not happen for these.
- `CharacterReferenceValidator` (shared save boundary) refuses a `creature-career` ref in `careerHistory` when
  the document's kind is `pc`.

### Web

- `NpcMakerBuilder`'s "Starting career" select gets a third `<optgroup label="Creature careers">` from
  `options.creatureCareers`, shown only when non-empty.
- `NpcMakerStart` dropped the `creature` entry card and its placeholder paragraph (done, 9eaf69b);
  `npcDraftAdapter` sets `statBlockSlug`.
- Zod schemas gain `creatureCareers`, `statBlockSlug` and the entry content.

## Left to the builder

- Where the creature-career projection lives (alongside `BuildCareerSchemeAsync` / `ResolveCareerChoicesAsync`, or
  a sibling), and the exact refusal code name.
- How the flat advances show in the builder (a line under the career, or folded into the characteristics step).
- Test fixtures: the real seed rows are fine to use (Brute for a plain career, Chief for a wildcard talent group,
  Vampire Count for the vampire gate).

## Decided with the user

- A bestiary entry keeps its own content when seeded: fix it as part of this work (goal 5).
- Creature career advances are a flat bonus straight onto the profile: yes.
- Saving: a `character.v3` that adds only `statBlockSlug`, with rules/lores/armour read from the stat block: yes.
