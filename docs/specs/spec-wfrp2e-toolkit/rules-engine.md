# Rules Engine

A standalone C# library, `WFRP.Rules`, with no ASP.NET dependency. **All rules logic lives here, once.**

**Functional core, imperative shell.** Pure functions over immutable values: no IO, no clock, no ambient randomness, no framework reference. `Advance(character, purchase) → Result<Character>`, not `character.Advance(purchase)`. Three rules follow, and `ARCHITECTURE-SPINE.md` binds them:

- **Randomness and time are injected parameters.** No `Random.Shared`, no `DateTime.Now`. Every function needing a die takes a die source. Every simulation records its seed, so a failed calibration is replayable.
- **Rule refusals are returned values, not exceptions.** An out-of-scheme advance, an over-cap mastery, an illegal career entry, a test against an absent characteristic — each returns a failure carrying the rule text the UI shows verbatim. Exceptions are for programmer error.
- **Every game-meaningful value is computed here**, enrichment arithmetic included. The API is obliged to *return* enrichment, not to *compute* it.

The simulator is why: 10,000 duels with no human in the loop cannot touch a database or a clock, and once that holds for combat it holds for everything, because the roll endpoints share the code.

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
| Starting characteristic | base (the roll) + Starting Profile talent bonuses |
| Current characteristic | starting + advances |
| Melee damage | evaluate `DamageFormula` (`SB`, `SB+1`, `SB-3`) with attacker's SB |
| Damage taken | `Damage − TB − AP(location)`, minimum 0 |
| Encumbrance limit | `S × 10`; Dwarfs `S × 20`; dray animals `S × 30` |
| Own encumbrance value | `(S + T) × 10` |
| Movement penalty | −1 per full 50 points over the limit |

**Starting Profile talents (2026-11-17).** Ten talents say "modify your starting profile to reflect this bonus": Coolheaded WP +5, Fleet Footed M +1, Hardy W +1, Lightning Reflexes Ag +5, Marksman BS +5, Savvy Int +5, Suave Fel +5, Very Resilient T +5, Very Strong S +5, Warrior Born WS +5. `WFRP.Rules.Derived.StartingProfile` adds them to the rolled `baseCharacteristics` at read time — **computed, never stored**, so the roll stays what it was (Shallya's Mercy reads it) and losing the talent loses the bonus. Each talent counts once however many times it is held. A talent that came with a bestiary entry (`statblock:` source) adds nothing: the entry's printed profile already includes it. Because advances are measured above the Starting Profile, the bonus does not use scheme headroom. Every profile reader goes through it — the saved stat block (combat, print, exports), insanity tests, the wounds bound on write, and both generators' draft `current`.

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

- **Advances are measured against the Starting Profile, and career schemes do not stack.** A scheme value is not a per-career allowance; it is the **maximum total advance above the Starting Profile currently available to you**. For each characteristic the engine computes `advance = current − starting` — which story 14 stores directly — and permits a purchase only while `advance + step ≤ currentCareer.scheme[characteristic]` (`step` is +5% Main, +1 Secondary). A dash in the scheme is 0 and permits nothing.

  Worked through, because the wrong model is the intuitive one:

  | Order | Career scheme | Buyable | Running total |
  |---|---|---|---|
  | First career | WS **+10%** | two +5% | **+10%** |
  | Then | WS **+5%** | **nothing** — already at +10%, above that career's ceiling | +10% |
  | *Reversed:* first | WS **+5%** | one +5% | +5% |
  | Then | WS **+10%** | one more +5% | **+10%** |

  Either order lands on +10%, never +15%. **Reaching +15% requires entering a career whose scheme offers WS +15% or more** — there is no route to it by collecting several smaller schemes.

  Entering a career whose scheme value is **below** the advance already taken removes and refunds nothing. It simply offers nothing for that characteristic.

  The **Free Advance** at creation is an advance above the Starting Profile like any other, so it consumes scheme headroom in the starting career.

- **Scheme headroom never resets.** Re-entering a career previously held offers exactly what it offered before, which the character has already taken — so career-cycling farms nothing. There is no per-career budget to reset; the ceiling is a function of the Starting Profile and the current career alone. `careerHistory[].advancesTaken` is **provenance and history, not a validation input** — legality needs only the total advance and the current career's scheme.

- A refusal names the ceiling it hit, verbatim for the UI: *"Outlaw's advance scheme allows WS +10% above your Starting Profile, and you have already taken +10%."*
- Skill mastery caps at **+20%** (taken three times).
- **Career entry has three branches, and the third is a refusal.** A two-branch validator that prices everything non-exit at 200 xp permits Rat Catcher → Wizard Lord and deletes the career tree:

  | Target | Cost |
  |---|---|
  | In the current career's `CareerExit` set | 100 xp |
  | A **basic** career, not an exit | 200 xp, flagged for **GM approval** |
  | An **advanced** career, not an exit | **refused** — return the rule text |

  The 200 xp escape hatch says *Basic Career* in its own text, and advanced careers *"must be earned through play by progressing from Basic Careers"*. Two independent lines, same conclusion: this is not a missing price, it is a missing refusal. The GM-approval flag gets the same treatment as **Special Training** — permitted and marked, not gated.

- **Trappings are an entry precondition** on both legal branches: *"Before a character can enter a new career, they must collect all the equipment (trappings) required by that profession."* Flagged, not blocked, per the app-offers posture.
- **Scheme completion is advice and is NOT enforced.** *"When a character has completed all characteristic advances in their current scheme … it is time to move to a new profession"* reads like a precondition and is not one.
- The **Free Advance** at creation is one +5% Main or +1 Secondary, and must be in the starting career's scheme.
- **Shallya's Mercy**: a poor Main Profile roll may be replaced with the racial average (`base + 11`). **Vampires do not get Shallya's Mercy.** **It applies exactly once per character** — one Main Profile characteristic, the player's choice, at generation only. Not once per characteristic, not once per re-roll of a stat. Unbounded application would flatten every randomised character to the racial average and delete the reason to roll at all. A fresh generation gets a fresh single use; a character that has been saved has spent or forgone it permanently, and no advance ever re-opens it.
- **"Poor" is not a threshold — it is whatever the replacement improves.** The corpus names no number, and none is needed: replacing with `base + 11` is only an increase when the `2d10` rolled below 11, so the engine offers Shallya's Mercy only on Main Profile characteristics where it would raise the value. Offering it on a roll of 11 or more would be offering a downgrade. **Main Profile only** — the Secondary Profile's Wounds and Fate Points come off `1d10` charts and are out of scope.
- **Special Training** is the one legal way out of the career scheme: a skill or talent the current career does not offer may be bought at 200 xp instead of 100. It requires in-story justification, so the engine permits it and flags the purchase rather than gating it.

## 3a. Tests, retests, Fear and Terror

Both Fear and Terror are **Will Power Test variants**, modifiable by Table 4-1: Test Difficulty.

| | Fear | Terror |
|---|---|---|
| Test | Will Power | Will Power |
| Success | overcome, no further effect | overcome, no further effect |
| Failure | **frightened** — cannot move, fight, dodge or take any action that round | **1 Insanity Point**, and **terrified** — must run at top speed until out of sight; if unable to run, curls up and counts as **helpless** |
| Retry | next round, **may** retest, same consequences, repeating until success or the source is removed | next round, **may** retest, same consequences — **including another 1 Insanity Point on each failure** — repeating until success or the source is removed or out of sight |

**A failed Terror retry costs another Insanity Point.** A retry *is* a Terror Test, and the IP rule reads "1 Insanity Point **each time** the character fails a Terror Test"; "same consequences" carries the IP the same way it carries the terrified state. Two things bound the spiral and both must be implemented, not just noted: the retest is **`may`, never `must`** — the engine *offers* it each round and declining costs nothing but staying terrified — and the loop terminates on **out of sight**, which a character running at top speed reaches in a round or two. Six consecutive failures from one source is therefore only reachable by a character who cannot flee, and that character already counts as **helpless**.

A creature's stat block states whether it causes Fear or Terror. Scenes may also cause either at GM discretion, and may award Insanity Points separately from a failed Terror Test.

**Retesting ("trying again").** Outside combat the GM picks per case from four options: retry freely (appropriate for Extended Tests); retry at a cumulative **−10%** per additional attempt (−10% on the second, −20% on the third, …); retry only when the situation changes; or no retry. In combat a retry is simply a new action with its own opportunity cost. The engine exposes the cumulative-penalty variant as a derivation; the choice stays the GM's.

## 3b. Insanity

**Gaining Insanity Points.**

- **1 IP per Critical Hit** suffered. The point remains after the injury heals.
- **1 IP per failed Terror Test.**
- **GM discretion** for a truly terrible event, resolved by a Will Power Test — success means none are gained, failure means the decided number are. The count is set as a flat number (1–6 typical), one per degree of failure, or a roll of `1d10/2` for most situations and `1d10` only for the direst.

**The breaking point.** At **6 or more IP** the character immediately makes a Will Power Test. Success: nothing happens now, and he tests again on the next IP gained. Failure: his mind snaps — he **loses 6 Insanity Points** and gains a disorder, chosen by the GM to fit events or rolled on `WFRPCore:9-1`.

**The trigger is a gain event, not a state.** The heading rule reads "**Reaching** 6+" — an event verb — and the success branch fixes the cadence outright: "he must test again the next time he **gains another IP**." **Both branches run on that clock.** The engine offers a breaking-point test when, and only when, an IP *gain* leaves the total at 6 or more. It offers nothing on downward movement (a cure, or a disorder that consumes 6 IP), and it raises no standing offer for a character parked at 6+.

Two consequences, both intended:

- **Failing at 12 IP deducts 6, leaves 6, and stops there.** No immediate re-test. The next gain to 7 arms the next offer. The alternative — re-testing while still at 6+ — lets one gain event cascade a character at 30 IP down to 0 while shedding five disorders in a single round, which no printed rule describes.
- **A character sitting at 6+ who never gains another IP is never tested again.** This is correct, not a gap. IP is a ratchet armed by the next gain.

**The offers nest.** A failed Terror retry grants 1 IP; if that gain lands the total at 6 or more it arms a breaking-point offer **in the same round**, whose failure costs 6 IP and a disorder while the character is *still terrified* and still facing a retry offer next round. The engine must carry a nested offer, not assume one offer per round.

**Disorders override the breaking point; it is not one uniform loop.** The engine needs a `hasDisorder` predicate and per-disorder outcome overrides:

- **The Glorious Corruption** and **Host of Fiends** are available only to a character with 6+ IP **who has not yet gained a disorder**, and each **consumes the 6 IP through its own path**, bypassing the breaking-point test entirely.
- **Heart of Despair** replaces the next outcome: on gaining another 6 IP its holder tests Will Power **or becomes fixated on suicide instead of gaining a new disorder**.

**IP is not monotonic.** It falls through surgery (−1 or −`1d10`), through the two disorders above, and through magic, then climbs again and re-arms the ratchet. Nothing may assume it only rises.

**Curing insanity.**

- **Surgery** — requires the Heal Wounds skill and the Surgery talent. Takes `1d10` hours, then a Heal Wounds Test at a difficulty set by the goal (Table `9-2`: Challenging loses 1 IP, Hard loses `1d10` IP, Very Hard cures one disorder). **The patient is reduced to 0 Wounds by the procedure regardless of outcome.** A failed test rolls on Table `9-3`: Botched Surgery.
- **Drugs** — never cure, only suppress for one week. Requires Trade (Apothecary), `2d10` gc of ingredients and `1d10` hours; a **Very Hard (−30%)** Trade (Apothecary) Test. Failure rolls on Table `9-4`: Quack Medicine.
- **Magic** — the Shallyan *cure insanity* and *transmutation of the unstable mind*.

Several disorders carry their own live mechanics the engine must expose — Blasphemous Rage (`2d10` rounds at −10% WS/BS/Int/WP/Fel), The Fear (Will Power halved), Mandrake Man and Terrible Thirstings (addiction, per-6-month permanent losses), The Glorious Corruption and Host of Fiends (progressive, and both terminal in character loss), Wheel of Dread and Pleasure (alternating `1d10`-day states). Host of Fiends carries its own unnumbered daemon-aspect percentile table.

## 3c. Fate Points

**Spending.** A Fate Point may be expended whenever a character is about to die — in combat, from a trap or accident, from poison or disease — and instead of dying he survives, by a means the GM devises. It may also be spent to avoid being maimed by a Critical Effect. Guidance: in combat he survives but is not let off free (knocked unconscious, flung aside — not left at 0 Wounds ready to be killed again); with traps the hazard misses by a hair or he is struck and survives stunned; with poison and disease the effects stop just short of death and normal recovery begins. Spent Fate Points are lost permanently.

**Gaining.** Awarded alongside XP for staving off a genuinely great menace. **Characters may never buy Fate Points with Experience Points, under any circumstances.** NPCs normally have none; the GM may grant them to a recurring major antagonist.

This complements, and does not duplicate, the Fate and Fortune Points section in `Combat.md`, which defines **Fortune Points** as the daily renewable pool.

**Fortune is tracked state, and it is the only true max/current pair on the sheet.** A character may spend a number of Fortune Points each day equal to his Fate Points characteristic, **recalculated at the start of each day** — so the maximum is `state.fate`, which itself moves as Fate is spent or awarded. It is stored as `state.fortune` (`data-model.md` §2.2). The four spends are: re-roll one failed Characteristic or Skill Test (at most one per Extended Test); an extra parry or dodge beyond the normal one per round; an extra `1d10` on Initiative (`2d10` added to Agility); an extra half action on your turn. Three of the four are in-combat, so the encounter runner both reads and writes this field.

## 4. Combat resolution

**Combat is played manually by the GM.** The application does not run combat: it tracks state and rolls dice on request. The full resolution sequence is nonetheless implemented in `WFRP.Rules`, because the slaughter-margin simulator must fight ten thousand duels with no human in the loop, and because the roll endpoints must produce book-correct results.

From `Combat.md`:

1. **To hit** — d100 vs. WS (melee) or BS (ranged), modified by Table 6-2 difficulty.
2. **Hit location** — **pad the attack roll to two digits, then reverse the pair**, and read Table AP-1 or the creature's assigned table. This is **not a separate roll**, and getting it wrong changes the damage distribution — the simulator and `/api/roll` must both do it.

   | Roll | Displayed | Reversed | Location |
   |---|---|---|---|
   | 5 | `05` | `50` | 50 |
   | 37 | `37` | `73` | 73 |
   | 100 | `100` | — | **01** |

   Padding is what makes this correct: a single-digit roll must **not** keep its own value, or every roll of 01–09 lands in AP-1's low band and nine percent of all attacks are head hits. A roll of **100 gives location 01** — a deliberate special case. Location value 100 is therefore unreachable, which is harmless: it sits inside the legs band that many other rolls reach.

   Two band frequencies move as a result: **Head 16%** (roll 100 lands there) and **Left Leg 9%** (location 00 unreachable), against printed widths of 15% and 10%. The distribution test asserts **16/20/20/25/10/9**, not the printed widths — `verification.md` §2 carries the fixture and the reasoning.

   **Display is separate from the reversal.** Every roll renders padded to two digits (`05`), and a dice reading of `00` renders as `100`.
3. **Damage** — `1d10 + weapon Damage rating`.
4. **Ulric's Fury** — a damage die of 10 triggers a second to-hit roll at the same modifiers; on success add another 1d10, and repeat while the die reads 10. **Unbounded**, and it is what makes low-level characters lethal; the simulator must model it.
5. **Reduction** — subtract Toughness Bonus + Armour Points at the hit location, minimum 0.
6. **Critical Hit** — when damage **strictly exceeds** remaining Wounds. Wounds floor at 0, never negative. `CriticalValue` = leftover damage, capped 1–10, and is therefore always at least 1. Roll d100 on Table 6-3 under that column for an effect number 1–10, then read the location table (6-4 Arm, 6-5 Leg, 6-6 Head, 6-7 Body, AP-7 Wing).

   **Damage exactly equal to remaining Wounds is not a critical.** The combatant sits at 0 with nothing offered. But once there, `remaining` is 0, so *any* further damage exceeds it and always crits with `CriticalValue` equal to the full damage — which is what makes finishing a downed target lethal, and is consistent with the helpless-target rule below.

   The trigger is therefore **"damage exceeded remaining wounds"**, never "wounds reached 0".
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

**Acceptance criterion.** 85 stat blocks in the corpus already carry a printed margin. The mapping is accepted only if it reproduces the printed label **within one difficulty step for at least 80% of them**. If it does not, the thresholds are wrong and must be retuned — this is a unit test, not a judgement call, and it runs as a **build gate**: a regression fails the build and ships no artifact. Report the constant-label null-model score beside it, or the 80% carries no information.

**Corpus margins are baked at build time**, not computed on request — the artifact holds a real value for every stat block. The runtime endpoint exists for **user-built characters**, which have no row. This is what keeps one value from having two owners.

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
8. **Career skills/talents/trappings** — resolve each choice group, randomly or by prompt. **Resolution happens here, never in the client**: from the injected die source or an explicit caller-supplied selection. The client presents a group and collects a choice; it never invents one, and *unresolved* is a legitimate persisted state rather than something to silently fill.
9. **Free Advance.**

`Wood Elf` is a **race in its own right**, not a label over a generic elf: Tables `2-1`, `2-2`, `2-3` and `2-5` are keyed `Wood Elf` (re-keyed in source — `ingestion.md` §2.5). Characteristic generation, starting wounds, starting Fate Points and starting-career rolls all look up `wood-elf` directly, so **no label-to-column mapping exists and none is derived**.

For NPCs the generator additionally accepts a target number of career advances and spends them against the career scheme automatically.

**Vampires** (`NDM`, toggled) follow their own path: `NDM:7-1` for type, `NDM:7-2` for characteristics (**no Shallya's Mercy**), `NDM:7-4` for Blood Gifts, plus weaknesses, and the customisation method that overlays the vampire template onto an already-generated living NPC.
