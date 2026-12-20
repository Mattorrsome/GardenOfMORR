import { z } from 'zod';
import { characterStatBlockSchema, statBlockDetailSchema } from '../../lib/schemas';

// ---- the stored document (encounter.v3.schema.json) -----------------------------------------

export const combatantRefSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('character'), id: z.string() }),
  z.object({ type: z.literal('statblock'), slug: z.string() }),
  z.object({ type: z.literal('manual') }),
]);

export const combatantSchema = z.object({
  id: z.string(),
  label: z.string(),
  baseName: z.string().nullable(),
  ref: combatantRefSchema,
  initiative: z.number().int().nullable(),
  wounds: z.object({ current: z.number(), max: z.number() }),
  conditions: z.array(z.string()),
  criticalValue: z.number(),
  notes: z.string(),
});
export type Combatant = z.infer<typeof combatantSchema>;

export const logLineSchema = z.object({
  ts: z.string(),
  text: z.string(),
  source: z.enum(['rolled', 'manual']),
});
export type LogLine = z.infer<typeof logLineSchema>;

export const encounterDocumentSchema = z.object({
  schemaVersion: z.literal(3),
  // z.record strips "__proto__", which is a valid combatant name. Preserve all keys on PUT.
  nameCounters: z.custom<Record<string, number>>((value) =>
    typeof value === 'object' && value !== null && !Array.isArray(value) &&
    Object.entries(value).every(([name, count]) =>
      name.length > 0 && Number.isInteger(count) && count > 0 && count <= 2147483647)),
  name: z.string(),
  mode: z.enum(['edit', 'run']),
  phase: z.enum(['setup', 'combat']),
  combatants: z.array(combatantSchema),
  round: z.number(),
  activeIndex: z.number(),
  log: z.array(logLineSchema),
});
export type EncounterDocument = z.infer<typeof encounterDocumentSchema>;

// ---- the read boundary: a resolution per combatant ------------------------------------------

export const rollRefSchema = z.object({
  kind: z.enum(['character', 'statBlock']),
  id: z.string().nullable(),
  slug: z.string().nullable(),
});
export type RollRef = z.infer<typeof rollRefSchema>;

export const woundStateSchema = z.enum(['Unhurt', 'LightlyWounded', 'HeavilyWounded', 'AtZero']);
export type WoundState = z.infer<typeof woundStateSchema>;

export const hitLocationRowSchema = z.object({
  rollMin: z.number(), rollMax: z.number(), location: z.string(), armourPoints: z.number(), soak: z.number(),
});
export type HitLocationRow = z.infer<typeof hitLocationRowSchema>;

export const resolutionSchema = z.object({
  status: z.enum(['resolved', 'unresolved', 'manual']),
  kind: z.string().nullable(),
  name: z.string().nullable(),
  rollRef: rollRefSchema.nullable(),
  character: characterStatBlockSchema.nullable(),
  statBlock: statBlockDetailSchema.nullable(),
  disabledBookCode: z.string().nullable(),
  characterState: z.object({ fortune: z.number(), fate: z.number(), insanity: z.number() }).nullable(),
  woundState: woundStateSchema,
  missingId: z.string().nullable(),
  hitLocations: z.array(z.string()).nullable(),
  hitLocationTableCode: z.string().nullable(),
  hitLocationTable: z.array(hitLocationRowSchema).nullable(),
  unarmedDamage: z.number().nullable().optional(),
  hasNaturalWeapon: z.boolean().optional(),
  toughnessBonus: z.number().nullable().optional(),
});
export type Resolution = z.infer<typeof resolutionSchema>;

export const encounterResponseSchema = z.object({
  id: z.string(),
  schemaVersion: z.number(),
  name: z.string(),
  document: encounterDocumentSchema,
  resolutions: z.record(z.string(), resolutionSchema),
  createdUtc: z.string(),
  updatedUtc: z.string(),
  version: z.number(),
});
export type EncounterResponse = z.infer<typeof encounterResponseSchema>;

export const encounterSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  round: z.number(),
  combatantCount: z.number(),
  updatedUtc: z.string(),
  version: z.number(),
});
export const encounterListSchema = z.array(encounterSummarySchema);

export const damageResultSchema = z.object({
  combatantId: z.string(),
  raw: z.number(),
  toughnessBonus: z.number(),
  armourPoints: z.number(),
  location: z.string().nullable(),
  ignoreArmour: z.boolean(),
  reduced: z.number(),
  woundsBefore: z.number(),
  woundsAfter: z.number(),
  criticalOffered: z.boolean(),
  criticalValue: z.number().nullable(),
  criticalLocation: z.string().nullable(),
  insanityPointOffered: z.number(),
  breakingPointOffered: z.boolean().nullable(),
  working: z.string(),
  encounter: encounterResponseSchema,
});
export type DamageResult = z.infer<typeof damageResultSchema>;

// ---- roll endpoints (story 26): only the fields the runner shows ----------------------------

export const expressionRollSchema = z.object({
  expression: z.string(),
  dice: z.array(z.number()),
  total: z.number(),
});

export const attackRollSchema = z.object({
  attacker: z.object({ name: z.string() }),
  defender: z.object({ name: z.string() }).nullable(),
  weapon: z.object({ name: z.string() }),
  characteristic: z.string(),
  attackRoll: z.number(),
  target: z.number(),
  success: z.boolean(),
  degrees: z.number(),
  autoHit: z.boolean(),
  hit: z.boolean(),
  hitResult: z
    .object({
      locationRoll: z.number(),
      location: z.string().nullable(),
      tableCode: z.string(),
      criticalLocation: z.string().nullable(),
      unarmed: z.boolean(),
      flatDamage: z.number(),
      damageDice: z.array(z.number()),
      furyConfirms: z.array(z.object({ roll: z.number(), passed: z.boolean() })),
      helplessBonusDie: z.number().nullable(),
      damageBeforeReduction: z.number(),
      targetToughnessBonus: z.number().nullable(),
      armourPoints: z.number().nullable(),
      effectiveArmourPoints: z.number().nullable(),
      damageAfterReduction: z.number().nullable(),
      criticalOffered: z.boolean(),
      criticalValue: z.number().nullable(),
      calledShot: z.boolean(),
    })
    .nullable(),
  modifier: z.number(),
});
export type AttackRoll = z.infer<typeof attackRollSchema>;

export const skillTestRollSchema = z.object({
  subject: z.object({ name: z.string() }),
  skill: z.string(),
  characteristic: z.string(),
  trained: z.boolean(),
  difficulty: z.string(),
  modifier: z.number(),
  roll: z.number(),
  target: z.number(),
  success: z.boolean(),
  degrees: z.number(),
});
export type SkillTestRoll = z.infer<typeof skillTestRollSchema>;

export const criticalRollSchema = z.object({
  roll: z.number(),
  criticalValue: z.number(),
  effectNumber: z.number(),
  location: z.string().nullable(),
  criticalLocation: z.string().nullable(),
  effectText: z.string().nullable(),
  isPermanent: z.boolean().nullable(),
  insanityPointOffered: z.number(),
});
export type CriticalRoll = z.infer<typeof criticalRollSchema>;

export const fearRollSchema = z.object({
  subject: z.object({ name: z.string() }),
  kind: z.string(),
  roll: z.number(),
  target: z.number(),
  success: z.boolean(),
  degrees: z.number(),
  frightened: z.boolean().nullable(),
  terrified: z.boolean().nullable(),
  insanityPointOffered: z.number(),
  breakingPointOffered: z.boolean().nullable(),
  retryAllowed: z.boolean(),
});
export type FearRoll = z.infer<typeof fearRollSchema>;
