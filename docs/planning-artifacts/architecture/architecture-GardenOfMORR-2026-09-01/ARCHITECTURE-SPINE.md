---
name: 'GardenOfMORR — WFRP 2e Character & Bestiary Toolkit'
type: architecture-spine
purpose: build-substrate
altitude: initiative
paradigm: 'functional core, imperative shell'
scope: 'The whole system: Python ingest, the rules artifact, WFRP.Rules, the API, and the React client.'
status: final
created: '2026-09-01'
updated: '2026-09-01'
binds: [CAP-1, CAP-2, CAP-3, CAP-4, CAP-5, CAP-6, CAP-7, CAP-8, CAP-9, CAP-10, CAP-11, CAP-12, CAP-13, CAP-14, CAP-15, CAP-16, CAP-17, CAP-18]
sources:
  - ../../../specs/spec-wfrp2e-toolkit/SPEC.md
  - ../../ux-designs/ux-GardenOfMORR-2026-09-01/EXPERIENCE.md
  - ../../ux-designs/ux-GardenOfMORR-2026-09-01/DESIGN.md
companions:
  - .memlog.md
  - walkthrough.html
---

# Architecture Spine — GardenOfMORR

The 22 constraints in `SPEC.md` and the two UX spines bind here unchanged and are not restated. This spine fixes only what they left open — the calls two units one level down could make incompatibly.

## Design Paradigm

**Functional core, imperative shell.**

`WFRP.Rules` is pure functions over immutable value types. It holds every game rule and nothing else: no IO, no clock, no ambient randomness, no ASP.NET, no EF. Advancement is `Advance(character, purchase) → Result<Character>`, not `character.Advance(purchase)`.

Everything that touches the world is shell: the API handlers, the two `DbContext`s, Playwright, the ingest. The shell loads data, calls the core, and writes the answer down.

The simulator is why. Ten thousand duels with no human in the loop means the combat engine must run in a tight loop with no IO — and once that holds for combat it holds for everything, because the roll endpoints share the code.

| Layer | Lives in | May contain |
| --- | --- | --- |
| Core | `src/WFRP.Rules/` | Dice, derivation, advancement, combat, generation, slaughter margin |
| Shell — HTTP | `src/WFRP.Api/` | Endpoints, projection, auth, caching, Playwright |
| Shell — persistence | `src/WFRP.Api/` | `RulesDbContext` (SQLite), `AppDbContext` (Postgres) |
| Shell — ingest | `tools/ingest/`, `tools/build-rulesdb/` | Parsers, assertions, seed emit, artifact build |
| Client | `src/WFRP.Web/` | Rendering, form state, the mirrored derivation whitelist |

## Invariants & Rules

```mermaid
graph TD
  Web[WFRP.Web<br/>React client]
  Api[WFRP.Api<br/>shell]
  Rules[WFRP.Rules<br/>functional core]
  Rdb[(rules.sqlite<br/>read-only artifact)]
  Pg[(PostgreSQL<br/>user data)]
  Seed[/data/seed/*.json<br/>committed/]
  Ingest[tools/ingest<br/>Python]
  Src[/Sources/*.md<br/>corpus/]

  Web -->|HTTP only| Api
  Api --> Rules
  Api --> Rdb
  Api --> Pg
  Rules -.->|depends on nothing| Rules
  Src --> Ingest --> Seed --> Rdb

  classDef core fill:#E6E7E8,stroke:#252525,stroke-width:2px
  class Rules core
```

### AD-1 — Dependency direction is one-way into the core

- **Binds:** all
- **Prevents:** rules logic drifting into a `DbContext`, an endpoint, or a React hook — the drift the "all rules live once" constraint exists to stop, which no amount of code review catches once it starts.
- **Rule:** `WFRP.Rules` references no project and no framework package. `WFRP.Api` may reference `WFRP.Rules`; never the reverse. `WFRP.Web` reaches the core only over HTTP. A build check asserts `WFRP.Rules.csproj` has zero `ProjectReference` entries and no ASP.NET or EF package reference.

### AD-2 — Randomness and time are injected, never ambient

- **Binds:** every unit inside `WFRP.Rules`
- **Prevents:** one author reaching for `Random.Shared` for convenience, producing a simulator whose failures cannot be reproduced and a test suite that flakes.
- **Rule:** no `Random.Shared`, `DateTime.Now`, `Guid.NewGuid` or equivalent ambient source appears anywhere in `WFRP.Rules`. Any function needing a die takes a die source as a parameter. Every simulation run records its seed, so a failing calibration is replayable.

### AD-3 — The rules core returns results, not exceptions

- **Binds:** every public function in `WFRP.Rules`; every handler projecting one
- **Prevents:** half the validation surfacing as HTTP 400 bodies and half as 500s from unhandled exceptions — and a UI unable to show the rule that refused a purchase.
- **Rule:** every rule-level refusal — out-of-scheme advance, over-cap mastery, illegal career entry, a test against an absent characteristic — returns a failure value carrying the rule text. Exceptions are reserved for programmer error: a null argument, a corrupt artifact.

### AD-4 — Slugs are globally unique; the higher-precedence book keeps the bare slug

- **Binds:** CAP-1, CAP-17, every parser, every stored reference
- **Prevents:** two books defining `hand-weapon` and two parser authors resolving it differently — silently repointing every saved character that references it.
- **Rule:** `SourceBook` carries a declared integer precedence; `WFRPCore` is rank 0. On a slug collision the higher-precedence book keeps the bare slug and the loser takes a book-qualified one (`ndm:hand-weapon`). A collision between two books of **equal** precedence fails the ingest — there is no natural winner and file-walk order is not an answer.

### AD-5 — Slugs are a permanent public API

- **Binds:** CAP-1, CAP-17, the user store
- **Prevents:** a reseed changing what a saved character's slug points at, or a renamed entity orphaning a reference — corruption with no error at the moment it happens.
- **Rule:** a committed slug registry records every slug ever issued and the entity it belongs to. The ingest reads it, reuses existing assignments, appends new ones, and **never reassigns**. Content removed or renamed leaves a tombstone row carrying the retired slug and, where one exists, a redirect to its replacement. Nothing is hard-deleted from the rules artifact.
- **Precedence over the registry:** the registry wins. AD-4's precedence rule applies **only when issuing a slug the registry has never seen**. An ingest run whose corpus is missing a book the registry holds assignments for **fails** — a partial corpus cannot produce a shippable artifact, because precedence computed over a subset would reassign a slug the registry already owns.

### AD-6 — A JSON Schema owns every document shape crossing a language or a version

- **Binds:** CAP-1, every parser, `build-rulesdb`, the user store, the client
- **Prevents:** a field renamed on one side surfacing as a null on the other — a break discovered in the language that did not make the mistake. For user documents the same class of defect is unrecoverable: seed JSON regenerates, saved characters do not.
- **Rule:** a committed JSON Schema is the sole authority for (a) each seed file type, and (b) **each version of the character and encounter documents**. Neither side's types are the contract. The Python ingest validates its output before writing; the C# loader validates its input before loading; the C# writer validates a user document against its `schemaVersion` schema before persisting. The migration chain's `v(n)` shapes *are* these versioned schemas — a new version is a new schema file, never an edit to an existing one.

### AD-7 — Structural assertions are absolute; record counts live in a per-book manifest

- **Binds:** CAP-1, CAP-17
- **Prevents:** the direct contradiction between "assertions stay absolute, no allowlists" and "adding a book needs no code change" — resolved in whichever direction the developer of the day prefers.
- **Rule:** these stay absolute and book-agnostic, with no allowlist and no documented skip: range contiguity and non-overlap over `1..N`; no two tables sharing a namespaced code; every `Table N-M` prose reference resolves; every content row attributable to a book; no unresolved special-rule cross-reference; the seed validates against AD-6. Per-book expected record counts live in a committed manifest that a new book adds a row to. Adding a book edits data, never assertions. The manifest carries **two numbers per entity family — live and retired — and both are asserted**, because AD-5's tombstones otherwise make a single count ambiguous: counting live rows fails the build on a correct retirement, and counting all rows passes a build where four rows changed identity. A retirement is therefore a deliberate two-number manifest edit, visible in the diff.

### AD-8 — Slaughter margins are baked at ingest; the calibration is a build gate

- **Binds:** CAP-15
- **Prevents:** two owners of one value — a column in a read-only artifact and a runtime endpoint both claiming to produce it.
- **Rule:** every corpus stat block's computed margin is produced during the build and written into the artifact. The runtime endpoint serves **user-built characters only**, which have no row. The 80%-within-one-difficulty-step calibration runs in the build: if it regresses, the build fails and no artifact ships. Printed margins are never overwritten.

### AD-9 — The rules artifact is immutable at runtime

- **Binds:** CAP-1, CAP-2, CAP-3, CAP-17
- **Prevents:** a cache, a computed column, or a "just this once" write making the artifact stateful — after which it is no longer reproducible from source and the committed seed stops being the truth.
- **Rule:** `rules.sqlite` is opened read-only and baked into the container image. No runtime code writes to it. Anything derived and worth keeping is computed at build time (AD-8) or cached in Postgres.

### AD-10 — The book filter has one implementation and one exemption path

- **Binds:** CAP-2, CAP-4, every rules list endpoint
- **Prevents:** the filter forgotten in a new endpoint — and its mirror image, the saved-character exemption forgotten, which blanks out a character whose book was later disabled.
- **Rule:** filtering is an EF Core global query filter on `RulesDbContext`, driven by a request-scoped book filter. Never per-endpoint. The exemption is equally centralised: saved-character resolution goes through a single resolver that always ignores query filters. Handlers never touch `RulesDbContext` directly on the character projection path. Both directions are covered by tests parameterised over every list endpoint.

### AD-11 — Every cross-entity reference is validated at the write boundary

- **Binds:** CAP-13, CAP-16
- **Prevents:** ownership checked on the container but not on what it points at — an allowlisted user reading another user's private character by putting its id in their own encounter.
- **Rule:** on every write, each reference a document carries is validated: a referenced character must be owned by the caller or public; a referenced slug must resolve in the artifact. Owning the encounter is not authority over what its combatants reference.

### AD-12 — One renderer produces screen, print, PDF and Markdown

- **Binds:** CAP-3, CAP-5, CAP-11, CAP-18
- **Prevents:** a second stat-block implementation for print or export, drifting from the first — and a preview that lies about what will come out of the printer.
- **Rule:** a single stat-block component serves the NPC Maker preview, the Character Builder preview, bestiary detail and the encounter combatant. Print, `export.pdf` and `export.md` derive from that same component and differ **only** by forcing every disclosure open. `export.pdf` is Playwright over the print view; there is no second PDF layout. *(Note 2026-12-11: superseded in practice — Playwright now produces PNG only from the compact `/print` card; `export.pdf` is saved player characters only, stamped onto the bundled character sheet with PDFsharp. See AGENTS.md.)*

### AD-13 — Derived values are computed; the client mirror is a closed whitelist

- **Binds:** CAP-3, CAP-9, all
- **Prevents:** a second rules engine growing in TypeScript one convenient formula at a time, drifting silently from C#.
- **Rule:** SB, TB, encumbrance, armour points, wounds maximum and wound state are never persisted anywhere. **Every value with game meaning is computed in the core** — including enrichment arithmetic such as a skill's effective value. "Enrichment is an API-layer obligation" means the API is obliged to *return* it, not to *compute* it: the projection layer assembles and shapes, it never calculates. The client may mirror only the named whitelist of pure derivations — SB/TB, encumbrance sums, armour-point totals — each under ten lines. Both engines are tested against **one committed fixture file**, not transcribed constants. Anything not on the whitelist is a server round-trip.

### AD-14 — An absent characteristic is a distinct value, not a sentinel

- **Binds:** CAP-1, CAP-3, CAP-18
- **Prevents:** a `-1` sentinel or an `int` default making a Skeleton testable on Intelligence — which changes what the game says, in a way no test of the happy path notices.
- **Rule:** nullable end to end: nullable column, C# nullable value type (never `-1`, never `0`, never a magic number), JSON `null` on the wire (never omitted, never `0`), en dash in the renderer. A test against an absent characteristic returns the absent-characteristic failure result (AD-3); it does not roll against zero.

### AD-15 — The operational envelope is deliberately one environment

- **Binds:** all
- **Prevents:** an observability stack costing more attention than the app it watches — and, at the other end, a failed migration that cannot be recovered by restarting.
- **Rule:** one environment. Structured logs to stdout; no metrics, no tracing, no error-reporting service. Postgres migrations run as an explicit deploy step, never on application startup. Secrets come from environment variables in production and .NET user-secrets locally — never `appsettings.json`, never the repo. The host is **Render** (free web service, ~750 hrs/month, spins down after ~15 min idle) plus **Neon** for Postgres. Railway is excluded: it removed its free tier in 2024 and does not run containers continuously on its remaining free plan, so it does not satisfy the premise the hosting choice rests on.

### AD-16 — Choice-group resolution happens only in the core

- **Binds:** CAP-5, CAP-7, CAP-8
- **Prevents:** the generator resolving choice groups with its die source while the UI resolves them by picking the first option on save — two different definitions of "legal character" in one codebase, one of which is not reproducible from a seed.
- **Rule:** a career's skill/talent/trapping choice groups are resolved **only** inside `WFRP.Rules`, either from the injected die source (AD-2) or from an explicit caller-supplied selection. The client may present a group and collect a choice; it may never invent one. **Unresolved is a legitimate persisted state** — per the UX spine it blocks nothing — and must never be silently filled.

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| Entity naming | Rules entities are singular PascalCase matching the book's term (`Career`, `SpecialRule`, `RandomTable`). Never invent a synonym for a term the book already names. |
| Slugs | Lower-kebab, ASCII-folded, derived from the book's name; book-qualified as `book:slug` only when AD-4 requires it. |
| Table codes | Always `BOOK:N-M` (`WFRPCore:9-1`, `NDM:7-4`). A bare number is never a key. |
| Table citations in text | Number **and** title, always. A bare cross-file citation is an ingest failure. |
| Seed files | One file per entity family, snake_case, validated against its schema (AD-6). |
| Dates & ids | UTC throughout, ISO-8601 on the wire. User-store keys are surrogate; cross-store references are slugs (AD-4). |
| Error shape | One envelope for every failure: a stable code, the human rule text from AD-3, and the field it concerns. The UI shows the rule text verbatim. |
| Rules responses | Strong ETag, long `Cache-Control`, output caching keyed on the book filter. Valid until deployment (AD-9). |
| Client validation | Zod at the API boundary on every response, so a seed regression is a named validation error rather than a blank screen. |
| Logging | Structured, stdout, no PII. Provider email is never stored and therefore never logged. |
| Colour | No hex outside `tokens.css`; Tailwind's default palette disabled so the build enforces it. |

## Stack

Verified current 2026-09-01. The code owns these once it exists.

| Name | Version |
| --- | --- |
| .NET | 10 (LTS, supported to 2028-11-10) |
| EF Core | 10 |
| ASP.NET Core Minimal APIs | 10 |
| React | 19 |
| TypeScript + Vite | current |
| Tailwind CSS | 4.1.x |
| shadcn/ui | current (Tailwind v4 / React 19 line) |
| TanStack Query | current |
| Zod | current |
| Python (ingest) | 3.12+ |
| SQLite (rules artifact) | bundled |
| PostgreSQL (Neon) | 16+ |
| Playwright (.NET) | current |
| xUnit · Vitest | current |
| Host | Render (free web service) + Neon Postgres |

.NET 11 lands November 2026 but is **STS with 24-month support**. Stay on .NET 10 LTS; do not chase 11.

Rows carrying a number were version-verified live on 2026-09-01. Rows marked *current* were not individually verified and are pinned by the lockfile, not by this spine.

## Structural Seed

```mermaid
graph LR
  subgraph Build["build time — reproducible from source"]
    S[/Sources/*.md/] --> P[python parsers]
    P -->|validate vs JSON Schema| J[/data/seed/*.json<br/>committed/]
    J --> L[build-rulesdb]
    L --> A[(rules.sqlite)]
    M[slaughter margin<br/>simulation] --> A
    M -->|calibration gate| L
  end
  subgraph Run["runtime — one container"]
    A -.read-only.-> API[WFRP.Api + WFRP.Rules]
    API <--> PG[(Neon PostgreSQL)]
    API -->|static| W[WFRP.Web]
  end
```

```mermaid
erDiagram
  SOURCEBOOK ||--o{ STATBLOCK : publishes
  SOURCEBOOK ||--o{ CAREER : publishes
  SOURCEBOOK ||--o{ RANDOMTABLE : publishes
  SOURCEBOOK ||--o{ SKILL : publishes
  SOURCEBOOK ||--o{ TALENT : publishes
  CAREER ||--o{ CAREEREXIT : "exits to"
  CAREER ||--o{ CAREERSKILLOPTION : "choice group"
  STATBLOCK ||--|| STATBLOCKCHARACTERISTICS : has
  STATBLOCK ||--o{ SPECIALRULE : carries
  RANDOMTABLE ||--o{ RANDOMTABLEENTRY : contains
  APPUSER ||--o{ CHARACTER : owns
  APPUSER ||--o{ ENCOUNTER : owns
  CHARACTER }o..o{ SLUGREGISTRY : "references by slug"
  ENCOUNTER }o..o{ CHARACTER : "live reference"
```

```text
GardenOfMORR/
  Sources/                  extracted corpus + Style.md — source of truth
  data/seed/                generated JSON, committed, schema-validated
  data/schema/              JSON Schema per seed type — the cross-language contract
  data/manifest/            per-book expected record counts
  data/slugs/               the frozen slug registry + tombstones
  data/mappings/            hit-location assignment, hand-maintained
  tools/ingest/             python parsers + golden-file tests
  tools/build-rulesdb/      seed -> rules.sqlite, incl. margin bake + calibration gate
  src/WFRP.Rules/           the functional core — no references out
  src/WFRP.Api/             shell: endpoints, two DbContexts, Playwright
  src/WFRP.Web/             React client
  tests/                    xUnit, Vitest, api integration
```

## Capability → Architecture Map

| Capability | Lives in | Governed by |
| --- | --- | --- |
| CAP-1 ingest | `tools/ingest` | AD-4, AD-5, AD-6, AD-7 |
| CAP-2 book filter | `WFRP.Api` | AD-10 |
| CAP-3 enriched stat blocks | `WFRP.Api` projection | AD-12, AD-13, AD-14 |
| CAP-4 browse | `WFRP.Web` | AD-10, AD-12 |
| CAP-5 NPC Maker | `WFRP.Web` + core generation | AD-12, AD-13 |
| CAP-6 vampire path | `WFRP.Rules` | AD-2, AD-4 |
| CAP-7 random generation | `WFRP.Rules` | AD-2, AD-3 |
| CAP-8 Character Builder | `WFRP.Web` | AD-12, AD-13 |
| CAP-9 advancement | `WFRP.Rules` | AD-3, AD-13 |
| CAP-10 insanity & injury | `WFRP.Rules` + user store | AD-3, AD-5 |
| CAP-11 export | `WFRP.Api` + Playwright | AD-12 |
| CAP-12 career viewer | `WFRP.Api` graph endpoint | AD-9, AD-10 |
| CAP-13 encounter runner | `WFRP.Web` + user store | AD-11, AD-12 |
| CAP-14 roll endpoints | `WFRP.Api` over core | AD-2, AD-3 |
| CAP-15 slaughter margin | build + `WFRP.Rules` | AD-2, AD-8 |
| CAP-16 auth & access | `WFRP.Api` | AD-11, AD-15 |
| CAP-17 extensibility | `tools/ingest` | AD-4, AD-5, AD-7 |
| CAP-18 presentation | `WFRP.Web` | AD-12, AD-14 |

## Deferred

- **Per-story detail.** This spine keeps the 27 stories coherent; it does not design them. Story-level shape is `bmad-build`'s.
- **The internal shape of `WFRP.Rules`.** Namespaces, function signatures and value types are the code's once AD-1 through AD-3 hold. Fixing them here would be a mirror to maintain.
- **Full data-model attributes.** `data-model.md` carries the shape; only attributes that are themselves invariants are ADs (AD-14).
- **Caching beyond the artifact.** AD-9 permits a Postgres cache for runtime-computed values; nothing yet needs one, because AD-8 baked the only expensive computation. Revisit if a second one appears.
- **A second environment.** Deliberately declined (AD-15). Revisit if anyone other than the owner deploys.
- **PDF export's memory ceiling.** Playwright launches Chromium inside a 512 MB free-tier container, and AD-12 forces every disclosure open so pages are *larger* than the spec assumed. Not pre-solved. Escape hatches in order of preference: reuse one browser instance rather than launching per request; move export to a paid instance; or make PDF paid-tier-only while `export.md` stays free. **Revisit on the first OOM** — `export.md` covers the need until then. (Note 2026-12-11: PDF export no longer uses Chromium — it stamps the bundled sheet with PDFsharp; the memory ceiling now applies to PNG only.)
- **Source-book visual tint.** Open in `Style.md`; a presentation question with no architectural consequence.
- **Font licensing and texture asset.** Open in `Style.md`; no architectural consequence.
- **Multi-user sharing beyond public read links.** A non-goal in v1; would reopen AD-11.
