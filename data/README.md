# `data/` — the committed contracts

Everything here is reviewed as a diff, not discovered at runtime.

| Directory | Owns | Governed by |
|---|---|---|
| `schema/` | JSON Schema 2020-12, one `$id` per file. `common.schema.json` owns every shared primitive; nothing redefines one. | AD-6 |
| `slugs/` | `registry.json` — every slug ever issued, plus tombstones. Append-only, never reassigned; it outranks precedence. Retiring a slug **adds** a tombstone and keeps its assignment row, so a retired slug is in both arrays. | AD-4, AD-5 |
| `manifest/` | `manifest.json` — expected `live` + `retired` counts per book per family, both asserted and both reconciled against the registry: `live` is the assignments with no tombstone, `retired` the ones with one. | AD-7 |
| `seed/` | Generated, committed parser output, validated against `schema/` before writing. *(story 2+)* | AD-6 |
| `mappings/` | Hand-maintained lookups — hit-location table per creature. *(story 2+)* | — |

**No schema enumerates book codes.** Adding a sourcebook is a rank in `slugs/registry.json` plus a row in `manifest/manifest.json` — never a schema edit (AD-7, CAP-17).

Check it all: `uv run --with jsonschema tools/contracts/validate_contracts.py`
