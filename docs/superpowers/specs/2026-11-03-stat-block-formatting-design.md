# Stat-block formatting, weapon Special rules, export, and themed controls — design

Source: `2026-11-03_Feedback.md` (stat-block items + "export entry as text or image").
First of six feedback pieces; the others (seed cleanup, bestiary splits, bestiary page,
header/NPC page, spinners/errors) get their own designs.

## Intent

The stat block is the thing a GM reads at the table. Right now it makes them do work the
app could do: mentally add SB to `1d10+SB`, guess what `Special` means on a halberd, parse
`Common Knowledge the Empire`. This change makes every line read as finished, rollable
text, and lets a GM take an entry out of the app (Discord, VTT notes, print, anywhere).

The stat block is one shared component (AD-12), so every change here lands on bestiary
detail, NPC Maker preview, Character Builder preview, character print and encounter
combatants at once. That is intended.

## Goals

1. **Specialised skills** render as `Skill: Specialisation` with the first letter of the
   specialisation capitalised: `Common Knowledge: The Empire`, `Speak Language: Reikspiel`,
   `Academic Knowledge: Any Three`. Only the first character is upper-cased; the rest is
   left as stored (`Thieves' Tongue`, `Norse or Tribal` → `Norse or Tribal`).
2. **Weapon attack value** (`WS 41%` / `BS 35%`) styled dark blood (`--blood-dark`), bold;
   the parenthesised damage/range/reload/qualities text in `--ink-muted` (mockup option D,
   chosen by user). The `→` between name and attack is dropped (mockup layout):
   `Hand Weapon WS 41% (Dmg 1d10+3)`.
3. **Resolved damage.** `Dmg 1d10+SB` shows the number: SB 3 → `Dmg 1d10+3`; `SB-2` →
   `Dmg 1d10+1`. Flat missile damage (`3`) → `Dmg 1d10+3` as today. Applies to per-creature
   override formulas too (`Horns (SB-1)`).
4. **Weapon Special rules.** A weapon with the `Special` quality shows `Special:` followed by
   that weapon's own rule, never the generic "See the weapon description for additional
   rules." text.
5. **Missing Special rule = a failing check for the developer**, not a message to the
   viewer. A contract/seed test fails and names every weapon that has the `Special` quality
   but no rule text.
6. **Expand all / Collapse all** right-aligned at the top of the stat block.
7. **Export** from a bestiary entry: dialog with format (Text / Image) and "include
   descriptions for" Skills / Talents; Copy, Download, Cancel.
8. **Themed checkboxes and radios, site-wide** (mockup option B, chosen by user).

## Non-goals

- Export from NPC Maker / Character Builder (character export already exists; drafts can
  adopt the same dialog later). *Claude's call; user accepted the playback.*
- Any other seed cleanup (markdown stripping, chapter refs, special-rule summaries) — that
  is feedback piece 2.
- Adding weapon descriptions that are not Special rules (Buckler, Main Gauche, etc. have
  source text but are out of scope — "add only missing data").

## Anti-goals

- **Do not regenerate `*.seed.json` from `Sources/`.** Hand-edit `weapon.seed.json` for the
  six rules only. (User rule, to be added to `CLAUDE.md`.)
- No client-side damage arithmetic. AD-13: the API projects, `WFRP.Rules` calculates.
- No second stat-block implementation for export (AD-12).
- No custom-div checkbox/radio widgets — native inputs restyled, so keyboard, screen
  readers and focus keep working.

## Constraints

- AD-12 single renderer; AD-13 no calculation in API or client; WCAG AA, axe-clean.
- No hex literals outside `tokens.css`; the cross shape lives there as a token if it is a
  data URI (like the existing `--triangle-down`).
- Uncommitted user edits currently exist in `skill.seed.json`, `talent.seed.json`,
  `weapon_quality.seed.json`. Do not touch or commit those files in this work.

## Decided how

### 1. Skill specialisation display

Client formatting change in `entryDisplayName` (`src/WFRP.Web/src/features/stat-block/StatBlock.tsx:86`):
`${name}: ${capitaliseFirst(specialisation)}`. This is presentation, not a rule value, so it
is allowed client-side.

*Claude's call:* the server-built names must match, so one stat block never shows two
formats: `TestTotals.DisplayName` (`src/WFRP.Rules/Derived/TestTotals.cs:101`, used by
talent/special-rule test lines), `CharacterMarkdownWriter`, and the new export writer all
emit `Skill: Specialisation` too. Update their tests.

### 2–3. Weapon line + resolved damage

- Server: `WFRP.Rules.Derived.Damage.EvaluateDamageFormula(formula, sb)` already exists.
  Each weapon DTO that reaches a stat block (bestiary `StatBlockWeaponDto`, character
  stat-block weapons, NPC/character draft weapons if they render weapons) gains a resolved
  damage value computed by calling it with the block's SB and the effective formula
  (per-creature override wins over weapon default).
- *Claude's call:* the new field is `int? damage`; `null` only when SB is absent (`–`) —
  the client then shows the formula as stored. (Unarmed stores `SB-4`, so it resolves.)
- *Claude's call:* render the sign, never clamp: `damage > 0` → `Dmg 1d10+3`; `0` →
  `Dmg 1d10`; `< 0` → `Dmg 1d10-2`. Clamping is a damage-taken rule, not a display rule, and
  `Damage.DamageTaken` already floors at 0. Sign formatting is presentation, so client-side.
- Styling per goal 2 via Tailwind classes on tokens.

### 4–5. Weapon Special rules

- Data: add a nullable `specialRule` string to the weapon seed row, the weapon seed
  contract (`tools/contracts`), `Weapon` entity (`src/WFRP.Api/Data/Rules/Entities/Equipment.cs`),
  the build-rulesdb loader, and the weapon DTOs.
- Hand-add plain text (no markdown) for exactly these six, from `Sources/Equipment.md`
  "Weapon Descriptions":
  - Halberd (l.281) — treat as spear (Fast) or great weapon (Impact and Slow) per attack.
  - Shield (l.311) — ranged attacks against you suffer -10% BS if you are aware of the attack.
  - Sword-breaker (l.321) — on a successful attack, Opposed Strength Test to break a
    dagger/foil/main gauche/rapier/sword; broken blade counts as improvised.
  - Repeater Crossbow (l.307) — 10-bolt magazine; reload time applies while bolts remain;
    empty takes 4 full actions to refill.
  - Repeater Firearm, Repeater Pistol (l.309) — six barrels; reload applies while barrels
    remain; after six shots, 6 full actions to refill.
  Wording: keep the source sentence, strip `**`.
- Render: in the weapon's disclosure, the `Special` quality's generic description is
  replaced by `Special: <specialRule>`. Other qualities render as today.
- Check: a contract test (`tools/contracts/test_seed_schemas.py` or sibling) asserts every
  weapon whose `qualities` include `special` has a non-empty `specialRule`. Fails listing
  the offending slugs. That failure is "notify me". (`python` is not on PATH on the dev
  machine; run contract tests with `py`.)

### 6. Expand / Collapse all

Move the button into a right-aligned header row of the stat block (flex, `justify-end`),
sharing that row with the new Export button. Still `print:hidden`.

### 7. Export

- Button `Export` beside Expand all on **bestiary detail** only. Opens a native `<dialog>`
  (modal, focus-trapped by the platform, Esc closes, focus returns to the button).
- Dialog (mockup `export-dialog.html`):
  - Format radio: `Text (Markdown)` (default) / `Image (PNG)`.
  - Checkboxes "Include descriptions for": Skills, Talents — unticked by default.
  - Note: special rules and weapon Special text are always included.
  - Buttons: Cancel, Copy, Download.
- Server endpoints (mirror `CharacterExportEndpoints.cs`):
  - `GET /api/rules/stat-blocks/{slug}/export.md?skills=bool&talents=bool` — a C# writer
    over `StatBlockDetailDto`, same pattern as `CharacterMarkdownWriter`. Subject to the
    book filter like every rules response.
  - `GET /api/rules/stat-blocks/{slug}/export.png?skills=bool&talents=bool` — Playwright
    screenshot of a print route (`/bestiary/:slug/print?skills=&talents=`) using the same
    lazily launched Chromium as `PdfRenderer`. The print route renders `StatBlock` with the
    chosen disclosures forced open; parchment styling kept (not black-on-white print CSS).
  - **Access (user decided):** both endpoints anonymous, like all rules endpoints. The PNG
    endpoint gets its own rate-limit policy partitioned **per client IP** for anonymous
    callers (today's limiter keys every anonymous caller as `""`, `Program.cs:163`), and
    its **own Chromium concurrency slot(s)**, separate from `PdfRenderer`'s character-PDF
    slot, so image export never queues behind or blocks character PDFs.
  - **What is open (user decided)** — identical for Markdown and PNG:
    - Skills / Talents descriptions: per the dialog checkboxes.
    - Special rules: always full text.
    - Weapons: a weapon with the `Special` quality shows `Special: <specialRule>`; other
      qualities are listed by name only (no descriptions).
    - Spells and lores: always expanded when the entry has them.
    - This is a deliberate, scoped exception to AD-12's "force every disclosure open":
      still one renderer, open-state driven by these parameters.
- Copy: Text → `navigator.clipboard.writeText`; Image → `ClipboardItem` with `image/png`.
  Download → anchor with `download` filename `<slug>.md` / `<slug>.png`.

### 8. Themed checkboxes and radios (site-wide)

Global CSS on `input[type=checkbox]` and `input[type=radio]`: `appearance: none`, 2px
`--blood-dark` border on a `--parchment` fill, square / round. Checked shows a
**cross pattée** (four equal flared arms) in `--blood-dark`, centred, via `::before` with a
CSS mask of an SVG token (`--cross-pattee`, path
`M6 1h8l-2.5 7.5L19 6v8l-7.5-2.5L14 19H6l2.5-7.5L1 14V6l7.5 2.5z`, viewBox 20). Small
scale-in transition, disabled at `prefers-reduced-motion`. Visible `:focus-visible` outline,
disabled at reduced opacity. Reference: `.superpowers/brainstorm/*/content/controls.html`.

## Left to the builder

- Exact Tailwind classes, component split for the dialog, Markdown layout details.
- Whether draft DTOs need `damage` (only if drafts render weapons today).
- Test shape, as long as: specialisation format, damage resolution (incl. override +
  null SB), Special replacement, the missing-rule contract check, dialog a11y (axe, focus
  return), and control contrast are covered.
