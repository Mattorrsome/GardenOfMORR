# Verification

How each layer is proven to work, end to end.

## 1. Ingest

`python -m tools.ingest --check` re-parses every source file and asserts:

**Per-book counts, from `/data/manifest/` — live and retired, both checked.** For WFRPCore/OWB/NDM as the corpus stands:

- **113 careers** (60 basic + 53 advanced)
- **73** bestiary stat blocks, **11** common NPCs, **12** animals, **8** mounts, **9** creature careers
- **196** spells, **20** insanities
- **40** critical effects (4 locations × 10) plus **10** wing effects
- **17** career notes, **3** NPC-only lores

These live in the manifest, not in code: a new sourcebook adds a row rather than editing an assertion. **Structural assertions below stay absolute.**
- exactly **one** definition of `WFRPCore:9-1` across the corpus, and the five Chapter IX tables `WFRPCore:9-1`…`9-5` plus the unnumbered Host of Fiends daemon-aspect table all present
- **zero** unresolved special-rule references
- **zero** unresolved `Table N-M` prose references
- a resolvable source book for **every** file
- **no two tables sharing a namespaced code**
- **every random table contiguous and non-overlapping over `1..N`**
- the **duplicate-collapse count** is reported and asserted against its expected value
- **every seed file validates against its JSON Schema** before it is written, and again before it is loaded
- **no equal-precedence slug collision**, and **no slug reassignment** — every registry entry still points at the entity it was issued for
- the corpus contains **every book the slug registry holds assignments for**; a partial corpus fails rather than producing an artifact

Golden files must match. The seed diff is reviewed in the PR.

`HasUnextractedRules` is additionally asserted to be the **empty set**: Chapter IX is now in the corpus, so nothing should still be deferring to it. A non-empty result means either a new book deferred to something unextracted (fine, and the query is how you find out) or the Chapter IX merge lost content (not fine).

**These assertions carry no allowlist and no documented skips.** They caught a reintroduced `Table 9-1` off-by-one and a missing provenance header the first time genuinely new source arrived; weakening them for convenience forfeits exactly that.

## 2. Rules engine

xUnit.

- Dice distributions over **100k samples**, asserted by **chi-square goodness-of-fit** — see below.
- Derived-stat formulas against worked examples from the books.
- Advance validation rejects out-of-scheme purchases and over-cap mastery.

### Dice distribution test

One statistic, one threshold, three fixtures. **Fixed seed** — the die source is an injected parameter (story 9, spine AD-2), so the test seeds it explicitly and is deterministic. Not flaky, and a failure is always a real change to the generator or the mapping.

| Fixture | Buckets | df | Threshold (p=0.001) |
|---|---|---|---|
| d100 uniformity, values 1–100 | 100 | 99 | χ² < **148.2** |
| Hit-location band, AP-1 | 6 | 5 | χ² < **20.52** |
| 2d10 sum, values 2–20 | 19 | 18 | χ² < **42.31** |

**Chi-square, not per-bucket bounds**, for two reasons. It is one number rather than 100, so there is one threshold to review instead of a hundred implicit ones. And it has no multiple-comparison problem: a ±3σ per-bucket bound looks strict but fails ~24% of runs on a *correct* generator, because with 100 buckets something is nearly always outside 3σ.

**The per-bucket intuition is wrong by an order of magnitude.** At 100k samples over 100 buckets the expected count is 1000 and σ = √(100000 × 0.01 × 0.99) ≈ **31.5**. A "1% tolerance" (±10) is 0.32σ and fails most buckets every run; a "5% tolerance" (±50) is 1.6σ and still fails ~11 buckets per run. Anyone tightening this test by hand should compute σ first.

**The AP-1 expected vector is NOT the printed band widths.** Reversal plus the `100 → 01` special case (see `rules-engine.md` §4 step 2) skews two bands, and coding the naive widths makes a *correct* engine fail:

| Band | Naive band width | **Expected** |
|---|---|---|
| Head 01–15 | 15% | **16%** — roll 100 also lands here |
| Right Arm 16–35 | 20% | 20% |
| Left Arm 36–55 | 20% | 20% |
| Body 56–80 | 25% | 25% |
| Right Leg 81–90 | 10% | 10% |
| Left Leg 91–00 | 10% | **9%** — location 00 is unreachable |

At 100k samples the head cell alone is 16000 expected against 15000 naive, an 8.6σ gap. **The expected vector is what makes this test worth having, not the threshold.** The padding bug it exists to catch — a single-digit roll keeping its own value instead of `05 → 50` — moves the bands to 24/18/18/22/9/9, putting the head cell 69σ out. Any sane threshold catches that; only the right vector avoids a permanent false failure.

*Not covered:* generator bias that this one seed happens to hide. A fixed seed is a regression guard, not a randomness audit. Add a multi-seed sweep only if the injected system RNG is ever replaced with a custom one.

**Combat resolution is tested against the four worked examples printed in `Combat.md`** — free, exact, book-authored fixtures; if the engine disagrees with any of them it is wrong:

| Example | Expected |
|---|---|
| Ariel's longbow shot | 25 → Left Arm, 11 damage, 9 after TB |
| Arnalf's Ulric's Fury chain | 4 + 10 + 10 + 8 = 32 |
| Jean-Pierre's head critical | 85% at +7 → effect 7 → knocked out 1d10 minutes |
| Sudden Death example | 78% at +4 → 6 → dead |

**The slaughter-margin mapping is a build gate, not just a test**: reproduce the **85 printed margins within one difficulty step for at least 80%** of stat blocks, or the build fails and no artifact ships. It runs during the ingest, where the margins are baked. Every simulation run records its seed, so a failure is replayable rather than a mystery.

Report the **null-model baseline alongside it** — the same score for a constant-label predictor (always `Average`, and always the corpus modal label). Without that number an 80% pass carries no information, because the printed margins cluster.

Chapter IX mechanics get their own cases: a failed Terror Test yields exactly 1 IP and the terrified state; crossing 6 IP triggers the Will Power Test and, on failure, deducts exactly 6 and returns a `WFRPCore:9-1` roll; Special Training charges 200 xp where an in-career purchase charges 100; the cumulative retest penalty steps −10%, −20%, −30%.

## 3. API

Integration tests with a throwaway Postgres and the real `rules.sqlite`. Assert:

- **Book filtering actually excludes content on every list endpoint**, parameterised over all of them, so a new endpoint that forgets the filter fails.
- A stat block response contains **resolved special-rule text and no `See X for rules` strings**.
- **ETags are stable across requests and change across deployments.**
- **Ownership checks reject cross-user access** — including *through a reference*: a foreign private character id placed in the caller's own encounter is rejected at write, not silently resolved.
- **Book filtering excludes content, and the saved-character exemption resolves it anyway.** Both directions, parameterised: disable a book, then assert a list endpoint hides its content *and* a character built with it still resolves in full.
- **An empty `?books=` returns nothing and is flagged as such**, distinguishably from a filter that merely matched nothing. Assert the two are different responses — a test that only checks "the list is empty" passes under the fail-open bug this rule exists to prevent.
- **A roll against a null-`DieExpression` table is refused**, parameterised over `WFRPCore:9-2` and `WFRPCore:9-5`: `422`, not `200` with an empty or arbitrary row.
- **A roll against an entry-less stub rolls its successor and says so** — `WFRPCore:11-1` returns a result drawn from `OWB:2-1` carrying both codes.
- **The vampire overlay refuses a second application**, and refuses a non-living base, before writing anything: assert `409` *and* that the target document is byte-identical afterwards. A guard that rejects after a partial write is the bug wearing a passing test.
- **Deleting a referenced character succeeds and its encounter still loads.** Assert `DELETE` returns success with an open encounter referencing the character, then `GET` that encounter returns `200` with the combatant marked unresolved, its `wounds` and `conditions` unchanged from before the delete, and a stat-block-dependent roll on it returning a controlled refusal naming the id rather than a `500`.
- **Encounter runner (story 27).** `tests/WFRP.Api.Tests/Encounters/`: `POST /damage` takes RAW damage and the server reduces by TB + armour at `location` (`ignoreArmour` skips AP and keeps TB); damage equal to remaining wounds offers no critical, one more offers CV 1, at 0 any further damage crits with CV clamped 1-10; a fully absorbed hit still logs. Add-combatant is the only path that sets `wounds.max` (character: current `W`, start at sheet `state.wounds`; stat block: `W`), ids are the smallest unused `c<n>`, `count` 1-20. The five writer invariants (wounds bounds, `activeIndex`, unique ids, `Lightly/Heavily Wounded` refused in `conditions[]` in any casing/spacing while `Stunned`/`Helpless` are accepted, ISO-8601 UTC `log[].ts`) and AD-11 on `PUT` (a foreign character ref is refused and nothing persists; a ref already stored and since deleted still saves). `GET` never 500s on a deleted referent: that resolution is `unresolved` with `missingId`, encounter-owned state unchanged, `woundState` still present.

## 4. Frontend

- **Vitest** for the mirrored derivation formulas, reading **one committed fixture file** that the C# tests read too. Transcribed constants are not a shared fixture: two suites can drift by a typo and both pass, which is exactly the silent drift the single-engine rule exists to prevent.
- Component tests for the NPC maker's **randomise-all producing a legal character**.

## 5. Design system

Three checks, all cheap and all automatable, because the design bindings are the kind that rot silently:

- A **lint rule fails the build on any hex literal, `rgb(` or `hsl(` outside `tokens.css`**. Tailwind's default colour palette is disabled, so an unnamed colour has nowhere to come from.
- A **contrast test** computes WCAG ratios for every foreground/background token pair in both themes and asserts ≥ 4.5:1, with `--gold` explicitly exempted **and** asserted to be absent from every non-`h1` rule — that exemption is the one place the floor is deliberately broken, so it needs a guard rather than a comment.
- A **stat-block snapshot test** renders a creature with an absent characteristic (Skeleton: `–` Int/WP/Fel) alongside one with a genuine zero (Zombie: `0%` BS, `–` Int) and asserts both the DOM text and the serialised API value keep them distinct. This is the one styling detail that is also a rules detail; a renderer that coalesces `–` to `0` silently changes what the game says.

## 6. End to end

Generate a random Human NPC with three Outlaw advances, save it, reload it, swap its hand weapon for a halberd, and confirm **the displayed damage changes while the character document stores no damage value at all**.

That single flow exercises the slug-only storage rule, the enrichment layer, the advancement engine and the round-trip.
