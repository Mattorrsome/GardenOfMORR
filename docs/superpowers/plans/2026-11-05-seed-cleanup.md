# Seed Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clean seed text (user's talent/skill/quality edits finished, long monster special rules summarised, markdown and page pointers gone), guard against regressions, rebuild `rules.sqlite`.

**Architecture:** Hand edits to `data/seed/*.seed.json` (a throwaway script in the scratchpad is fine, never committed), then one new contract check in `tools/contracts/validate_contracts.py` that fails on `**` or page/chapter pointers in any seed string.

**Tech Stack:** JSON seeds, Python contract tools (uv), build-rulesdb, .NET/Vitest suites for regression.

**Spec:** `docs/superpowers/specs/2026-11-05-seed-cleanup-design.md` + appendix `docs/superpowers/specs/2026-11-05-seed-cleanup-special-rules.md`

## Global Constraints

- Never regenerate `data/seed/*.seed.json` from `Sources/`; never run ingest over seeds. Hand edits only.
- Work on branch `chore/seed-cleanup` **in the main checkout** (`git switch -c chore/seed-cleanup`): the user's uncommitted edits to `skill.seed.json`, `talent.seed.json`, `weapon_quality.seed.json` live only there. No worktree.
- Keep every user edit; change only what the spec lists. Numbers, tests, difficulty modifiers, ranges and conditions survive every edit.
- Keep table references (`Table N-N`, `Table N-N: Name`); remove page/chapter pointers.
- Preserve each file's formatting: 2-space indent, existing escape style (e.g. `\u2013` stays escaped where it is), trailing newline. Check with `git diff --stat` that only intended lines change.
- `testBonuses` rows are never edited.
- Stage files by explicit path, never `git add -A`/`.`. Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Python: `uv run --with pytest --with jsonschema --with referencing python -m pytest <path>`; contracts and build-rulesdb tests in separate invocations; `git checkout -- uv.lock` afterwards.
- Run dotnet and vitest one at a time (low memory). Never `dotnet test --artifacts-path`.

## Review Focus

1. Markdown stripped mid-rule loses a number or condition (`**96-98**` → `96-98`, not deleted) — Task 4 diff check asserts digit multiset per string unchanged.
2. Page pointer removed leaves a broken sentence (`…Giant Wolves (see page 96) that…` → `…Giant Wolves that…`) — Task 4 reviewer reads every pointer edit.
3. `*` that is not emphasis (multiplication, `×`, dice like `1d10*2`) stripped by a greedy regex — Task 4 checks only paired `*text*`/`**text**` are touched.
4. Shared summaries applied to the wrong slug, or a 200-char-or-less rule rewritten — Task 2 test counts exactly 60 changed rows and matches each to the appendix.
5. Existing .NET/web tests that assert old seed text (e.g. a special rule or spell description) — Task 5 full-suite run; update the assertion to the new text, never revert the seed.

---

### Task 1: Repo rule + finish the user's three seed files

**Files:**
- Modify: `CLAUDE.md` (repo root)
- Modify: `data/seed/talent.seed.json`, `data/seed/skill.seed.json`, `data/seed/weapon_quality.seed.json` (user's uncommitted edits stay)

- [x] **Step 1:** `git switch -c chore/seed-cleanup` in `C:\Projects\WFRP2e`; confirm `git status` still shows the three modified seeds.
- [x] **Step 2:** Add a section to repo `CLAUDE.md`:

```markdown
## Seed files (MANDATORY)

Never regenerate `data/seed/*.seed.json` from `Sources/` (no ingest re-run over seeds)
unless I explicitly ask for it. Seed fixes are hand edits to the seed files.
```

- [x] **Step 3:** Restore dropped fields in `talent.seed.json` (values `maxTimes: null`, `isTrait: false`, `hasUnextractedRules: false`, in the same key order as neighbouring rows): `arcane-lore-life` (`maxTimes`, `isTrait`), `divine-lore-shallya` (`maxTimes`), `divine-lore-ulric` and `divine-lore-verena` (all three).
- [x] **Step 4:** Apply the spec's Goal 2 text-fix table exactly (talents `arcane-lore-beasts`, `arcane-lore-the-heavens`, all `divine-lore-*`, `fearless`, `flee`, `flier`, `master-orator`, `rapid-reload`, `leaping`; skills `search`, `academic-knowledge`, `charm`).
- [x] **Step 5: Verify build passes schema**

Run: `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py`
Expected: no `failed schema validation` line; exit 0.

- [x] **Step 6: Commit**

```bash
git add CLAUDE.md data/seed/talent.seed.json data/seed/skill.seed.json data/seed/weapon_quality.seed.json
git commit -m "chore(seed): finish hand-edited talent/skill/quality text; never regenerate seeds"
```

### Task 2: Long monster special rules → approved summaries

**Files:**
- Modify: `data/seed/special_rule.seed.json`

- [x] **Step 1:** For each slug in the appendix, set `text` to its summary verbatim (shared entries — `instability-*` five slugs, `animosity-hobgoblins` + `animosity-goblins-and-night-goblins`, `armoured-torso-centigors` + `armoured-torso-bull-centaurs` — each get the same text; `[TB]` marker is not part of the text). Use the appendix as source of truth; it lists 60 slugs.
- [x] **Step 2: Verify** with a scratch script: exactly 60 rows changed vs `git show HEAD:data/seed/special_rule.seed.json`; every changed row had original length > 200; every unchanged row ≤ 200; `testBonuses` identical for all rows.
- [x] **Step 3:** Build passes (Task 1 Step 5 command).
- [x] **Step 4: Commit** `data/seed/special_rule.seed.json` — `chore(seed): summarise long monster special rules`.

### Task 3: Summon gifts carry their own Table 7-5 rolls

**Files:**
- Modify: `data/seed/blood_gift.seed.json`

- [x] **Step 1:** In `summon-wolves` delete the embedded `\n##### Table 7-5: Summoned Creatures` and every `|…|` row after it.
- [x] **Step 2:** In `summon-ghouls`, `summon-vermin`, `summon-wolves` replace the `Roll 1d10 on … Table 7-5…` sentence with the spec's Goal 6 sentence for that slug, verbatim. Rest of each text unchanged.
- [x] **Step 3: Verify:** no `|` or `#####` in `blood_gift.seed.json`; each of the three texts contains `Table 7-5: Summoned Creatures`; build passes.
- [x] **Step 4: Commit** `data/seed/blood_gift.seed.json` — `chore(seed): summon gifts list their own Table 7-5 rolls`.

### Task 4: Strip markdown and page pointers from every seed

**Files:**
- Modify: any `data/seed/*.seed.json` with hits (known: `spell`, `critical_effect`, `insanity`, `random_table`, `blood_gift`, `stat_block`, `special_rule`, `talent`, `weapon_quality`)

- [x] **Step 1:** In every string value of every seed: `**x**` → `x`, `*x*` → `x` (paired emphasis only; leave any lone `*`, `×` and arithmetic alone). Drop markdown list markers (`- ` at line start) and heading markers (`#`) where the sentence reads without; otherwise make them separate sentences. No links expected; if one appears, keep its text.
- [x] **Step 2:** Remove page/chapter pointers, rewording so the sentence reads: `(see page 96)` → removed; `See Goblins and Night Goblins on page 97 for more information and details on Squig Hoppers.` → removed; `(see *WFRP*, page 161)` → removed; any `Chapter N`/`p. N`/`pg. N` hit likewise. Keep every `Table N-N` reference. Search wide: `(?i)\bpage\s*\d|\bp\.\s*\d|\bpg\.?\s*\d|\bchapter\s+\d`.
- [x] **Step 3: Verify** with a scratch script against `HEAD` for every changed string: the multiset of digit runs is unchanged except where a removed page pointer accounts for the difference (print those for review). No string contains `**` or a pointer match.
- [x] **Step 4:** Build passes.
- [x] **Step 5: Commit** each touched seed by path — `chore(seed): strip markdown and page pointers from seed text`.

### Task 5: Regression guard, rebuild, full verification

**Files:**
- Modify: `tools/contracts/validate_contracts.py` (new `_check_seed_text`, called from `check()` beside `_check_weapon_special_rules`)
- Test: `tools/contracts/test_validate_contracts.py`

**Interfaces:**
- Produces: `_check_seed_text(root: Path) -> list[str]` — walks every string in every `data/seed/*.seed.json` row. Errors:
  - `"{family}: {slug} {field} contains markdown '**'"`
  - `"{family}: {slug} {field} contains a page reference"`
  `family` = file stem without `.seed`; `field` = dotted key path within the row (e.g. `entries.result`); `slug` = row `slug`, else row `code`, else row index. Unreadable/broken file → `[]` (schema/build reports it), same as the weapon check.

- [x] **Step 1: Write the failing tests** (reuse `fixture_root`/`errors_for` and a helper like `_root_with_weapon_seed`):

```python
def test_bold_markdown_in_seed_text_is_flagged(tmp_path):
    root = _root_with_seed(tmp_path, "spell", {"slug": "glow", "description": "for **one hour**"})
    assert "spell: glow description contains markdown '**'" in errors_for(root)

def test_nested_seed_text_is_checked(tmp_path):
    root = _root_with_seed(tmp_path, "random_table", {"code": "X:1-1", "entries": [{"result": "**A** b"}]})
    assert "random_table: X:1-1 entries.result contains markdown '**'" in errors_for(root)

def test_page_reference_in_seed_text_is_flagged(tmp_path):
    root = _root_with_seed(tmp_path, "stat_block", {"slug": "hobgoblin", "description": "Wolves (see page 96)."})
    assert "stat_block: hobgoblin description contains a page reference" in errors_for(root)

def test_table_reference_is_allowed(tmp_path):
    root = _root_with_seed(tmp_path, "special_rule", {"slug": "x", "text": "Roll on Table 2-1: Expanded Chaos Mutations."})
    assert errors_for(root) == []
```

- [x] **Step 2:** Run `uv run --with pytest --with jsonschema --with referencing python -m pytest tools/contracts/test_validate_contracts.py -k "seed_text or markdown or page_reference or table_reference"` — expected FAIL (no such check).
- [x] **Step 3:** Implement `_check_seed_text`; pointer regex as Task 4 Step 2.
- [x] **Step 4:** Rerun Step 2 — PASS. Then `python -m pytest tools/contracts` (same uv prefix) — all PASS, and `uv run --with jsonschema --with referencing python tools/contracts/validate_contracts.py` (or the repo's usual invocation) reports no errors on the real seeds.
- [x] **Step 5:** Rebuild `rules.sqlite` (Task 1 Step 5 command), then `python -m pytest tools/build-rulesdb` (separate invocation) — PASS. `git checkout -- uv.lock`.
- [x] **Step 6:** `dotnet test` (whole solution) then, separately, web `npx vitest run` and `npx tsc -b` in `src/WFRP.Web`. Any failure asserting old seed text: update the assertion to the new text (never revert the seed). Quote the pass summary lines.
- [x] **Step 7: Commit** `tools/contracts/validate_contracts.py`, `tools/contracts/test_validate_contracts.py`, plus any updated test files by path — `test(contracts): fail on markdown or page references in seed text`.
