# Encounter turn order

Keep combatants identifiable throughout play and make wounds readable across encounters. Scope covers the encounter runner and saved encounter labels. Leave combat rules, historical log text and other December feedback unchanged.

## Approaches

The user chose a persistent counter per name. Counting from surviving labels needs less storage but reuses the highest number after removal. The user also chose to convert existing duplicate groups so returning encounters use the same format as new ones. Keeping legacy letters avoids ambiguous conversions but mixes formats.

## Agreed behavior

- A lone Goblin starts unnumbered. Adding a second changes the first to Goblin #1 and adds Goblin #2. Batch additions use the same sequence. Removing any member leaves surviving labels intact. After #3, the next addition is #4 even after removal and reload.
- Convert existing groups such as Goblin A and Goblin B to Goblin #1 and Goblin #2. Keep IDs, references, initiative order, active turn, notes, wounds and existing logs intact.
- Scale the wound track from 30% of available width at five or fewer maximum wounds to 100% at 55 or more, linearly between. At 30 wounds the track spans 65%. Fill shows current divided by maximum, empty at zero maximum. Keep numeric wounds visible. Reserve consistent space for numbers so the track stays readable across encounters.
- Reserve at least four rows in turn order. Both Add entry and Add combatants span its width. Right-align remove controls with a small inset. Drop the manual badge. Italicize only the event name, keeping remove controls and confirmation text upright. Preserve accessible names, keyboard interaction and existing add flows.

## Proposed implementation and edge cases

Use the existing API add path and encounter migration chain. Add encounter.v3.schema.json because v2 is frozen. Keep v1 and v2 readable. Store the highest issued number per exact trimmed base name and retain each combatant's base name separately from its display label. Exclude manual events. Preserve counters even when a group empties. Validate and preserve server-issued numbering through full-document saves and concurrent edits. Update the web response schema so round trips retain these fields.

On v2 upgrade, recognize groups by a shared base with at least two matching non-manual entries. A bare name takes position 1, A through Z map to 1 through 26, and legacy numeric suffixes from 27 retain their values. Preserve gaps. Resolve duplicate positions in stored order using fresh numbers above the group maximum. Leave isolated suffixes alone. A custom pair like Team A and Team B may be converted. Deleted legacy numbers cannot be recovered from surviving labels. Keep migration deterministic and never overwrite a save on validation failure.

## Verification

Cover old and new documents, mixed bare and lettered groups, manual events, batch and later additions, highest-number removal, empty groups, reload, conflicting saves and unchanged logs. Check wound track endpoints, midpoint, partial fill and zero maximum. Check four-row spacing, both button widths, upright confirmation text, keyboard access and axe at narrow and wide widths. Verify Smelly Swamp with the test user when available. The approved mockup used sample data.
