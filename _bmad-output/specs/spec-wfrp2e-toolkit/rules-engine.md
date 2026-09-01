# Rules Engine

A standalone C# library, `WFRP.Rules`, with no ASP.NET dependency. **All rules logic lives here, once.**

## Why not in the frontend

A duplicated TypeScript engine drifts from the C# one, and the drift is silent. A GM clicking "roll" can afford a network round-trip. The frontend therefore mirrors only the handful of pure derivation formulas needed for live form feedback — SB/TB as the first digit of S/T, encumbrance sums, armour-point totals — each under ten lines, with C# remaining authoritative and validating on save.

---

## 1. Dice

| Notation | Meaning |
|---|---|
| `d100` / percentile | 1–100, read as `01`–`00` |
| `1d10` | 1–10 |
| `2d10+30` | characteristic generation |
| `+X%` / `-X%` | add/subtract the literal value to a characteristic |
| `+1d10%` | roll 1d10, add the result |

Every roll returns a **structured result** — dice shown, target, degrees of success/failure — never a bare number. Degrees: every full 10% below the target is one degree of success; every full 10% above is one degree of failure.

Unskilled use of a **Basic** skill tests **half the characteristic, rounded up**. **Advanced** skills cannot be attempted untrained.

## 2. Derived values

| Value | Formula |
|---|---|
| Strength Bonus | first digit of S |
| Toughness Bonus | first digit of T |
| Current characteristic | base + advances |
| Melee damage | evaluate `DamageFormula` (`SB`, `SB+1`, `SB-3`) with attacker's SB |
| Damage taken | `Damage − TB − AP(location)`, minimum 0 |
| Encumbrance limit | `S × 10`; Dwarfs `S × 20`; dray animals `S × 30` |
| Own encumbrance value | `(S + T) × 10` |
| Movement penalty | −1 per full 50 points over the limit |

## 3. Advancement

XP costs (Table 3-1, `Character Rules Summary.md:266`):

| Improvement | Cost |
|---|---|
| +5% to a Main Profile characteristic | 100 xp |
| +1 to a Secondary Profile characteristic | 100 xp |
| Buy a talent | 100 xp |
| Buy a skill | 100 xp |
| +10% skill mastery | 100 xp |
| Enter a new career | 100 xp |
| Switch to a non-exit basic career | 200 xp |
| **Special Training** — buy a skill or talent outside the current career | **200 xp** |

Validation the engine enforces:

- An advance may only be bought if the **current career's advance scheme** allows it and the scheme's cap for that stat is not exceeded.
- Skill mastery caps at **+20%** (taken three times).
- Career entry is legal if the target is in the current career's `CareerExit` set (100 xp), or is any basic career (200 xp).
- The **Free Advance** at creation is one +5% Main or +1 Secondary, and must be in the starting career's scheme.
- **Shallya's Mercy**: a poor Main Profile roll may be replaced with the racial average (`base + 11`). **Vampires do not get Shallya's Mercy.**
- **Special Training** is the one legal way out of the career scheme: a skill or talent the current career does not offer may be bought at 200 xp instead of 100. It requires in-story justification, so the engine permits it and flags the purchase rather than gating it.

## 3a. Tests, retests, Fear and Terror

Both Fear and Terror are **Will Power Test variants**, modifiable by Table 4-1: Test Difficulty.

| | Fear | Terror |
|---|---|---|
| Test | Will Power | Will Power |
| Success | overcome, no further effect | overcome, no further effect |
| Failure | **frightened** — cannot move, fight, dodge or take any action that round | **1 Insanity Point**, and **terrified** — must run at top speed until out of sight; if unable to run, curls up and counts as **helpless** |
| Retry | next round, same consequences, repeating until success or the source is removed | next round, same consequences, repeating until success or the source is removed or out of sight |

A creature's stat block states whether it causes Fear or Terror. Scenes may also cause either at GM discretion, and may award Insanity Points separately from a failed Terror Test.

**Retesting ("trying again").** Outside combat the GM picks per case from four options: retry freely (appropriate for Extended Tests); retry at a cumulative **−10%** per additional attempt (−10% on the second, −20% on the third, …); retry only when the situation changes; or no retry. In combat a retry is simply a new action with its own opportunity cost. The engine exposes the cumulative-penalty variant as a derivation; the choice stays the GM's.

## 3b. Insanity

**Gaining Insanity Points.**

- **1 IP per Critical Hit** suffered. The point remains after the injury heals.
- **1 IP per failed Terror Test.**
- **GM discretion** for a truly terrible event, resolved by a Will Power Test — success means none are gained, failure means the decided number are. The count is set as a flat number (1–6 typical), one per degree of failure, or a roll of `1d10/2` for most situations and `1d10` only for the direst.

**The breaking point.** At **6 or more IP** the character immediately makes a Will Power Test. Success: nothing happens now, and he tests again on the next IP gained. Failure: his mind snaps — he **loses 6 Insanity Points** and gains a disorder, chosen by the GM to fit events or rolled on `WFRPCore:9-1`.

**Curing insanity.**

- **Surgery** — requires the Heal Wounds skill and the Surgery talent. Takes `1d10` hours, then a Heal Wounds Test at a difficulty set by the goal (Table `9-2`: Challenging loses 1 IP, Hard loses `1d10` IP, Very Hard cures one disorder). **The patient is reduced to 0 Wounds by the procedure regardless of outcome.** A failed test rolls on Table `9-3`: Botched Surgery.
- **Drugs** — never cure, only suppress for one week. Requires Trade (Apothecary), `2d10` gc of ingredients and `1d10` hours; a **Very Hard (−30%)** Trade (Apothecary) Test. Failure rolls on Table `9-4`: Quack Medicine.
- **Magic** — the Shallyan *cure insanity* and *transmutation of the unstable mind*.

Several disorders carry their own live mechanics the engine must expose — Blasphemous Rage (`2d10` rounds at −10% WS/BS/Int/WP/Fel), The Fear (Will Power halved), Mandrake Man and Terrible Thirstings (addiction, per-6-month permanent losses), The Glorious Corruption and Host of Fiends (progressive, and both terminal in character loss), Wheel of Dread and Pleasure (alternating `1d10`-day states). Host of Fiends carries its own unnumbered daemon-aspect percentile table.

## 3c. Fate Points

**Spending.** A Fate Point may be expended whenever a character is about to die — in combat, from a trap or accident, from poison or disease — and instead of dying he survives, by a means the GM devises. It may also be spent to avoid being maimed by a Critical Effect. Guidance: in combat he survives but is not let off free (knocked unconscious, flung aside — not left at 0 Wounds ready to be killed again); with traps the hazard misses by a hair or he is struck and survives stunned; with poison and disease the effects stop just short of death and normal recovery begins. Spent Fate Points are lost permanently.

**Gaining.** Awarded alongside XP for staving off a genuinely great menace. **Characters may never buy Fate Points with Experience Points, under any circumstances.** NPCs normally have none; the GM may grant them to a recurring major antagonist.

This complements, and does not duplicate, the Fate and Fortune Points section in `Combat.md`, which defines **Fortune Points** as the daily renewable pool.

## 4. Combat resolution

**Combat is played manually by the GM.** The application does not run combat: it tracks state and rolls dice on request. The full resolution sequence is nonetheless implemented in `WFRP.Rules`, because the slaughter-margin simulator must fight ten thousand duels with no human in the loop, and because the roll endpoints must produce book-correct results.

From `Combat.md`:

1. **To hit** — d100 vs. WS (melee) or BS (ranged), modified by Table 6-2 difficulty.
2. **Hit location** — **reverse the digits of the attack roll** (37 → 73) and read Table AP-1, or the creature's assigned table. This is **not a separate roll**, and getting it wrong changes the damage distribution — the simulator and `/api/roll` must both do it.
3. **Damage** — `1d10 + weapon Damage rating`.
4. **Ulric's Fury** — a damage die of 10 triggers a second to-hit roll at the same modifiers; on success add another 1d10, and repeat while the die reads 10. **Unbounded**, and it is what makes low-level characters lethal; the simulator must model it.
5. **Reduction** — subtract Toughness Bonus + Armour Points at the hit location, minimum 0.
6. **Critical Hit** — when damage exceeds remaining Wounds. Wounds floor at 0, never negative. `CriticalValue` = leftover damage, capped 1–10. Roll d100 on Table 6-3 under that column for an effect number 1–10, then read the location table (6-4 Arm, 6-5 Leg, 6-6 Head, 6-7 Body, AP-7 Wing).
7. **Sudden Death** (optional, and the simulator's default) — ignore the effect: 1–5 nothing, 6–10 dead; any Critical Value ≥ +5 is death regardless of the roll.

Other rules the engine knows because they change outcomes:

- Unarmed is `SB-4` and **armour counts double** against it.
- Parry and dodge are each **once per round** and cannot both apply to one attack; neither applies to ranged attacks.
- A **helpless** target is hit automatically and takes an extra 1d10.

Wound state — Lightly Wounded, Heavily Wounded, Stunned, Helpless — is **derived, not stored**.

## 5. Slaughter Margin — computed

`Bestiary Creature Descriptions.md:2604` defines it exactly: a straight one-on-one fight between the creature and **Johann Schmidt**, an average Imperial soldier with good equipment at half the Soldier career's advances. Nothing else counts — no ambush, luck, magic, or Fate. Johann's full stat block (characteristics, skills, talents, armour points, weapons) is printed at line ~2640 and is ingested as a `Kind = Benchmark` stat block.

**Algorithm.** Monte Carlo the duel using the combat engine — 10,000 iterations, alternating rounds, WS tests, parry/dodge, hit location, damage vs. TB + AP, criticals, death. Record soldier win rate and median rounds to resolution. Map onto the eight labels using the book's own prose as the target:

| Label | Target signature |
|---|---|
| Very Easy | soldier wins almost always, 1–2 rounds, near-zero wounds lost |
| Easy | soldier wins almost always in a few rounds, trivial damage |
| Routine | soldier clearly favoured, loses some wounds, longer fight |
| Average | win rate near 50% |
| Challenging | creature favoured; soldier can still win, painfully |
| Hard | creature wins most of the time within a few rounds |
| Very Hard | soldier win rate around 0.1% |
| Impossible | soldier cannot damage the creature at all (e.g. Ethereal without a magic weapon) |

**`Impossible` is detected structurally, not statistically:** if the soldier's best available attack cannot reduce the creature's wounds under any roll, the result is `Impossible` regardless of simulation.

**Acceptance criterion.** 85 stat blocks in the corpus already carry a printed margin. The mapping is accepted only if it reproduces the printed label **within one difficulty step for at least 80% of them**. If it does not, the thresholds are wrong and must be retuned — this is a unit test, not a judgement call.

`SlaughterMarginPrinted` is **never overwritten**. The UI shows the printed value where one exists and the computed value always, side by side, with the computed one clearly labelled an estimate. Computed margins are the only option for user-built NPCs, which is the actual use case.

## 6. Randomisation

Full random generation per `WFRPCore`, each step individually overridable:

1. **Sex** — new table: `01-50` male, `51-00` female.
2. **Race** — new table: `01-70` Human, `71-80` Halfling, `81-95` Dwarf, `96-00` Wood Elf.
3. **Characteristics** — Table 2-1 by race (`2d10 + racial base`); Shallya's Mercy available.
4. **Wounds** — Table 2-2, 1d10 by race. **Fate Points** — Table 2-3, 1d10 by race.
5. **Random talents** — Table 2-4 (Humans two, Halflings one; Dwarfs and Elves none).
6. **Racial skills and talents** — fixed per race.
7. **Starting career** — Table 2-5, d100 by race; optionally roll twice and choose.
8. **Career skills/talents/trappings** — resolve each choice group, randomly or by prompt.
9. **Free Advance.**

`Wood Elf` is a **display label** that resolves to `elf` for characteristic generation and starting-career rolls — Tables 2-1 and 2-5 only know `Elf`.

For NPCs the generator additionally accepts a target number of career advances and spends them against the career scheme automatically.

**Vampires** (`NDM`, toggled) follow their own path: `NDM:7-1` for type, `NDM:7-2` for characteristics (**no Shallya's Mercy**), `NDM:7-4` for Blood Gifts, plus weaknesses, and the customisation method that overlays the vampire template onto an already-generated living NPC.
