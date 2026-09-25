---
title: 'Margin bake wired into the build, calibration gate live'
type: 'feature'
created: '2026-09-25'
status: 'done'
review_loop_iteration: 0
context: []
baseline_commit: '5d1bd872671031573b585ed9950652437eba10db'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `StatBlock.SlaughterMarginComputed` ships `NULL` for every corpus row — story 20 proved the Monte Carlo engine matches 90%+ of printed margins, but only inside an xUnit test that re-simulates against an already-built `rules.sqlite`. Nothing bakes the value into the shipped artifact, and nothing stops a regressed engine from shipping.

**Approach:** Add a small C# console tool, `MarginBake`, that runs story 20's engine against every `StatBlock` and writes `SlaughterMarginComputed` directly into `build-rulesdb`'s temp sqlite before the atomic rename, then re-runs the 80%-within-one-step calibration against the values it just wrote as the real build gate — a regression aborts the Python build with no artifact written.

## Boundaries & Constraints

**Always:**
- `MarginBake` is a new console project (`tools/build-rulesdb/MarginBake/`), added to `WFRP.sln`, referencing `WFRP.Api.csproj` (brings `RulesDbContext`, entities, and `WFRP.Rules` transitively) — no new packages.
- `build.py`'s `build()` shells out to it (`dotnet run --project tools/build-rulesdb/MarginBake -- <path>`) against `tmp_path`, after the loader phase and before `os.replace(tmp_path, out_path)`. Nonzero exit raises `IngestError` with the tool's stdout/stderr; the temp file is discarded exactly as any other build failure already does. No other `build.py` control flow changes.
- Reuse `SlaughterMarginCalibrationTests`'s `ToCombatant`/`ArmourAt` and `SlaughterMargin.RunMonteCarlo`/`RequiresMagicalWeapon`/`MapToLabel` verbatim (move, don't reimplement) — soldier is the one `Kind=Benchmark` row, 10,000 iterations, a fixed hardcoded RNG seed (not time-based) so identical seed JSON always bakes a bit-identical artifact.
- Bake every `StatBlock` except `Kind=Benchmark` (it doesn't duel itself). A row whose `SlaughterMarginPrinted` contains the exact magic-weapon caveat text gets `SlaughterMarginComputed = 0.0` with no simulation run — `SlaughterMargin.MapToLabel(0.0)` already falls through every threshold to `"Impossible"`, so this needs no new sentinel or schema change.
- The gate re-checks only the rows with a non-null `SlaughterMarginPrinted` (currently 84) against the values just baked: >=80% within one difficulty step, reported beside both null-model baselines (constant-Average, corpus-modal), exactly as the current test computes them.
- Rewrite `SlaughterMarginCalibrationTests.cs` into a read-only check: open the shipped `RulesDbArtifact.Path`, read `SlaughterMarginComputed`/`SlaughterMarginPrinted` directly, assert every printed row's computed label is within one step — no `IDieSource`, no `RunMonteCarlo`, no `Combatant` construction left in the test.
- `SlaughterMarginPrinted` is never written to by `MarginBake`.

**Ask First:** none remaining — the subprocess shape and the old test's fate were confirmed with the human before drafting.

**Never:**
- No reimplementing the duel engine in Python — the only simulation logic lives in `WFRP.Rules` (AD-1/AD-13).
- No runtime baking, caching, or lazy computation of the margin — `rules.sqlite` stays immutable at runtime (AD-9); everything happens during `build.py`.
- No change to `RulesEnrichment.cs`, the stat block DTOs, or any endpoint — `SlaughterMarginComputed` already flows through unchanged; this story only makes the column non-null.
- No change to `SlaughterMargin.cs`'s thresholds or caveat-text detection.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Normal build | Committed seed JSON, engine unchanged | Every non-Benchmark `StatBlock.SlaughterMarginComputed` populated; `SlaughterMarginPrinted` unchanged | N/A |
| Calibration regresses | An engine/threshold change drops the pass rate under 80% | `MarginBake` exits non-zero with pass rate + both null-model baselines in its output | `build.py` raises `IngestError`, temp file discarded, no `rules.sqlite` written or replaced |
| Structural Impossible row | `SlaughterMarginPrinted` contains the magic-weapon caveat text | `SlaughterMarginComputed = 0.0`, no simulation run for that row | N/A |
| Benchmark row | `Kind == "Benchmark"` | Skipped; `SlaughterMarginComputed` stays `NULL` | N/A |

</frozen-after-approval>

## Code Map

- `tools/build-rulesdb/build.py:94-128` (`build()`) -- invoke `MarginBake` against `tmp_path` before `os.replace`; raise `IngestError` on failure.
- `tools/build-rulesdb/MarginBake/MarginBake.csproj` (new) -- console app, `ProjectReference` to `src/WFRP.Api/WFRP.Api.csproj`.
- `tools/build-rulesdb/MarginBake/Program.cs` (new) -- opens the given sqlite writable via `RulesDbContext`, bakes every row, runs the calibration gate, exits non-zero with a report on failure.
- `tests/WFRP.Api.Tests/Rules/SlaughterMarginCalibrationTests.cs` -- source of `ToCombatant`/`ArmourAt` to move into `MarginBake`; rewritten to a read-only assertion afterward.
- `tests/WFRP.Api.Tests/Infrastructure/RulesDbArtifact.cs:23` -- unchanged; its `build.py` subprocess call now transparently yields a baked artifact.
- `src/WFRP.Rules/Simulation/SlaughterMargin.cs`, `DuelSimulator.cs` -- read-only reuse.
- `WFRP.sln` -- add the new project.

## Tasks & Acceptance

**Execution:**
- [x] `tools/build-rulesdb/MarginBake/MarginBake.csproj` -- create console project referencing `WFRP.Api` -- reuse EF Core/`RulesDbContext`/`WFRP.Rules` without duplicating dependencies
- [x] `tools/build-rulesdb/MarginBake/Program.cs` -- bake every `StatBlock` and run the calibration gate -- moves enforcement from a test into the real build gate (AD-8). Split into a namespaced `Program.cs` (thin entry point) and `MarginBaker.cs` (the moved `ToCombatant`/`ArmourAt` plus the bake+grade logic) so the top-level-statement `Program` class name (`WFRP.Api`'s own) doesn't collide when both are referenced from the same test project
- [x] `WFRP.sln` -- add the `MarginBake` project -- keeps it buildable via `dotnet build`
- [x] `tools/build-rulesdb/build.py` -- shell out to `MarginBake` against `tmp_path`, raise `IngestError` on non-zero exit -- preserves the atomic all-or-nothing write
- [x] `tests/WFRP.Api.Tests/Rules/SlaughterMarginCalibrationTests.cs` -- rewrite as a read-only check against the shipped artifact -- removes duplicate simulation logic, keeps a fast CI signal
- [x] Add a focused test for `MarginBake` against a small fixture sqlite (`tests/WFRP.Api.Tests/Rules/MarginBakeTests.cs`) -- assert every row gets a non-null computed value and `Kind=Benchmark` stays `NULL`, and a magic-weapon-caveat row bakes to `0.0` with no simulation -- covers the matrix's structural/benchmark rows
- [x] `tools/build-rulesdb/tests/test_build.py` -- not in the original Code Map, but `test_slaughter_margin_computed_is_always_null` asserted story 8's now-superseded invariant (both synthetic `StatBlock` rows' `SlaughterMarginComputed` stay `NULL` forever); rewritten to `test_slaughter_margin_computed_is_baked_except_for_the_benchmark_row`, asserting the new invariant instead (Benchmark row stays `NULL`, the other row gets baked)
- [x] Matrix Test Audit gap fix (step-03): the "Calibration regresses" matrix row had no automated test (subagent verified it manually via a monkeypatch during its own session, not committed). Added `test_margin_bake_failure_aborts_the_build_with_no_artifact_written` (`tools/build-rulesdb/tests/test_build.py`, stubs `_run_margin_bake` to raise, asserts `IngestError` + no artifact) and `RunAsync_ReportsNotPassed_WhenComputedLabelMissesThePrintedOneByMoreThanOneStep` (`tests/WFRP.Api.Tests/Rules/MarginBakeTests.cs`, forces a >1-step mismatch, asserts `BakeReport.Passed == false`)

**Acceptance Criteria:**
- Given a full `build.py` run against the current committed seed data, when it completes, then every non-Benchmark `StatBlock.SlaughterMarginComputed` is non-null, `SlaughterMarginPrinted` is unchanged, and the calibration pass rate is >=80% within one step.
- Given a hypothetical regression that drops the pass rate under 80%, when `build.py` runs, then it exits non-zero, no `rules.sqlite` is written or replaced, and the failure output names the pass rate and both null-model baselines.
- Given the rewritten `SlaughterMarginCalibrationTests`, when it runs, then it passes without calling `SlaughterMargin.RunMonteCarlo` or constructing an `IDieSource`.

## Spec Change Log

## Design Notes

Win rate `0.0` was chosen over a new sentinel/column for structural Impossible rows because `SlaughterMargin.MapToLabel(0.0)` already falls through every threshold to `"Impossible"` — any future reader of `SlaughterMarginComputed` gets the right label with no knowledge of the structural check.

`MarginBake` is a build tool, not a service: no DI container, no hosted service — `new RulesDbContext(...)` directly against the temp file, writable, with the same `UnrestrictedBooks` `IBookFilter` stub the existing test already defines.

~150 stat blocks x 10,000 duels is the accepted build cost (spine AD-8, story text) — parallelizing per stat block is allowed if build time becomes a nuisance, but it is not a correctness requirement.

## Verification

**Commands:**
- `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py` -- expected: exits 0, prints `wrote <path>`, every non-Benchmark `StatBlock.SlaughterMarginComputed` populated in the output sqlite
  - Measured (re-run independently, full rebuild against real committed seed data): 104 of 105 stat blocks baked (all but the one `Kind=Benchmark` row); every non-Benchmark row's `SlaughterMarginComputed` populated, `SlaughterMarginPrinted` byte-identical to input; structural-Impossible rows (Banshee, Ghost, Poltergeist, Spectre, Wraith) confirmed `0.0`. Full build (loader + bake) ~29s.
- `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~MarginBakeTests|FullyQualifiedName~SlaughterMarginCalibrationTests"` -- expected: rewritten calibration test passes; no regressions
  - Measured (re-run independently after the Matrix Test Audit fix below): 3/3 pass -- `SlaughterMarginCalibrationTests` (read-only) and both `MarginBakeTests` (bake/skip coverage + the new not-passed-on-mismatch case). The rest of `WFRP.Api.Tests` could not be run to completion in this environment -- Docker Desktop isn't available, so every `ApiFactory`/`PostgresFixture`-backed test fails on `DockerUnavailableException`, unrelated to this story (pre-existing environment gap, reproducible on `main` before this change).
  - `dotnet build WFRP.sln` re-run independently: 0 errors, same 1 pre-existing warning (`CS0618`, story 14, untouched).
  - `tools/build-rulesdb/tests/test_build.py` (`uv run --with jsonschema --with referencing --with pytest pytest ...`) re-run independently: **20/20 pass**, including the new `test_margin_bake_failure_aborts_the_build_with_no_artifact_written` added to close a Matrix Test Audit gap (the "Calibration regresses" row previously had no committed automated test -- only a manual, non-reproducible monkeypatch during the implementation session).

### Post-review patch pass

Three parallel reviews (blind hunter, edge-case hunter, verification-gap) ran against the diff since `baseline_commit`. Nine findings were classified `patch` and fixed; two pre-existing, out-of-scope findings were logged as `DW-66` (no CI workflow anywhere in this repo) and `DW-67` (`WithinOneStep` has no guard against an unrecognized label string) in `deferred-work.md`; the rest were rejected as noise or working-as-designed (the approved subprocess architecture itself, and a false-alarm null-check claim).

Patches applied: a vacuous-pass guard for zero graded rows; a try/catch + path validation in `Program.cs` for clean failure messages; a `timeout`/`FileNotFoundError`/encoding hardening pass on `build.py`'s subprocess call; de-duplication of `LabelOrder`/`ExpectedLabel`/`WithinOneStep` (now `internal` on `MarginBaker`, consumed by the calibration test via `InternalsVisibleTo`); a `Pooling=false` fix replacing the process-wide `ClearAllPools()` in `MarginBakeTests`; an added assertion that `SlaughterMarginPrinted` stays unchanged; named arguments on the `BakeReport` constructor call; and a new **real, unmocked** end-to-end regression test (`test_a_real_calibration_regression_aborts_the_build_via_the_actual_marginbake_subprocess`) that rigs a synthetic stat block's printed margin 5 steps from its true computed label and drives the actual `dotnet run` subprocess through to `build.py`'s `IngestError`.

Re-verified independently after the patch pass:
- `dotnet build WFRP.sln` -- 0 errors, **0 warnings** (the pre-existing `CS0618` warning is gone -- unrelated to this story, apparently resolved upstream between runs).
- `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~MarginBakeTests|FullyQualifiedName~SlaughterMarginCalibrationTests"` -- 3/3 pass.
- `uv run --with jsonschema --with referencing --with pytest pytest tools/build-rulesdb/tests/test_build.py -q` -- **21/21 pass**.

## Suggested Review Order

**Build-gate wiring (entry point)**

- The Python side of the seam: shells out to `MarginBake`, hardened against a hang/missing-`dotnet`/bad-encoding, raises `IngestError` on any nonzero exit before the atomic rename.
  [`build.py:95`](../../../../tools/build-rulesdb/build.py#L95)

**Bake + calibration engine**

- Core logic: bakes every non-Benchmark row, skips simulation for the structural magic-weapon caveat, grades the printed rows as the real gate.
  [`MarginBaker.cs:94`](../../../../tools/build-rulesdb/MarginBake/MarginBaker.cs#L94)

- Vacuous-pass guard added post-review: zero graded rows now fails loud instead of silently passing.
  [`MarginBaker.cs:141`](../../../../tools/build-rulesdb/MarginBake/MarginBaker.cs#L141)

- `LabelOrder`/`ExpectedLabel`/`WithinOneStep` promoted to `internal` so the calibration test reuses them instead of duplicating.
  [`MarginBaker.cs:54`](../../../../tools/build-rulesdb/MarginBake/MarginBaker.cs#L54)

**Process entry point**

- Thin `Main`: validates the path argument, wraps the bake in try/catch for a clean failure message, maps `BakeReport.Passed` to the process exit code build.py depends on.
  [`Program.cs:9`](../../../../tools/build-rulesdb/MarginBake/Program.cs#L9)

**Rewritten calibration test**

- Now read-only against the shipped artifact -- no `IDieSource`/`RunMonteCarlo`/`Combatant`, reuses `MarginBaker`'s grading helpers.
  [`SlaughterMarginCalibrationTests.cs:38`](../../../../tests/WFRP.Api.Tests/Rules/SlaughterMarginCalibrationTests.cs#L38)

**New focused tests**

- Bake/skip coverage: Benchmark stays null, a normal row bakes, a magic-weapon-caveat row bakes to `0.0` with no simulation, `SlaughterMarginPrinted` unchanged.
  [`MarginBakeTests.cs:33`](../../../../tests/WFRP.Api.Tests/Rules/MarginBakeTests.cs#L33)

- Calibration-failure coverage: a >1-step mismatch drives `BakeReport.Passed` to `false`.
  [`MarginBakeTests.cs:82`](../../../../tests/WFRP.Api.Tests/Rules/MarginBakeTests.cs#L82)

- The full real-subprocess regression path: rigs a printed margin 5 steps off, drives the actual `dotnet run` process through to `build.py`'s `IngestError` -- closes the verification-gap review's central finding.
  [`test_build.py:187`](../../../../tools/build-rulesdb/tests/test_build.py#L187)

- Rewritten story-8 invariant test: `SlaughterMarginComputed` is now baked except for the Benchmark row.
  [`test_build.py:144`](../../../../tools/build-rulesdb/tests/test_build.py#L144)

- Build-failure plumbing, verified via a stand-in for `_run_margin_bake`.
  [`test_build.py:168`](../../../../tools/build-rulesdb/tests/test_build.py#L168)

**Peripherals**

- New project wiring.
  [`MarginBake.csproj`](../../../../tools/build-rulesdb/MarginBake/MarginBake.csproj)

- Test project now references `MarginBake` to reuse its internals.
  [`WFRP.Api.Tests.csproj`](../../../../tests/WFRP.Api.Tests/WFRP.Api.Tests.csproj)

- Two new deferred-work entries from the review pass (no CI in this repo; an unguarded unrecognized-label comparison).
  [`deferred-work.md`](../../../../_bmad-output/implementation-artifacts/deferred-work.md)
- `dotnet build WFRP.sln` -- expected: 0 errors/0 warnings including the new `MarginBake` project
  - Measured: 0 errors. 1 warning (`CS0618` in `PostgresFixture.cs`, obsolete `PostgreSqlBuilder()` ctor) -- pre-existing, from story 14, untouched by this story.
