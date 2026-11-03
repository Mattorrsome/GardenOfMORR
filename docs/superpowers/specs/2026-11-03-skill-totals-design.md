# Skill totals with talent and special-rule bonuses — design

Date: 2026-11-03. Status: draft, builder-checked, awaiting approval.

## Intent

A stat block shows a skill's mastery (`Intimidate +10%`) but never the number a GM actually rolls against, and it ignores the flat skill bonuses that a creature's talents and special rules give. Bestigor's Intimidate prints `+10%`, but Menacing adds another +10%. Silent as the Beasts of the Woods gives +20% Silent Move and +10% Concealment, and today neither shows anywhere. The user wants every skill to read as the sum it really is, and every situational bonus to be worked out where it applies.

## Display (user-confirmed)

- **Skill rows.** Each skill shows `Characteristic + bonus = total`, total in bold, in the place the skill's characteristic and value show today (the skill's disclosure panel, or inline in brackets when the skill has no description), e.g. `S + 20% = **61%**`.
  - The bonus is one combined number: printed mastery + every always-on talent bonus + every always-on special-rule bonus. The user chose "total only", so the sources are not itemised.
  - A 0% bonus (or penalty) is not shown: `Ag = **37%**` (*Claude's call* on the exact zero form).
- **Conditional bonuses** are not added to the skill. They show in the entry of the talent or special rule that grants them, as a result line per affected skill, e.g. Gor's Rover: `Concealment (rural): Ag + 10% = **45%**` and `Silent Move (rural): Ag + 10% = **…%**`.
  - The base is that skill's always-on total (mastery + always-on bonuses), plus the conditional bonus.
  - If the creature lacks the skill (this also applies to an **always-on** bonus whose skill the creature lacks, user-confirmed: e.g. Keen Senses with no Perception shows `Perception: ½ Int + 20% = **23%**` in Keen Senses' entry):
    - **Basic skill:** the base is half the characteristic, rounded up (the existing untrained rule, `SkillTest.cs`), written `½ Ag + 10% = **28%**`.
    - **Advanced skill:** no line.
  - A line is labelled with its condition when it has one, and is plain `Skill: …` for an always-on bonus on a missing skill.
- **Scope.** Every stat block: bestiary entries, saved characters (Character Builder preview, print, encounter combatants) and Character Builder / NPC Maker drafts. *Claude's call* (user said "all should use"): the server-side Markdown export (`CharacterMarkdownWriter.cs`) uses the same `Char + bonus = total` form and lists the result lines under each talent / special rule.
- **Drafts.** *Claude's call:* a skill picked in a resolved skill choice group gets the same total as a fixed skill, and a talent picked in a resolved talent group feeds the bonuses. An unresolved group grants nothing.

## Bonus table (user-confirmed)

### Always-on (folded into the skill)

| Source | Skill | Bonus |
|---|---|---|
| Keen Senses | Perception | +20 |
| Menacing | Intimidate, Torture | +10 |
| Dealmaker | Evaluate, Haggle | +10 |
| Aethyric Attunement | Channelling, Magical Sense | +10 |
| Linguistics | Read/Write, Speak Language (any) | +10 |
| Seasoned Traveller | Common Knowledge (any), Speak Language (any) | +10 |
| Orientation | Navigation | +10 |
| Super-numerate | Gamble, Navigation | +10 |
| Surgery | Heal | +10 |
| Artistic | Trade (Artist) | +20 |
| Excellent Vision | Lip Reading | +10 |
| Mimic | Performer (Actor, Clown, Comedian, Jester, Storyteller) | +10 |
| Dwarfcraft | Trade (Armourer, Brewer, Gem Cutter, Gunsmith, Miner, Smith, Stoneworker, Weaponsmith) | +10 |
| Silent as the Beasts of the Woods (special rule) | Silent Move +20, Concealment +10 | — |

Bonuses that apply to the same skill stack (Linguistics + Seasoned Traveller on Speak Language = +20).

### Conditional (shown in the source's own entry)

| Source | Skill(s) | Bonus | Condition label |
|---|---|---|---|
| Rover | Concealment, Silent Move | +10 | rural |
| Alley Cat | Concealment, Silent Move | +10 | urban |
| Tunnel Rat | Concealment, Silent Move | +10 | underground |
| Acute Hearing | Perception | +20 | listening |
| Excellent Vision | Perception | +10 | sight |
| Etiquette | Charm, Gossip | +10 | with nobility |
| Streetwise | Charm, Gossip | +10 | with the criminal underworld |
| Trapfinder | Perception, Pick Lock | +10 | traps |
| Super-numerate | Perception | +20 | estimation |
| Contortionist | Performer | +10 | relevant Performer tests |
| Masters of the Lash (special rule) | Animal Training, Command | +20 | leading a pack |

*Claude's call:* the condition labels are short paraphrases of the printed text. Excellent Vision's Lip Reading bonus and Mimic's named Performer specialisations are unconditional in the printed text, so they sit in the always-on table. Mimic's Disguise and Speak Language clauses are not modelled.

## Goals

1. A structured, hand-authored skill-bonus table on talent and special-rule data. Each bonus carries a skill, an optional specialisation list, a value, and an optional condition label. Ingest emits it, schemas validate it, `rules.sqlite` stores it.
2. One `WFRP.Rules` function computes, for a set of characteristics, skills (slug, specialisation, mastery, Basic/Advanced) and bonus rows:
   - each skill's combined bonus and total
   - each conditional bonus's result per affected skill, including the untrained-basic half-characteristic base
3. Every server path that produces skill values today calls that one function:
   - `RulesEnrichment` (bestiary)
   - `CharacterStatBlockProjection` (saved characters)
   - Character draft and NPC draft generation endpoints
4. DTOs carry the parts the display needs (characteristic, halved flag, combined bonus, total, condition label). The client only formats them.

## Non-goals

- Characteristic-test bonuses (Stout-hearted, Resistance to Poison/Disease/Magic/Chaos, Coolheaded's permanent +5%). Neither group is a skill bonus.
- WS/BS situational bonuses (Street Fighting, Wrestling, Grudge-born Fury, Night Goblins vs Dwarfs, Sharpshooter, Fast Hands, Focussed Strike). None of them are skill bonuses.
- Itemising which talent each bonus came from.
- Changing printed mastery data.

## Anti-goals

- The client never adds numbers (AD-13). Every total, base and bonus comes from `WFRP.Rules` via the API.
- No free-text parsing of talent descriptions at runtime. The bonus table is authored, and a talent or special rule with a bonus that is not in the table gets none.
- A conditional bonus must never inflate the skill's own total.

## Constraints

- `WFRP.Rules` stays reference-free (AD-1). The bonus data reaches it as plain values.
- Book filtering (AD-10): a talent from a disabled book still applies to a saved character, the same as the existing saved-character exemption.
- Unresolved choice groups (AD-16): a talent the user hasn't chosen yet grants nothing.
- WCAG AA and axe-clean. The bold total must not be the only cue: the `=` sign and the text carry the meaning.

## Left to the builder

- Where the table lives: a new seed field on talent/special_rule rows versus a separate family, and the matching sqlite tables.
- DTO field names, and whether conditional results hang off talent/special-rule DTOs or come as a separate list.
- Matching rules for specialisation-scoped bonuses (`Speak Language (any)`, `Trade (Artist)`).
- Test placement per layer.
