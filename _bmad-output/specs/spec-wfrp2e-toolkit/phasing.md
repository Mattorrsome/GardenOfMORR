# Delivery Phasing

Four sections, delivered in order of value. The NPC Maker comes first by explicit user priority.

| Phase | Deliverable | Capabilities | Blocked by |
|---|---|---|---|
| **0** | Ingest pipeline, `rules.sqlite`, read-only rules API, book filter, bestiary/career browse UI, auth | CAP-1, CAP-2, CAP-3, CAP-4, CAP-16, CAP-17 | — |
| **1** | **NPC Maker** — all four entry paths, vampire toggle, full randomisation, XP-advance tracking, enriched display | CAP-5, CAP-6, CAP-7, CAP-9 | 0 |
| **1b** | Slaughter-margin calculator, full fidelity + calibration test | CAP-15 | combat engine |
| **2** | Character Builder + Markdown/PDF export, insanity and injury tracking | CAP-8, CAP-10, CAP-11 | 1 |
| **3** | Career Viewer + graph | CAP-12 | 0 |
| **4** | Encounter Runner — tracker + dice roller, GM adjudicates | CAP-13, CAP-14 | 1 |

CAP-18 (book-faithful presentation, print) is cross-cutting: the token system and stat-block renderer land in phase 0 alongside the browse UI, and the print stylesheet ships with the first section that produces a printable stat block.

**Phase 0 is larger than it looks and is where the project succeeds or fails.** Everything downstream is a view over its data model.

All four sections are unblocked on content. The Chapter IX gap is now closed too, which grows CAP-10 in phase 2 (Fear and Terror tests, Insanity Point acquisition, the 6-IP breaking point and the cure paths, rather than IP counting alone) and adds the Special Training branch to CAP-9 in phase 1. The slaughter-margin simulation runs at full fidelity — criticals, Ulric's Fury, Sudden Death. See `ingestion.md` §3.

CAP-16 in phase 0 gains the allowlist check alongside OAuth; it is a single gate in the sign-in path, not a subsystem.
