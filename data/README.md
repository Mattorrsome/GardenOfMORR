# `data/` — the committed contracts

Everything here is reviewed as a diff, not discovered at runtime.

| Directory | Owns | Governed by |
|---|---|---|
| `schema/` | JSON Schema 2020-12, one `$id` per file. `common.schema.json` owns every shared primitive; nothing redefines one. Plus one `<family>.seed.schema.json` per entity family, each a uniform `{ "family": …, "rows": [ … ] }` envelope with `additionalProperties: false` on every object and every named field required — optionality is a null on the wire, never an absent key. The four nested families (`career`, `creature_career`, `stat_block`, `random_table`) are still deferred. | AD-6, AD-7 |
| `slugs/` | `registry.json` — every slug ever issued, plus tombstones. Append-only, never reassigned; it outranks precedence. Retiring a slug **adds** a tombstone and keeps its assignment row, so a retired slug is in both arrays. | AD-4, AD-5 |
| `manifest/` | `manifest.json` — expected `live` + `retired` counts per book per family, both asserted and both reconciled against the registry: `live` is the assignments with no tombstone, `retired` the ones with one. | AD-7 |
| `seed/` | Generated, committed parser output — one `<family>.seed.json` per family, validated against its `schema/<family>.seed.schema.json` before writing. *(story 2+)* | AD-6 |
| `mappings/` | Hand-maintained lookups — hit-location table per creature. *(story 2+)* | — |

**No schema enumerates book codes.** Adding a sourcebook is a rank in `slugs/registry.json` plus a row in `manifest/manifest.json` — never a schema edit (AD-7, CAP-17).

Check it all — both, not either. The validator owns cross-file structure; the suite owns field-level behaviour, one accept and one reject per family:

```
uv run tools/contracts/validate_contracts.py
uv run --with pytest --with jsonschema --with referencing pytest
```
