# Verification

How each layer is proven to work, end to end.

## 1. Ingest

`python -m tools.ingest --check` re-parses every source file and asserts:

- **113 careers** (60 basic + 53 advanced)
- **73** bestiary stat blocks, **11** common NPCs, **12** animals, **8** mounts, **9** creature careers
- **196** spells, **20** insanities
- **40** critical effects (4 locations × 10) plus **10** wing effects
- **17** career notes, **3** NPC-only lores
- exactly **one** definition of `WFRPCore:9-1` across the corpus, and the five Chapter IX tables `WFRPCore:9-1`…`9-5` plus the unnumbered Host of Fiends daemon-aspect table all present
- **zero** unresolved special-rule references
- **zero** unresolved `Table N-M` prose references
- a resolvable source book for **every** file
- **no two tables sharing a namespaced code**
- **every random table contiguous and non-overlapping over `1..N`**
- the **duplicate-collapse count** is reported and asserted against its expected value

Golden files must match. The seed diff is reviewed in the PR.

`HasUnextractedRules` is additionally asserted to be the **empty set**: Chapter IX is now in the corpus, so nothing should still be deferring to it. A non-empty result means either a new book deferred to something unextracted (fine, and the query is how you find out) or the Chapter IX merge lost content (not fine).

**These assertions carry no allowlist and no documented skips.** They caught a reintroduced `Table 9-1` off-by-one and a missing provenance header the first time genuinely new source arrived; weakening them for convenience forfeits exactly that.

## 2. Rules engine

xUnit.

- Dice distributions over **100k samples** within tolerance.
- Derived-stat formulas against worked examples from the books.
- Advance validation rejects out-of-scheme purchases and over-cap mastery.

**Combat resolution is tested against the four worked examples printed in `Combat.md`** — free, exact, book-authored fixtures; if the engine disagrees with any of them it is wrong:

| Example | Expected |
|---|---|
| Ariel's longbow shot | 25 → Left Arm, 11 damage, 9 after TB |
| Arnalf's Ulric's Fury chain | 4 + 10 + 10 + 8 = 32 |
| Jean-Pierre's head critical | 85% at +7 → effect 7 → knocked out 1d10 minutes |
| Sudden Death example | 78% at +4 → 6 → dead |

**The slaughter-margin mapping is a test**: reproduce the **85 printed margins within one difficulty step for at least 80%** of stat blocks, or fail.

Chapter IX mechanics get their own cases: a failed Terror Test yields exactly 1 IP and the terrified state; crossing 6 IP triggers the Will Power Test and, on failure, deducts exactly 6 and returns a `WFRPCore:9-1` roll; Special Training charges 200 xp where an in-career purchase charges 100; the cumulative retest penalty steps −10%, −20%, −30%.

## 3. API

Integration tests with a throwaway Postgres and the real `rules.sqlite`. Assert:

- **Book filtering actually excludes content on every list endpoint**, parameterised over all of them, so a new endpoint that forgets the filter fails.
- A stat block response contains **resolved special-rule text and no `See X for rules` strings**.
- **ETags are stable across requests and change across deployments.**
- **Ownership checks reject cross-user access.**

## 4. Frontend

- **Vitest** for the mirrored derivation formulas — the *same* worked examples as the C# tests, so drift between the two engines is caught immediately.
- Component tests for the NPC maker's **randomise-all producing a legal character**.

## 5. Design system

Three checks, all cheap and all automatable, because the design bindings are the kind that rot silently:

- A **lint rule fails the build on any hex literal, `rgb(` or `hsl(` outside `tokens.css`**. Tailwind's default colour palette is disabled, so an unnamed colour has nowhere to come from.
- A **contrast test** computes WCAG ratios for every foreground/background token pair in both themes and asserts ≥ 4.5:1, with `--gold` explicitly exempted **and** asserted to be absent from every non-`h1` rule — that exemption is the one place the floor is deliberately broken, so it needs a guard rather than a comment.
- A **stat-block snapshot test** renders a creature with an absent characteristic (Skeleton: `–` Int/WP/Fel) alongside one with a genuine zero (Zombie: `0%` BS, `–` Int) and asserts both the DOM text and the serialised API value keep them distinct. This is the one styling detail that is also a rules detail; a renderer that coalesces `–` to `0` silently changes what the game says.

## 6. End to end

Generate a random Human NPC with three Outlaw advances, save it, reload it, swap its hand weapon for a halberd, and confirm **the displayed damage changes while the character document stores no damage value at all**.

That single flow exercises the slug-only storage rule, the enrichment layer, the advancement engine and the round-trip.
