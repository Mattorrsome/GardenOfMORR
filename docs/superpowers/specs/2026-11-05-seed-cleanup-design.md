# Seed cleanup — design

Source: `2026-11-03_Feedback.md` ("Add Rule not to regenerate…", and "examine changes to
skill.seed.json, talent.seed.json, weapon_quality.seed.json…rebuild db."). Second of six
feedback pieces. Appendix: `2026-11-05-seed-cleanup-special-rules.md` (approved summaries).

## Intent

Seed text is what a GM reads at the table. It should read as clean rules: no literal `**`
on screen (the site renders text as-is), no "see Chapter 7" or "see page 96" pointers into a
book the GM may not have open, and no wall of flavour where the mechanics are what matter.
The user has started this by hand in `talent.seed.json`, `skill.seed.json` and
`weapon_quality.seed.json` (uncommitted); this piece finishes it, applies the same treatment
to long monster special rules, and rebuilds `rules.sqlite`.

## Goals

1. **Rule in the repo `CLAUDE.md`** (user's rule; *Claude's call*: the checked-in
   `C:\Projects\WFRP2e\CLAUDE.md`, so subagents and other machines see it): never regenerate `data/seed/*.seed.json` from `Sources/`
   unless the user explicitly asks. Seed fixes are hand edits.
2. **Finish the user's uncommitted edits**, keeping every change they made, plus:
   - `talent.seed.json` restore dropped fields (original values `maxTimes: null`,
     `isTrait: false`, `hasUnextractedRules: false`):
     `arcane-lore-life` (`maxTimes`, `isTrait`), `divine-lore-shallya` (`maxTimes`),
     `divine-lore-ulric` and `divine-lore-verena` (all three).
   - Text fixes (user approved):

     | Row | Now | Becomes |
     |---|---|---|
     | talent `arcane-lore-beasts` | `…The Lore of Beasts` | `…The Lore of Beasts.` |
     | talent `arcane-lore-the-heavens` | `…the Heavens .` | `…the Heavens.` |
     | talent `divine-lore-*` except `manann` | `Access to Lore of X` | `Access to the Lore of X.` |
     | talent `divine-lore-manann` | `Access to Lore of Manann.` | `Access to the Lore of Manann.` |
     | talent `fearless`, `flee` | leading space | trimmed |
     | talent `flier` | `You can fly` | `You can fly.` |
     | talent `master-orator` | `…Requires Public Speaking` | `…Requires Public Speaking.` |
     | talent `rapid-reload` | `…half action. if Reload time is a half action it becomes a free action this allows swift attacks.` | `…half action. A half-action reload becomes a free action, allowing Swift Attacks.` |
     | talent `leaping` | `increaseleap` | `increase leap` |
     | skill `search` | `…hidden items and traps).` | `…hidden items and traps.` |
     | skill `academic-knowledge` | `…specific field. ` | `…specific field.` |
     | skill `charm` | `…Targets may resist with a Will Power Test.` | `…Targets may resist with a Will Power Test if the request is against their nature.` |

3. **Long monster special rules summarised.** The 60 `special_rule.seed.json` rows over 200
   characters get their `text` replaced entirely by the approved summary in the appendix
   (user: replace "entirely", no full text kept). Rows sharing one summary (`instability-*`,
   `animosity-hobgoblins` / `animosity-goblins-and-night-goblins`, `armoured-torso-*`) each
   get that text. Rows of 200 characters or fewer are not rewritten.
4. **Markdown removed from every seed string**, all 19 files (*Claude's call*: the user named
   three files, but the reason — the site shows `**` literally — applies everywhere). ~300
   strings, mostly `spell.seed.json` (203); also `critical_effect`, `insanity`,
   `random_table`, `blood_gift`, `stat_block` descriptions, `special_rule`, `talent`,
   `weapon_quality`. Emphasis markers go, the words stay: `**one hour**` → `one hour`,
   `*Petty Magic (Hedge)*` → `Petty Magic (Hedge)`, `**A Surgical Triumph**: …` →
   `A Surgical Triumph: …`.
5. **Page and chapter pointers removed; table references kept** (user: keep
   `Table 2-1: Expanded Chaos Mutations`). Remove `see page N`, `(see page N)`,
   `see Chapter N…`, `see *WFRP*, page N`, rewording the sentence so it still reads. Keep
   every `Table N-N` / `Table N-N: Name` reference. *Claude's call:* search wide (`page N`,
   `p. N`, `pg. N`, `Chapter N`, `WFRP` book cites) and treat every hit as in scope. Known page pointers outside special
   rules: `stat_block` `hobgoblin` (`see page 96`), `clan-moulder-packmaster`
   (`see page 105`), `squig` (`See Goblins and Night Goblins on page 97…`).
6. **Table 7-5 moved into each summon gift** (user chose plain text). `blood_gift`
   `summon-wolves` embeds the whole markdown table (`##### Table 7-5: Summoned Creatures`),
   though `summon-ghouls`, `summon-vermin` and `summon-wolves` all use it. Delete the embedded
   table; in each gift, replace the `Roll 1d10 on … Table 7-5…` sentence with that gift's
   own columns (rest of each text unchanged):
   - `summon-ghouls`: `Roll 1d10 on Table 7-5: Summoned Creatures. 1–3: 3 Ghouls, arriving in 2 rounds; 4–6: 4 in 3 rounds; 7–9: 5 in 4 rounds; 10: 6 in 5 rounds.`
   - `summon-vermin`: `Roll 1d10 on Table 7-5: Summoned Creatures (Vampire Bats / Giant Rats / tiny vermin). 1–3: 3 / 5 / 14, arriving in 2 rounds; 4–6: 4 / 6 / 16 in 3 rounds; 7–9: 5 / 7 / 18 in 4 rounds; 10: 6 / 8 / 20 in 5 rounds.`
   - `summon-wolves`: `Roll 1d10 on Table 7-5: Summoned Creatures (Dire Wolves / Wolves). 1–3: 4 / 5, arriving in 2 rounds; 4–6: 5 / 6 in 3 rounds; 7–9: 6 / 7 in 4 rounds; 10: 7 / 8 in 5 rounds.`
   No `random_table` row is added.
7. **Regression guard** (*Claude's call*): `tools/contracts/validate_contracts.py` fails
   when any seed string contains `**`, naming file and slug — same shape as the existing
   weapon `specialRule` check.
8. **Rebuild `rules.sqlite`** and run contract, build-rulesdb, .NET and web tests green.

## Non-goals

- Summarising special rules of 200 characters or fewer, or anything besides special rules.
- New data. Bestiary splits (`night-goblins`, `night-goblin-fanatics`,
  `chaos-mutations-ungors-and-brays` rows change again in piece 3).
- Rendering markdown in the UI.

## Anti-goals

- Regenerating any seed from `Sources/`, or re-running ingest over seeds.
- Losing a mechanic while stripping markdown or a pointer: numbers, tests, difficulty
  modifiers, ranges and conditions all survive.
- Reverting or rewording the user's own edits beyond the table above.

## Constraints

- Hand edits (a one-off script is fine) that keep each file's formatting: 2-space indent,
  `ensure_ascii` as the file currently uses (talent uses `–` escapes — keep them as
  they are), trailing newline.
- `testBonuses` on `of-shifting-aspect` and `night-goblins` stay unchanged; the summaries
  keep the numbers they rely on.
- The user's three uncommitted files are now in scope and get committed with this work.

## Left to the builder

- Markdown list markers (`- `) inside strings: drop them where the sentence reads without,
  otherwise keep as separate sentences.
- Exact regex for the guard and test shape, as long as: guard fails on `**`, and a test
  asserts no seed string contains `**` or a page/chapter pointer after the cleanup.
