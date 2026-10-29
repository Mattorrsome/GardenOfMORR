# Reviewer Lens 2 — Adversarial divergence

**Lens brief:** attack the spine as an adversary. Construct two units one level down that each obey every AD to the letter yet still build incompatibly — clashing shared-data shapes, two owners of one entity, conflicting state-mutation paths. Every pair is a hole to close.

**Verdict:** FAIL AS DRAFTED — five compatible-but-incompatible pairs constructed, one of which is a direct conflict between two of the spine's own ADs. All five closed below.

---

## CRITICAL 1 — AD-4 and AD-5 contradict each other on a fresh rebuild

**The pair.** Two ingest runs, both obeying every AD.

- Run A: full corpus present. WFRPCore (rank 0) wins `hand-weapon`; NDM gets `ndm:hand-weapon`. Registry records both.
- Run B: a contributor clones, adds only NDM to a working corpus, runs the ingest. AD-5 says *never reassign* and the registry is authority. AD-4 says *core always wins*. With core's rows absent from this run, does NDM take the bare slug the registry has never issued?

AD-4 says precedence decides; AD-5 says the registry decides. On a partial corpus they answer differently, and neither AD defers to the other.

**Why it matters:** the resolution that loses produces an artifact where `hand-weapon` means NDM's weapon. Every character saved against the real artifact now silently resolves to the wrong weapon — the exact corruption AD-4 and AD-5 both exist to prevent, produced by obeying both.

**Closed:** AD-5 now states the registry is authoritative over precedence, and precedence applies **only when issuing a slug the registry has never seen**. Plus: the ingest fails if the corpus is missing a book the registry has assignments for — a partial-corpus run cannot produce a shippable artifact at all.

## CRITICAL 2 — Nothing owns the character-document wire shape

**The pair.** AD-6 gives the *seed* JSON a schema owned by neither language. The **character document** — the jsonb blob in Postgres, read by the C# writer and the TypeScript client — has no such owner.

- Unit A (C#) writes `insanities: [{ insanitySlug, gainedFrom }]`, per `data-model.md`.
- Unit B (client) reads `insanity: [...]`, having taken the field name from the `state.insanity` counter that sits two lines away in the same example.

Both obey every AD. AD-13 governs derived values; AD-12 governs the renderer; nothing governs the document's field names. The Zod convention validates the *response*, so this surfaces as a validation error at runtime rather than a build failure — and only on a character that has an insanity.

**Why it matters:** this is the same class of defect AD-6 was written for, one store over, on the data that is actually irreplaceable. Seed JSON regenerates; user characters do not.

**Closed:** AD-6 extended to cover the character and encounter documents. One schema per document version, committed, and the authority for both writer and reader — the migration chain's `v(n)` shapes are exactly the versioned schemas.

## HIGH 3 — Two plausible owners of choice-group resolution

**The pair.** A career's skill/talent/trapping lists are choice groups (`GroupIndex`). "Randomise all must produce a legal character — every choice group resolved to exactly one option."

- Unit A (`WFRP.Rules` generator) resolves groups during generation, using its injected die source.
- Unit B (NPC Maker UI) treats an unresolved group as a UI concern and resolves it by picking the first option when the user hits save.

Both obey AD-1, AD-2, AD-3 and AD-13 — resolution is not a derived value, so AD-13 is silent; it is not a rule refusal, so AD-3 is silent.

**Why it matters:** two different definitions of "legal character" in one codebase. Unit B's characters are not reproducible from a seed, breaking AD-2's replay guarantee for the one flow the spec calls the success signal.

**Closed:** new AD-16. Choice-group resolution happens **only** in the core, through the injected die source or an explicit caller-supplied selection. The client may present and collect a selection; it may never invent one, and "unresolved" is a legitimate persisted state (per the UX spine) rather than something to silently fill.

## HIGH 4 — Manifest counts versus tombstones

**The pair.** AD-7 asserts per-book expected record counts. AD-5 keeps retired content as tombstone rows.

- Unit A counts live rows. A book that retired two spells now reports 194 against a manifest of 196 — build fails on correct data.
- Unit B counts all rows including tombstones. A book that retired two spells and added two reports 196 — build passes while 4 rows changed identity.

Both obey both ADs. The ADs never say what a count counts.

**Closed:** AD-7 now specifies the manifest carries **live** counts and a separate retired count, both asserted. A retirement is therefore an intentional two-number manifest edit, visible in the diff — which is the point of committing the manifest at all.

## MEDIUM 5 — Enrichment arithmetic has two possible homes

**The pair.** A skill's `effectiveValue` (characteristic + mastery) is arithmetic over rules data.

- Unit A computes it in the API projection layer, since AD-12/CAP-3 make enrichment an API obligation.
- Unit B computes it in `WFRP.Rules`, since it is a derived game value and AD-13 sends derivations to the core.

Both defensible; the ADs point in different directions. The failure is mild — two implementations that agree today — but they drift the moment a talent modifies a skill, and then the stat block and the roll endpoint disagree about the same number.

**Closed:** AD-13 amended — every value with game meaning is computed in the core, *including* enrichment arithmetic. The API projection assembles and shapes; it never calculates. "Enrichment is an API-layer obligation" means the API is obliged to *return* it, not to *compute* it.

---

## Attempted and did not break

- **AD-10's two directions** (filter applied / exemption applied) — the single-resolver rule plus tests parameterised over every endpoint closes both. No pair constructed.
- **AD-8's build-time bake vs AD-9's read-only artifact** — no conflict: the bake happens before the artifact is sealed.
- **AD-11 reference validation** — two units cannot diverge; the rule names the check and the write boundary.
- **AD-14 absent characteristic** — the rule names the representation at every layer, leaving no room for a sentinel.
- **AD-15 one environment** — nothing to diverge on; it forecloses rather than permits.
