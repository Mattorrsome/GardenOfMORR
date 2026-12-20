import { z } from 'zod';

/** The envelope every rules list endpoint returns (`RulesList<T>`, AD-10/AD-13). */
export function rulesListSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({
    items: z.array(item),
    booksExplicitlyEmpty: z.boolean(),
  });
}

export const bookSettingSchema = z.object({
  code: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  enabled: z.boolean(),
});
export type BookSetting = z.infer<typeof bookSettingSchema>;

const raceRefSchema = z.object({ slug: z.string(), name: z.string() });
const careerRefSchema = z.object({ slug: z.string(), kind: z.enum(['career', 'creature-career']) });
const careerLinkSchema = z.object({ slug: z.string(), name: z.string() });
const talentRefSchema = z.object({ slug: z.string(), name: z.string(), description: z.string() });
const trappingRefSchema = z.object({ slug: z.string(), name: z.string() });

// slaughterMarginComputed is deliberately not modelled: story 21 owns the computed-margin
// display, story 12 shows the printed value only.
export const statBlockSummarySchema = z.object({
  slug: z.string(),
  name: z.string(),
  kind: z.string(),
  description: z.string().nullable(),
  faction: z.string().nullable(),
  race: raceRefSchema.nullable(),
  career: careerRefSchema.nullable(),
  slaughterMarginPrinted: z.string().nullable(),
  hitLocationTableCode: z.string(),
  book: z.string(),
});
export type StatBlockSummary = z.infer<typeof statBlockSummarySchema>;

/** Every characteristic is nullable and stays nullable end to end (AD-14) — never coalesced. */
const characteristicsSchema = z.object({
  ws: z.number().nullable(),
  bs: z.number().nullable(),
  s: z.number().nullable(),
  t: z.number().nullable(),
  ag: z.number().nullable(),
  int: z.number().nullable(),
  wp: z.number().nullable(),
  fel: z.number().nullable(),
  a: z.number().nullable(),
  w: z.number().nullable(),
  sb: z.number().nullable(),
  tb: z.number().nullable(),
  m: z.number().nullable(),
  mag: z.number().nullable(),
  ip: z.number().nullable(),
  fp: z.number().nullable(),
});

const weaponQualitySchema = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  book: z.string(),
});

/** A result line in a talent's or special rule's entry (server-computed, `TestLineDto`). */
const testLineSchema = z.object({
  skill: z.string().nullable(),
  characteristic: z.string(),
  halved: z.boolean(),
  bonus: z.number(),
  total: z.number(),
  condition: z.string().nullable(),
});

const statBlockSkillSchema = z.object({
  groupIndex: z.number(),
  slug: z.string(),
  name: z.string(),
  specialisation: z.string().nullable(),
  characteristic: z.string(),
  mastery: z.number(),
  effectiveValue: z.number().nullable(),
  description: z.string(),
  bonus: z.number(),
});

const statBlockTalentSchema = z.object({
  groupIndex: z.number(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  parameter: z.number().nullable(),
  lines: z.array(testLineSchema),
});

const statBlockWeaponSchema = z.object({
  groupIndex: z.number(),
  slug: z.string(),
  name: z.string(),
  class: z.string(),
  damageFormula: z.string(),
  damage: z.number().nullable(),
  specialRule: z.string().nullable(),
  range: z.string().nullable(),
  reload: z.string().nullable(),
  twoHanded: z.boolean(),
  quantity: z.number().nullable(),
  note: z.string().nullable(),
  qualities: z.array(weaponQualitySchema),
  displayName: z.string(),
});

const statBlockArmourSchema = z.object({
  armourText: z.string(),
  apHead: z.number(),
  apArms: z.number(),
  apBody: z.number(),
  apLegs: z.number(),
});

const statBlockTrappingSchema = z.object({
  text: z.string(),
  trapping: trappingRefSchema.nullable(),
  quantity: z.number().nullable(),
});

const specialRuleSchema = z.object({
  slug: z.string(),
  name: z.string(),
  text: z.string(),
  lines: z.array(testLineSchema),
  hasTestBonuses: z.boolean().default(false),
});

const statBlockSpellSchema = z.object({
  slug: z.string(),
  name: z.string(),
  lore: z.string(),
  castingNumber: z.number(),
  castingTime: z.string(),
  range: z.string().nullable(),
  target: z.string().nullable(),
  duration: z.string().nullable(),
  ingredient: z.string().nullable(),
  ingredientBonus: z.number().nullable(),
  description: z.string(),
});

const statBlockLoreSchema = z.object({
  slug: z.string(),
  name: z.string(),
  spells: z.array(statBlockSpellSchema),
});

export const statBlockDetailSchema = statBlockSummarySchema.extend({
  characteristics: characteristicsSchema,
  skills: z.array(statBlockSkillSchema),
  talents: z.array(statBlockTalentSchema),
  weapons: z.array(statBlockWeaponSchema),
  armour: z.array(statBlockArmourSchema),
  trappings: z.array(statBlockTrappingSchema),
  specialRules: z.array(specialRuleSchema),
  lores: z.array(statBlockLoreSchema),
  spells: z.array(statBlockSpellSchema),
  identity: z.string().nullable().optional(),
});
export type StatBlockDetail = z.infer<typeof statBlockDetailSchema>;

export const careerSummarySchema = z.object({
  slug: z.string(),
  name: z.string(),
  type: z.string(),
  description: z.string(),
  note: z.string().nullable(),
  raceRestriction: z.array(z.string()).nullable(),
  requiresInsanity: z.boolean(),
  book: z.string(),
});
export type CareerSummary = z.infer<typeof careerSummarySchema>;

const careerAdvanceSchema = z.object({ stat: z.string(), value: z.number() });

const careerSkillOptionSchema = z.object({
  slug: z.string(),
  name: z.string(),
  characteristic: z.string(),
  type: z.string(),
  isGrouped: z.boolean(),
  specialisation: z.string().nullable(),
  description: z.string(),
});

const careerTalentOptionSchema = z.object({
  talent: talentRefSchema.nullable(),
  wildcardFamily: z.string().nullable(),
  wildcardCount: z.number().nullable(),
  chooseN: z.number().nullable(),
  from: z.array(talentRefSchema),
});

/** A row a career trapping option links (2026-11-17); craftsmanship is null for a trapping. */
export const trappingItemSchema = z.object({
  kind: z.enum(['trapping', 'weapon', 'armour']),
  slug: z.string(),
  name: z.string(),
  quantity: z.number(),
  craftsmanship: z.string().nullable(),
});

const careerTrappingOptionSchema = z.object({
  text: z.string(),
  items: z.array(trappingItemSchema),
  remainder: z.string().nullable(),
  quantity: z.number().nullable(),
});

/** Options sharing a groupIndex are alternatives (AD-16) — the client renders the shape, never resolves it. */
function choiceGroupSchema<T extends z.ZodTypeAny>(option: T) {
  return z.object({ groupIndex: z.number(), options: z.array(option) });
}

export const careerDetailSchema = careerSummarySchema.extend({
  advances: z.array(careerAdvanceSchema),
  skills: z.array(choiceGroupSchema(careerSkillOptionSchema)),
  talents: z.array(choiceGroupSchema(careerTalentOptionSchema)),
  trappings: z.array(choiceGroupSchema(careerTrappingOptionSchema)),
  entries: z.array(careerLinkSchema),
  exits: z.array(careerLinkSchema),
});
export type CareerDetail = z.infer<typeof careerDetailSchema>;

// ---- Career viewer exit graph (story 25) ------------------------------------------------------
// The client only looks edges up for highlighting; shortest path is served (AD-13).

const careerGraphNodeSchema = z.object({ slug: z.string(), name: z.string(), type: z.string() });
export type CareerGraphNode = z.infer<typeof careerGraphNodeSchema>;

export const careerGraphSchema = z.object({
  nodes: z.array(careerGraphNodeSchema),
  edges: z.array(z.object({ from: z.string(), to: z.string() })),
  booksExplicitlyEmpty: z.boolean(),
});

/** `path` null = no route exists; `from`/`to` are null only when books are explicitly empty. */
export const careerPathSchema = z.object({
  from: careerLinkSchema.nullable(),
  to: careerLinkSchema.nullable(),
  path: z.array(careerGraphNodeSchema).nullable(),
  booksExplicitlyEmpty: z.boolean(),
});

// ---- NPC Maker (story 17) -------------------------------------------------------------------
// `POST /api/npcs/generate`'s response. NOT the character document shape -- this carries
// generation-only bookkeeping (stale steps, the pending Shallya's Mercy offer, the rolled-vs-
// overridden career) that has no business in a saved character; `npcDraftAdapter.ts` maps it to
// `character.v2` for Save.

export const npcCharacteristicsSchema = z.object({
  ws: z.number().nullable(),
  bs: z.number().nullable(),
  s: z.number().nullable(),
  t: z.number().nullable(),
  ag: z.number().nullable(),
  int: z.number().nullable(),
  wp: z.number().nullable(),
  fel: z.number().nullable(),
  a: z.number().nullable(),
  w: z.number().nullable(),
  sb: z.number().nullable(),
  tb: z.number().nullable(),
  m: z.number().nullable(),
  mag: z.number().nullable(),
  ip: z.number().nullable(),
  fp: z.number().nullable(),
});
export type NpcCharacteristics = z.infer<typeof npcCharacteristicsSchema>;

export const npcSkillSchema = z.object({
  skillSlug: z.string(),
  specialisation: z.string().nullable(),
  mastery: z.number(),
  source: z.string(),
  characteristic: z.string(),
  effectiveValue: z.number().nullable(),
  bonus: z.number().default(0),
});
export type NpcSkill = z.infer<typeof npcSkillSchema>;

export const npcTalentSchema = z.object({
  talentSlug: z.string(),
  times: z.number(),
  source: z.string(),
});
export type NpcTalent = z.infer<typeof npcTalentSchema>;

export const npcChoiceGroupOptionSchema = z.object({
  slug: z.string(),
  label: z.string(),
  // Only meaningful for a `kind: "skill"` group's options -- null for talent/trapping.
  characteristic: z.string().nullable(),
  // The skill option's own specialisation ("History"), null when it has none -- saved as spec.
  specialisation: z.string().nullable(),
  // A trapping option's linked rows, the printed text they leave over and its printed count
  // (2026-11-17); absent or null on a skill or talent option.
  items: z.array(trappingItemSchema).nullish(),
  remainder: z.string().nullish(),
  quantity: z.number().nullish(),
});

/** `kind` + `groupIndex` is the group's identity -- skill/talent/trapping each restart their own
 * `GroupIndex` at zero, so a bare number would collide across the three (AD-16: the client
 * presents the shape, it never resolves the group itself). */
export const npcChoiceGroupSchema = z.object({
  kind: z.enum(['skill', 'talent', 'trapping']),
  groupIndex: z.number(),
  options: z.array(npcChoiceGroupOptionSchema),
  chosenSlug: z.string().nullable(),
  // The chosen skill's target number (base characteristic + mastery 0) -- null for a talent/
  // trapping group or an unresolved skill group.
  chosenEffectiveValue: z.number().nullable(),
  chosenBonus: z.number().default(0),
});
export type NpcChoiceGroup = z.infer<typeof npcChoiceGroupSchema>;

export const npcShallyaMercyOfferSchema = z.object({
  characteristic: z.string(),
  originalValue: z.number(),
  replacementValue: z.number(),
});
export type NpcShallyaMercyOffer = z.infer<typeof npcShallyaMercyOfferSchema>;

/** NDM Chapter VII's randomised-method overlay onto `character.v2`'s `vampire` block -- bloodline
 * slug (`NDM:7-1`, schema calls it "type") + Blood Gift slugs (`NDM:7-4`). Null on the draft until
 * the vampire steps roll it. */
export const npcVampireSchema = z.object({
  type: z.string(),
  bloodGifts: z.array(z.string()),
});
export type NpcVampire = z.infer<typeof npcVampireSchema>;

const npcOptionSchema = z.object({ slug: z.string(), name: z.string() });
export type NpcOption = z.infer<typeof npcOptionSchema>;

/** `GET /api/npcs/options` -- each NPC Maker step's legal hand-pick values for the draft's race /
 * bloodline / career. Race-bound steps are null until a race is set. */
export const npcStepOptionsSchema = z.object({
  sexes: z.array(z.string()),
  races: z.array(z.string()),
  characteristics: z.record(z.string(), z.object({ min: z.number(), max: z.number() })).nullable(),
  wounds: z.array(z.number()).nullable(),
  fate: z.array(z.number()).nullable(),
  randomTalentCount: z.number(),
  randomTalents: z.array(npcOptionSchema),
  startingCareers: z.array(npcOptionSchema),
  otherCareers: z.array(npcOptionSchema),
  freeAdvanceKeys: z.array(z.string()),
  // Vampire careers only for a vampire; empty for a PC-shaped draft.
  creatureCareers: z.array(npcOptionSchema).default([]),
});
export type NpcStepOptions = z.infer<typeof npcStepOptionsSchema>;

/** `GET /api/characters/options` -- the PC builder's hand-pick values; careers are the race's Table 2-5 only. */
export const characterStepOptionsSchema = z.object({
  sexes: z.array(z.string()),
  races: z.array(z.string()),
  startingCareers: z.array(z.object({ slug: z.string(), name: z.string() })),
  /** How many random talents the race rolls (0 for Dwarfs and Wood Elves); null until a race is set. */
  randomTalentCount: z.number().nullable().optional(),
});

/** `CharacterResponseDto` -- the saved-document envelope `/api/characters/{id}` returns.
 * `document` is deliberately untyped (`Record<string, unknown>`): it is whatever `schemaVersion`
 * it carries (migrated up to v2 on read, §2.3), and the NPC maker only ever reads a handful of
 * its fields back out (`npcDraftAdapter.ts`'s `fromCharacterDocument`). */
export const characterResponseSchema = z.object({
  id: z.string(),
  schemaVersion: z.number(),
  name: z.string(),
  document: z.record(z.string(), z.unknown()),
  createdUtc: z.string(),
  updatedUtc: z.string(),
  /** The row's concurrency token (story 29b): sent back as `If-Match` on PUT/DELETE. */
  version: z.number(),
});
export type CharacterResponse = z.infer<typeof characterResponseSchema>;

/** One row of the Advancement profile table (`ProfileRowDto`): Starting (roll plus Starting Profile
 * talents), Advance (the career's ceiling or a creature career's package), Taken, Current. Advance and
 * Taken are null for SB, TB, IP and FP. Lives here so the draft schemas can carry it. */
export const profileRowSchema = z.object({
  key: z.string(),
  starting: z.number().nullable(),
  startingNote: z.string().nullable(),
  advance: z.number().nullable(),
  taken: z.number().nullable(),
  current: z.number().nullable(),
});
export type ProfileRow = z.infer<typeof profileRowSchema>;

// ---- Character Builder (story 23, CAP-8) --------------------------------------------------
// `POST /api/characters/generate`'s response. Reuses the NPC Maker's sub-schemas verbatim
// (`npcCharacteristicsSchema`/`npcSkillSchema`/`npcTalentSchema`/`npcChoiceGroupSchema`/
// `npcShallyaMercyOfferSchema`) -- the wire shapes are the same on the backend
// (`WFRP.Api.Endpoints.Npcs.NpcCharacteristicsDto` etc., reused directly by
// `CharacterGenerationEndpoints.cs`) -- but NOT `npcDraftSchema` itself: a PC draft has no
// `vampire`/`advanceCount` field.

export const characterDraftSchema = z.object({
  sex: z.string().nullable(),
  race: z.string().nullable(),
  characteristics: npcCharacteristicsSchema,
  characteristicRolls: z.record(z.string(), z.number()),
  randomTalents: z.array(z.string()),
  racialSkills: z.array(npcSkillSchema),
  racialTalents: z.array(npcTalentSchema),
  careerSlug: z.string().nullable(),
  careerName: z.string().nullable(),
  rolledCareerSlug: z.string().nullable(),
  careerChoiceGroups: z.array(npcChoiceGroupSchema),
  unresolvedGroupCount: z.number(),
  freeAdvanceKey: z.string().nullable(),
  shallyaMercyUsed: z.boolean(),
  pendingShallyaMercyOffer: npcShallyaMercyOfferSchema.nullable(),
  advances: z.record(z.string(), z.number()),
  staleSteps: z.array(z.string()),
  staleReasons: z.record(z.string(), z.string()),
  talentLines: z.record(z.string(), z.array(testLineSchema)).default({}),
  // Server enrichment: name + rule text keyed "skill:{slug}" / "talent:{slug}" (as on the NPC draft).
  ruleTexts: z.record(z.string(), z.object({ name: z.string(), description: z.string() })).default({}),
  // Server enrichment (2026-11-17): the roll plus Starting Profile talents plus the Free Advance;
  // `characteristics` stays the raw roll. Null until generated.
  current: npcCharacteristicsSchema.nullable().default(null),
  // Server enrichment (2026-11-18): the chosen career trappings, for the preview. Null until generated.
  careerEquipment: z.lazy(() => draftEquipmentSchema).nullable().default(null),
  // Server enrichment (2026-11-23): the Advancement profile table; null until a race is rolled.
  profile: z.array(profileRowSchema).nullable().default(null),
  // Server-rolled 2d10 starting money and the universal kit (2026-12-17); only the first save of a new PC uses them.
  startingGc: z.number().nullable().default(null),
  startingKit: z.array(z.object({
    kind: z.enum(['weapon', 'trapping', 'text']),
    slug: z.string().nullable(),
    name: z.string(),
    quantity: z.number(),
  })).default([]),
});
export type CharacterDraft = z.infer<typeof characterDraftSchema>;


/** A bestiary entry's own content on an NPC draft (`NpcEntryContentDto`), rebuilt by the server
 * from `statBlockSlug` on every response. */
const npcEntryContentSchema = z.object({
  skills: z.array(npcSkillSchema),
  talents: z.array(npcTalentSchema),
  weapons: z.array(statBlockWeaponSchema),
  armour: z.array(statBlockArmourSchema),
  trappings: z.array(statBlockTrappingSchema),
  specialRules: z.array(specialRuleSchema),
  lores: z.array(statBlockLoreSchema),
  spells: z.array(statBlockSpellSchema),
});

export const npcDraftSchema = z.object({
  sex: z.string().nullable(),
  race: z.string().nullable(),
  characteristics: npcCharacteristicsSchema,
  characteristicRolls: z.record(z.string(), z.number()),
  randomTalents: z.array(z.string()),
  racialSkills: z.array(npcSkillSchema),
  racialTalents: z.array(npcTalentSchema),
  careerSlug: z.string().nullable(),
  careerName: z.string().nullable(),
  rolledCareerSlug: z.string().nullable(),
  careerChoiceGroups: z.array(npcChoiceGroupSchema),
  unresolvedGroupCount: z.number(),
  freeAdvanceKey: z.string().nullable(),
  shallyaMercyUsed: z.boolean(),
  pendingShallyaMercyOffer: npcShallyaMercyOfferSchema.nullable(),
  advanceCount: z.number(),
  advances: z.record(z.string(), z.number()),
  staleSteps: z.array(z.string()),
  staleReasons: z.record(z.string(), z.string()),
  vampire: npcVampireSchema.nullable(),
  talentLines: z.record(z.string(), z.array(testLineSchema)).default({}),
  // Server enrichment: name + rule text keyed "skill:{slug}" / "talent:{slug}".
  ruleTexts: z.record(z.string(), z.object({ name: z.string(), description: z.string() })).default({}),
  careerKind: z.enum(['career', 'creature-career']).nullable().default(null),
  statBlockSlug: z.string().nullable().default(null),
  entry: npcEntryContentSchema.nullable().default(null),
  // Server enrichment: characteristics plus Starting Profile talents (2026-11-17) plus advances
  // (SB/TB from the advanced S/T); null until generated.
  current: npcCharacteristicsSchema.nullable().default(null),
  // Server enrichment (2026-11-18): the chosen career trappings, for the preview. Null until generated.
  careerEquipment: z.lazy(() => draftEquipmentSchema).nullable().default(null),
  // Server enrichment (2026-11-23): the Advancement profile table; null until a race is rolled.
  profile: z.array(profileRowSchema).nullable().default(null),
});
export type NpcDraft = z.infer<typeof npcDraftSchema>;

// ---- Character export (story 24, CAP-11) --------------------------------------------------
// `GET /api/characters/{id}/statblock`: the ONE enriched projection of a saved character. The
// builder's post-save preview, the print route and `export.md` all read this shape. Characteristics
// reuse the corpus schema (null stays null, AD-14); `disabledBookCode` drives the stat block's
// existing inline "from a disabled book" flag.

const disabledBook = z.string().nullable();

export const characterStatBlockSchema = z.object({
  id: z.string(),
  name: z.string(),
  characteristics: characteristicsSchema,
  skills: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      specialisation: z.string().nullable(),
      characteristic: z.string(),
      mastery: z.number(),
      effectiveValue: z.number().nullable(),
      description: z.string(),
      disabledBookCode: disabledBook,
      bonus: z.number(),
    }),
  ),
  talents: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      times: z.number(),
      description: z.string(),
      disabledBookCode: disabledBook,
      lines: z.array(testLineSchema),
    }),
  ),
  weapons: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      class: z.string(),
      damageFormula: z.string(),
      damage: z.number().nullable(),
      specialRule: z.string().nullable(),
      range: z.string().nullable(),
      reload: z.string().nullable(),
      twoHanded: z.boolean(),
      craftsmanship: z.string(),
      equipped: z.boolean(),
      qualities: z.array(weaponQualitySchema),
      disabledBookCode: disabledBook,
      natural: z.boolean().optional(),
    }),
  ),
  armour: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      type: z.string(),
      locationsCovered: z.string(),
      armourPoints: z.number().nullable(),
      craftsmanship: z.string(),
      disabledBookCode: disabledBook,
    }),
  ),
  spells: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      castingNumber: z.number().nullable(),
      castingTime: z.string().nullable(),
      range: z.string().nullable(),
      target: z.string().nullable(),
      duration: z.string().nullable(),
      ingredient: z.string().nullable(),
      ingredientBonus: z.number().nullable(),
      description: z.string(),
      disabledBookCode: disabledBook,
    }),
  ),
  trappings: z.array(
    z.object({ slug: z.string(), name: z.string(), quantity: z.number(), disabledBookCode: disabledBook }),
  ),
  money: z.object({ gc: z.number(), s: z.number(), p: z.number() }),
  insanities: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      description: z.string(),
      gainedFrom: z.string().nullable(),
      disabledBookCode: disabledBook,
    }),
  ),
  injuries: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      description: z.string(),
      location: z.string(),
      disabledBookCode: disabledBook,
    }),
  ),
  // A bestiary entry's own rules and lores (character.v3 `statBlockSlug`); empty for everyone else.
  // Defaulted so an encounter combatant snapshot taken before v3 still parses.
  specialRules: z.array(specialRuleSchema).default([]),
  lores: z.array(statBlockLoreSchema).default([]),
  career: z.string().nullable().optional(),
  identity: z.string().nullable().optional(),
  armourPoints: z.string().nullable().optional(),
  fate: z.number().nullable().optional(),
});
export type CharacterStatBlock = z.infer<typeof characterStatBlockSchema>;

/** A draft's chosen career trappings (2026-11-18), shaped like the saved stat block's, for the preview. */
export const draftEquipmentSchema = characterStatBlockSchema.pick({ weapons: true, armour: true, trappings: true });
export type DraftEquipment = z.infer<typeof draftEquipmentSchema>;

/** One row of `GET /api/characters?kind=` — `unreadable` is set for a document this build can't open. */
export const characterSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['pc', 'npc']),
  race: z.string().nullable(),
  careerName: z.string().nullable(),
  updatedUtc: z.string(),
  version: z.number(),
  unreadable: z.string().nullable(),
});
