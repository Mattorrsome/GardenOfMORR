# Natural weapons as their own weapons — design

Date: 2026-11-02. Status: draft, awaiting approval.

## Intent

A stat block's `Weapons:` line prints a Hand Weapon only when it says so — `Hand Weapon`, `Hand Weapon (Club)`, `Hand Weapon (Sword)`. A bare body part (`Claws`, `Teeth`, `Horns`) is a different thing: a natural weapon. Today the importer folds every natural weapon into `hand-weapon` with the body part as a `note` (decision DW-22, from the Natural Weapons talent's "counts as being armed with a hand weapon"). That makes the bestiary read `Hand Weapon (Claws)`, which the book never prints. It also stores a printed damage override inside the note: `Hand Weapon (Horns (SB-1 Damage))` then shows `Dmg 1d10+SB`, which contradicts the creature's real damage.

The user's ruling (2026-11-02) reverses DW-22. A natural weapon is its own named weapon. "Hand Weapon" stays only where the book prints it.

## Rules (user-confirmed)

- A natural weapon does **SB** damage (hand-weapon damage) unless the stat block prints otherwise.
- A natural weapon **can never be used to parry**, with or without the Natural Weapons talent (`Sources/Character Rules Summary.md:614`). A body-part weapon is natural whether or not the creature has the talent. Dragon, Bestigor, Gor and Minotaur have no talent in the data, but their claws, teeth, tail, wings and horns are still natural. Bestigor and Minotaur still parry with their hand weapons; a Dragon cannot parry at all.
- It is **not an unarmed attack**: armour does not count double.
- `Unarmed` and `Fists` follow the ordinary unarmed rules — **SB-4**, armour counts double (`Combat.md:183-186`, `Equipment.md:201`) — unless the creature has the Natural Weapons talent. With the talent they are natural weapons like any other (SB, no parry).
- A printed damage override belongs to that creature only. Bestigor's `Horns (SB Damage)` and the SB-1 horns of three other creatures share one `Horns` weapon. Each stat block's reference carries its own damage.

## Goals

1. Every natural weapon name the bestiary prints (`claws`, `teeth`, `fangs`, `horns`, `huge-horns`, `hooves`, `beak`, `tusks`, `mandibles`, `wings`, `tail`, `pincer-hand`, `decaying-limbs`, `various-natural-weapons`, `mighty-fists`, plus `fists`/`unarmed` as above) resolves to its own weapon catalog row, named as printed (`Claws`, `Horns`).
2. A stat block's weapon reference can carry an optional damage override, parsed from the printed `(… Damage)` parenthetical. The reference's effective damage is override ?? catalog damage, everywhere: API response, bestiary display and combat.
3. Combat (`Combatant.ForDuel`, the Slaughter Margin bake, `POST /api/slaughter-margin`, and the encounter roll endpoints that use a stat block's weapons) honours both the override and "natural weapons cannot parry".
4. The bestiary reads `Weapons: Claws (Dmg 1d10+SB), Horns (Dmg 1d10+SB-1), Hand Weapon (Club) (Dmg 1d10+SB)`.

## Non-goals

- The Natural Weapons talent on a player character or NPC built in the Character Builder / NPC Maker. Only bestiary stat blocks change.
- Weapon qualities on natural weapons. None are printed.
- Pricing, encumbrance or availability. Natural weapons are unpriced, the same as the existing hand-authored `Choppa`/`Wight Blade`/`Horn` rows.

## Anti-goals

- A natural weapon must never show as `Hand Weapon (…)` anywhere.
- No damage value may live inside a `note` string. If it is printed, it is parsed into the override; if it can't be parsed, the ingest fails loudly rather than guess.
- The client does not compute effective damage (AD-13). The API returns it.

## Decided shape

- **Catalog rows.** Hand-authored in `tools/ingest/parsers/equipment.py`, alongside `build_hand_authored_weapons` (same unpriced shape, `class: Melee`, `damageFormula: SB`, `sourceBook: OWB`). The existing Unicorn `Horn` row stays as is and gains the natural flag. `Horn` and `Horns` stay separate names, because the book prints both.
- **Natural flag.** A new boolean on the weapon row (seed, `rules.sqlite`, `Weapon` entity): true for natural weapons, false for every existing row. `ForDuel`'s weapon input gains it, and `CanParry` becomes "carries a melee weapon that is not natural". The parry rule lives in `WFRP.Rules`; the flag only describes the weapon.
- **Damage override.** A new nullable `damageFormula` on a stat block's weapon reference (seed `statBlock.weapons[][]`, `StatBlockWeapon` entity). `StatBlockWeaponDto.damageFormula` returns override ?? catalog.
- **Fists / Unarmed.** Resolved at ingest per stat block: with the Natural Weapons talent → the natural `Fists` row; without it → an `Unarmed` catalog row (SB-4, cannot parry). *Claude's call:* the `Unarmed` row stores `SB-4` for display, plus a flag marking it unarmed. Where weapons are projected into `WFRP.Rules` (`ForDuel`, the attack roll), an unarmed-flagged weapon becomes a null `DamageFormula`, which is the engine's existing unarmed path (SB-4, armour doubled, `AttackResolution.cs:98`). The encounter roll panel already offers its own null "Unarmed" option (`RollPanel.tsx:118`), so it drops a stat block's unarmed-flagged weapon instead of listing "Unarmed" twice.
- **Where "cannot parry" applies.** *Claude's call:* only the duel engine models parry today (`ForDuel`, the Slaughter Margin bake, `POST /api/slaughter-margin`). The encounter runner has no parry action, so for encounters only the damage override matters. No new parry UI.
- **Character weapons.** *Claude's call:* character sheets also feed `ForDuel` (`SlaughterMarginEndpoints.cs:73`). Their weapons pass can-parry = true and are not unarmed; the character DTO contract is unchanged.
- **Display.** Already handled by the web stat block: a weapon with no qualities is a plain name with `Dmg 1d10+X` inline. Notes still name the specific item of a generic weapon (`Hand Weapon (Club)`), and natural weapons no longer produce notes.

## Constraints

- AD-1/AD-13: damage evaluation and parry eligibility live in `WFRP.Rules`. Entities and DTOs carry data only.
- The seed files are generated by `tools/ingest`. Change the parser and regenerate, never hand-edit the seed. **`data/seed/stat_block.seed.json` has an uncommitted user edit right now:** a `faction` typo fix, "Chaose" → "Chaos". It mirrors an uncommitted fix in `Sources/Bestiary Creature Descriptions.md`, so regenerating should reproduce it. The builder must check that it does, and must not commit the user's other uncommitted files.
- The Slaughter Margin build gate (≥80% within one step) must still pass. Losing parry on claw-only creatures will move some margins. If the gate fails, report the misses. Don't tune around them.
- Seed JSON schemas (`tools/contracts`) change with the data. Schema tests stay green.

## Left to the builder

- Exact name of the flag (`canParry`, `natural`) and the override field.
- Whether the `Unarmed` row is hand-authored or un-deferred from `Equipment.md`'s table.
- Test placement, following each layer's existing tests: ingest pytest, contracts, build-rulesdb, API xUnit, Rules xUnit, Vitest.
- Recording the DW-22 reversal in `docs/implementation-artifacts/deferred-work.md`.
