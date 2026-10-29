---
id: SPEC-wfrp2e-toolkit
companions:
  - data-model.md
  - rules-engine.md
  - ingestion.md
  - api-surface.md
  - stack.md
  - frontend.md
  - verification.md
  - phasing.md
  - ../../planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md
  - ../../planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/DESIGN.md
  - ../../planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/EXPERIENCE.md
  - ../../../Sources/Style.md
sources:
  - ../../../Sources/Spec.md
  - ../../../Sources/Brainstorming.md
---

> **Canonical contract.** This SPEC and the files in `companions:` are the complete, preservation-validated contract for what to build, test, and validate. Source documents listed in frontmatter are for traceability — consult them only if you need narrative rationale or prose color this contract intentionally omits.

# WFRP 2e Character & Bestiary Toolkit

## Why

**A pain to solve.** Warhammer Fantasy Roleplay 2nd Edition is out of print, and its stat blocks print bare names — `Skills: Concealment +20%, Perception +20%`, `Talents: Rover`, `Weapons: Hand Weapon`. A GM at the table must hold, or look up, what characteristic each skill tests, what each talent does, what damage that weapon deals and with what qualities. Building an NPC by the book's own rules means resolving choice groups across a 113-career catalogue by hand; judging whether a creature will kill the party means eyeballing a printed Slaughter Margin that does not exist for anything you built yourself. This toolkit builds PCs, NPCs and monsters under the real rules and serves every stat block **enriched** — the associated characteristic, test description, weapon damage and qualities, talent effect and spell text inline. Content spans multiple sourcebooks a given table may or may not own, so everything is filterable by book, and importing the next book must add rows, not schema. The GM still runs combat; the app tracks state and rolls dice on request.

## Capabilities

- **CAP-1 — Rulebook ingest**
  - **intent:** The extracted rulebook Markdown corpus becomes queryable rules data covering careers, stat blocks, spells, equipment, talents, skills and every random table, with each content change reviewable as a diff before it ships.
  - **success:** `python -m tools.ingest --check` re-parses every source file and passes all record-count and integrity assertions in `verification.md`; golden-file tests match; the seed diff is reviewable in a PR.

- **CAP-2 — Source-book filtering**
  - **intent:** A user chooses which source books are active, and content from inactive books disappears from every list and picker.
  - **success:** A parameterised integration test over *every* list endpoint asserts book filtering excludes content, so a new endpoint that forgets the filter fails the suite.

- **CAP-3 — Enriched stat blocks**
  - **intent:** Any stat block or character is served with its skills, talents, weapons, armour, special rules and spells fully expanded inline, not as bare names the client must resolve.
  - **success:** `GET /api/statblocks/{slug}` returns each skill with characteristic, specialisation, mastery, effective value and description; each weapon with damage, qualities (with quality text) and reload; each spell with CN, casting time and description; and contains no `See X for rules` pointer string.

- **CAP-4 — Content browse**
  - **intent:** A GM browses careers, bestiary entries, spells, equipment and tables over the filtered, enriched data.
  - **success:** Bestiary and career list/detail routes render from the rules API under an active book filter, with search and kind/faction/type facets.

- **CAP-5 — NPC Maker**
  - **intent:** An NPC or monster is built by any of four entry paths — from scratch under PC rules, from a Common NPC template, from a bestiary stat block, or from a creature stat block with a creature career layered on.
  - **success:** Each path produces a saved, legal character document, with a live enriched stat block preview rendered by the *same component* that prints and exports — identical in content, differing only in that print forces every disclosure open.

- **CAP-6 — Vampire creation path**
  - **intent:** A toggled NDM path builds a vampire by its own tables, including overlaying the vampire template onto an already-generated living NPC.
  - **success:** Both the randomised method (Table `NDM:7-1` type, `NDM:7-2` characteristics with no Shallya's Mercy, `NDM:7-4` Blood Gifts, plus weaknesses) and the customisation-over-existing-NPC method produce a legal document carrying a populated `vampire` block.

- **CAP-7 — Random generation**
  - **intent:** A character or NPC is generated randomly through the nine WFRPCore steps, with every step individually overridable and a randomise control at each step plus randomise-all.
  - **success:** Randomise-all produces a legal character — every choice group resolved to exactly one option, racial skills and talents applied, Free Advance within the starting career's scheme — asserted by component test. For NPCs, a requested advance count is spent legally against the career scheme.

- **CAP-8 — Character Builder**
  - **intent:** A player builds and maintains a full PC through creation and ongoing advancement.
  - **success:** A PC is created, advanced across career changes, saved and reloaded with `careerHistory` intact.

- **CAP-9 — Advancement engine**
  - **intent:** XP is spent on characteristics, skills, talents and career entry under the book's costs and legality rules, with base characteristics recorded separately from purchased advances.
  - **success:** `POST /api/characters/{id}/advance` rejects an out-of-scheme purchase, an over-cap skill mastery (+20% max), and an illegal career entry; charges 200 xp rather than 100 for a Special Training purchase outside the current career; debits the correct cost from Table 3-1; and `baseCharacteristics` and `advances` remain separate in the stored document with the current value computed, never persisted.

- **CAP-10 — Insanity, fear and injury tracking**
  - **intent:** Insanity Points, named insanities, permanent injuries and the Fear/Terror tests that generate them are tracked as real records and real mechanics against a character.
  - **success:** A Terror Test failure offers +1 Insanity Point and the terrified state; a Critical Hit offers +1 IP; crossing 6 IP prompts the Will Power Test that converts 6 points into a disorder rolled on `WFRPCore:9-1`; a character holding one insanity may enter the Flagellant career and one holding none may not; the Surgery and Drugs cure paths resolve against Tables `9-2`/`9-3` and `9-4`; insanities and injuries round-trip as slug references, not free text.

- **CAP-11 — Character export**
  - **intent:** A character is exported as Markdown and as PDF for use away from the app.
  - **success:** `GET /api/characters/{id}/export.md` and `export.pdf` each return the full enriched stat block matching the on-screen preview, with the PDF rendered from the same print view the browser prints.

- **CAP-12 — Career Viewer**
  - **intent:** All basic and advanced careers are browsable as a filterable list and as a directed graph of entries and exits, with a shortest path between two careers.
  - **success:** `GET /api/careers/graph` returns nodes and edges the client only lays out; selecting a career highlights its entries and exits; "path from X to Y" returns a shortest path over the exit edges or reports none exists.

- **CAP-13 — Encounter Runner**
  - **intent:** A GM loads created NPCs, monsters and characters into a group display, tracks wounds, conditions and turn order, and keeps a log — while adjudicating combat themselves.
  - **success:** Wounds are directly editable at all times; a combatant referencing a stat block is a live reference, not a copy; per-combatant state lives in the encounter document; the runner is fully keyboard-operable and degrades below tablet to a single-combatant focus view.

- **CAP-14 — Roll endpoints**
  - **intent:** Any test, attack, hit location, critical, Fear/Terror or insanity roll is requested from the app and returned with its full working, as a suggestion the GM may edit or ignore.
  - **success:** Every roll response carries dice shown, target, degrees of success/failure, hit location, and damage before and after TB + AP; the four worked examples printed in `Combat.md` reproduce exactly (see `verification.md`).

- **CAP-15 — Slaughter margin computation**
  - **intent:** Any stat block or user-built NPC gets an estimated Slaughter Margin, computed rather than looked up, since user-built creatures have no printed value.
  - **success:** The label mapping reproduces the 85 printed margins within one difficulty step for at least 80% of them, asserted as a **build gate** — if it regresses the build fails and no artifact ships. Corpus margins are baked into the artifact at build time; the runtime endpoint serves user-built characters only. `Impossible` is detected structurally, not statistically. Printed and computed values display side by side, the computed one labelled an estimate.

- **CAP-16 — Authentication and access**
  - **intent:** An allowlisted user signs in with an existing Google or Discord account, owns their characters and encounters, and may share a character read-only by link within that closed set.
  - **success:** A signed-in account absent from the allowlist is refused; ownership checks reject cross-user access on every character and encounter endpoint; `IsPublic` grants read and never write; no password and no provider email is stored anywhere.

- **CAP-17 — Sourcebook extensibility**
  - **intent:** A new sourcebook is added by dropping in its extracted Markdown, adding a `SourceBook` row, and running the ingest.
  - **success:** The new book's careers appear in the graph, its spells in the lore lists, its creatures in the bestiary, and the book itself in the filter — with no schema change, no backend code change and no frontend change. Adding a new content *type* is out of this claim's scope.

- **CAP-18 — Book-faithful presentation**
  - **intent:** Stat blocks and rules read like the source book on screen and on paper, because that is how a GM already reads them.
  - **success:** The print stylesheet yields clean black-on-white with no chrome and a page break **between** stat blocks; every disclosure is forced open on print and export, so a printed sheet carries no bare names; the on-screen stat block uses the book's black header bar and neutral grey cells; the design-system checks in `verification.md` pass.

## Constraints

- User documents store **slugs and deltas only** — never denormalised rule text, never a copied damage value. Nothing is copied, so nothing can go stale.
- The rules DB is a read-only build artifact regenerated on every ingest, so all cross-store references use **stable slugs, never integer surrogate keys**. Violating this silently corrupts every saved character on the next reseed. Nothing writes to the artifact at runtime.
- Entity slugs are **globally unique and bare**, and a **committed slug registry** is authoritative: it records every slug ever issued, is never reassigned, and outranks book precedence. `SourceBook` carries a declared precedence with `WFRPCore` at rank 0; on a *new* collision the higher-precedence book keeps the bare slug and the loser takes a book-qualified one. Equal-precedence collision fails the ingest, as does a corpus missing a book the registry holds assignments for. Retired content leaves a **tombstone** with an optional redirect; nothing is hard-deleted. A slug is a permanent public API.
- All rules logic is a **functional core** — `WFRP.Rules` references no project and no framework package, takes randomness and time as injected parameters rather than ambient calls, and returns rule refusals as values carrying the rule text rather than exceptions. Every simulation records its seed, so a failed calibration is replayable. The 10,000-duel simulator is what forces this.
- **A committed JSON Schema owns every document shape that crosses a language or a version**: each seed file type, and each version of the character and encounter documents. Neither Python's nor C#'s types are the contract, and a migration's `v(n)` shape *is* its schema file.
- Career **choice groups are resolved only in the core**, from the injected die source or an explicit caller-supplied selection. The client presents and collects; it never invents a choice. Unresolved is a legitimate persisted state.
- Every **cross-entity reference is validated at the write boundary**: a referenced character must be owned by the caller or public; a referenced slug must resolve. Owning an encounter is not authority over what its combatants reference.
- **Deleting a character or NPC always succeeds**, and an encounter that referenced it degrades in a controlled way rather than blocking the delete or preserving a corpse. There is no soft-delete and no snapshot: the reference simply stops resolving. Because per-combatant mutable state already lives in the encounter document and never in the stat block, the encounter keeps wounds, conditions and `criticalValue` intact — only the derived stat block is lost. Resolution of a dangling combatant returns a typed *unresolved reference* rather than throwing, every stat-block-dependent action on that combatant returns a controlled refusal carrying the missing id, and the GM may still edit wounds directly or drop the combatant. Deletion is an owner's decision and an old encounter is not a veto over it.
- **A roll against a table that cannot be rolled is an error, never an empty result.** Two cases, two answers. A roll against an entry-less stub follows its `SupersededBy` redirect and rolls the successor, reporting both codes so the substitution is visible — `WFRPCore:11-1` therefore rolls `OWB:2-1`. A roll against a table whose `DieExpression` is null is a category error and is refused: those tables (`WFRPCore:9-2` keyed by Heal difficulty, `WFRPCore:9-5` keyed by difficulty label) are lookups, and a null die expression is the schema saying so.
- **The vampire overlay is guarded by a single precondition on the target**, checked once before anything is written: the target must not already carry a `vampire` block, and must be living. Both refusals are the same rule — the customisation method is defined as overlaying onto an existing living NPC. Re-overlay would stack Blood Gifts and re-roll `NDM:7-2` characteristics against an already-modified base, producing a character that looks legal and is arithmetically impossible.
- **An empty `?books=` is an explicit empty set, not an absent parameter.** Absent runs the fallback chain — `UserBookPreference`, then all; present-and-empty is honoured as selecting nothing. Falling through to "all" would make deselecting every book show everything, which is a content-gating filter failing *open*. The empty selection is flagged distinguishably in the response so the client renders *no books selected* rather than *no results*, and it never reaches the saved-character resolver, which ignores query filters regardless.
- Two `DbContext`s — SQLite for rules, PostgreSQL for user data — and **no cross-store joins**.
- All rules logic lives once in the `WFRP.Rules` C# library, with no ASP.NET dependency. The frontend mirrors only the sub-ten-line derivation formulas needed for live form feedback; C# remains authoritative and validates on save.
- Book filtering is an **EF Core global query filter**, so it is implemented once and cannot be forgotten in a new endpoint.
- Saved characters are **exempt** from the book filter. Disabling a book hides content from pickers; it never corrupts existing records. **The exemption is as centralised as the filter**: saved-character resolution goes through a single resolver that always ignores query filters, and handlers never touch the rules context directly on that path. Otherwise the exemption is the one place the filter's "cannot be forgotten" guarantee inverts into "must be remembered".
- **One environment**, structured logs to stdout, no metrics or tracing or error-reporting service — an allowlisted handful of users carries no uptime obligation. Postgres migrations run as an **explicit deploy step**, never on application startup: a failed migration on a cold-starting container is the one failure a restart cannot fix.
- A characteristic of `NULL` is **not** `0`, end to end — parser, API serialisation and renderer. A Skeleton can never test Int/WP/Fel; a Zombie tests BS at zero and always fails. `Mindless` depends on exactly this.
- Table lookup keys are **namespaced by source book**; never key a table by its bare number. WFRPCore Ch. VII and NDM Ch. VII collide across six numbers, and `Table 2-1` means two different things in two books.
- Never cite a table by bare number across files — always number plus title. An unqualified cross-file reference is an ingest failure.
- The ingest **fails the build** on: content with no resolvable source book, an unresolved special-rule cross-reference, an unresolved `Table N-M` prose reference, a random table whose ranges are not contiguous and non-overlapping over `1..N`, two tables sharing a namespaced code, seed that fails its schema, or a manifest count mismatch. The **structural** assertions in that list stay **absolute and book-agnostic** — no allowlists, no documented skips. They have already caught a real regression in newly added source. **Per-book record counts live in a committed manifest** carrying live *and* retired counts per entity family, both asserted — a single count is ambiguous once tombstones exist. Adding a sourcebook therefore edits data, never assertions.
- Seed JSON is **committed**, so a parser regression appears in `git diff` as 400 changed careers rather than a mystery at runtime.
- Career skill/talent/trapping lists are stored as **choice groups with a `GroupIndex`**, not flat strings. Rows sharing a `GroupIndex` are alternatives; a single-row group is mandatory.
- The application **never runs combat**, enforces the action economy, or overrules the GM. It tracks state, rolls on request, and offers. This holds for Fear, Terror and Insanity Points too — the app offers the test and the consequence; the GM applies it.
- Derived values — SB, TB, encumbrance, armour points, wounds maximum, wound state — are computed, **never persisted**, with exactly one exception: an encounter combatant's `wounds.max`, because a deleted character must still leave a renderable wounds bar (`data-model.md` §2.2, §2.4). **Every value with game meaning is computed in the core**, enrichment arithmetic included: the API is obliged to *return* enrichment, not to *compute* it, so the projection layer assembles and shapes but never calculates. The client's mirrored whitelist and the core are tested against **one committed fixture file**, never transcribed constants.
- **Both user documents** — character and encounter — carry a mandatory `schemaVersion` and version **independently**; migration is a pure function `v(n) → v(n+1)` applied on read and rewritten on next save. No in-place `jsonb` migration.
- **Access is allowlisted** and the site is served `noindex, nofollow`. Signing in with a valid Google or Discord account is necessary but not sufficient.
- **No passwords** are stored in any form, and provider **email is not stored** — it is not needed, and storing it creates a data-protection obligation the app has no use for.
- Client secrets live in .NET user-secrets locally and environment variables in production — never in `appsettings.json`, never in the repo.
- **No component may hard-code a colour.** Every hex lives in `tokens.css`, and Tailwind's default colour palette is disabled so the build enforces this rather than review.
- Every foreground/background token pair meets **WCAG AA (4.5:1)** in both themes. `--gold` at 1.4:1 is display-only, legal solely as a stroked wordmark, and its absence from every non-`h1` rule is asserted by test.
- Default theme is **light parchment**. The dark palette preserves token *roles* rather than inverting values; naive inversion of parchment produces muddy olive.
- **No Games Workshop art ships.** The woodcut frame is evoked structurally; the reference PDF is neither ingested nor shipped.
- Generation and simulation endpoints are rate-limited. `POST /api/slaughter-margin` runs 10,000 combat iterations and is the obvious way to burn a server.
- Wound and critical state are never conveyed by colour alone; every roll result is announced to a screen-reader live region; the encounter runner is fully keyboard-operable.
- `export.pdf` renders the **same print view** the browser prints. One renderer, so PDF and print output cannot drift.

## Non-goals

- **Not a virtual tabletop.** No maps, no grid, no tokens, no initiative automation beyond a turn list.
- **Not a combat automation engine.** The app never resolves a turn on its own or overrules the GM. It suggests; the GM decides.
- **Not a rules reference reader.** Rule text is served in service of stat blocks, not as a book replacement.
- **Not a campaign manager.** No sessions, notes, journals, or party bookkeeping.
- **Not open to the public.** Access is allowlisted; there is no open registration and no search-engine presence.
- **No sharing model beyond `IsPublic` read-only links in v1** — no groups, no co-editing.
- **No diseases or poisons** in v1.
- **No XP-awarding feature in v1.** Tables `9-2` through `9-5` and the award methods are ingested as data and queryable, but nothing is built on them. Non-mechanical Chapter IX material — running sessions, building adventures, pacing — is not in the corpus at all.
- **No duplicated TypeScript rules engine.** Drift between two engines is silent; the frontend mirrors formulas only, never logic.

## Success signal

A GM generates a random Human NPC with three Outlaw advances, saves it, reloads it, swaps its hand weapon for a halberd — and the displayed damage changes while the stored character document contains no damage value at all. That single flow proves the slug-only storage rule, the enrichment layer, the advancement engine and the round-trip at once. Alongside it, the slaughter-margin mapping reproduces the book's own 85 printed margins within one difficulty step for at least 80% of them, which is what makes a computed margin trustworthy for the creatures the book never rated.

## Assumptions

- `Sources/Spec.md` is the sole intent source of record. `Sources/Brainstorming.md` is superseded wherever the two differ, since the spec explicitly documents and corrects the brainstorm's dice-range and authentication defects.
- The allowlist is small and hand-maintained. No invitation flow, quota, or self-service request path is specified; adding a user is an operator action.
- Mid-session reading happens **on screen**; printing is a prep-time activity. This is why fully-expanded multi-sheet printouts are acceptable — nobody waits at the table while they come out. Ratified indirectly through the key journey, not stated outright.
- Stack rows carrying a pinned number were web-verified 2026-09-01. TanStack Query, Zod, Playwright (.NET), xUnit and Vitest were **not** individually verified and are pinned by lockfile rather than by this spec.

## Open questions

One question remains, and it is not a rules ambiguity — the corpus cannot settle it because it is a measurement. It blocks story 24 only, in phase 2. The four sub-questions previously bundled here as *reference lifecycle* were resolved 2026-09-01 and now sit in Constraints; they were four unrelated decisions sharing one label, blocking stories 3, 9, 18 and 27 in three different phases.

- **PDF memory ceiling.** Playwright launches Chromium in a 512 MB free-tier container, and forced-open disclosures make pages larger than the ~300 MB *disk* estimate accounted for. Revisit on first OOM; `export.md` covers the need until then.
