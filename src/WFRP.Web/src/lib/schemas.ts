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
const talentRefSchema = z.object({ slug: z.string(), name: z.string() });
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

const statBlockSkillSchema = z.object({
  groupIndex: z.number(),
  slug: z.string(),
  name: z.string(),
  specialisation: z.string().nullable(),
  characteristic: z.string(),
  mastery: z.number(),
  effectiveValue: z.number().nullable(),
  description: z.string(),
});

const statBlockTalentSchema = z.object({
  groupIndex: z.number(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  parameter: z.number().nullable(),
});

const statBlockWeaponSchema = z.object({
  groupIndex: z.number(),
  slug: z.string(),
  name: z.string(),
  class: z.string(),
  damageFormula: z.string(),
  range: z.string().nullable(),
  reload: z.string().nullable(),
  twoHanded: z.boolean(),
  quantity: z.number().nullable(),
  note: z.string().nullable(),
  qualities: z.array(weaponQualitySchema),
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
});

export const statBlockDetailSchema = statBlockSummarySchema.extend({
  characteristics: characteristicsSchema,
  skills: z.array(statBlockSkillSchema),
  talents: z.array(statBlockTalentSchema),
  weapons: z.array(statBlockWeaponSchema),
  armour: z.array(statBlockArmourSchema),
  trappings: z.array(statBlockTrappingSchema),
  specialRules: z.array(specialRuleSchema),
});
export type StatBlockDetail = z.infer<typeof statBlockDetailSchema>;

export const careerSummarySchema = z.object({
  slug: z.string(),
  name: z.string(),
  type: z.string(),
  description: z.string(),
  note: z.string().nullable(),
  raceRestriction: z.string().nullable(),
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
});

const careerTalentOptionSchema = z.object({
  talent: talentRefSchema.nullable(),
  wildcardFamily: z.string().nullable(),
  wildcardCount: z.number().nullable(),
  chooseN: z.number().nullable(),
  from: z.array(talentRefSchema),
});

const careerTrappingOptionSchema = z.object({
  text: z.string(),
  trapping: trappingRefSchema.nullable(),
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
  exits: z.array(careerRefSchema),
});
export type CareerDetail = z.infer<typeof careerDetailSchema>;
