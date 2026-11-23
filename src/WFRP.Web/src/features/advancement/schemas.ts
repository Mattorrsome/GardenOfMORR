import { z } from 'zod';
import { characterResponseSchema, profileRowSchema } from '../../lib/schemas';

// Wire shapes of the advancement endpoints (AdvancementDtos.cs). Every flag is decided by the server
// (AD-13); the tab only shows them and collects picks (AD-16).

const characteristicProgressSchema = z.object({
  key: z.string(),
  ceiling: z.number(),
  taken: z.number(),
  cost: z.number(),
  canBuy: z.boolean(),
  affordable: z.boolean(),
  undoIndex: z.number().nullable(),
  step: z.number(),
});

const optionProgressSchema = z.object({
  slug: z.string(),
  spec: z.string().nullable(),
  label: z.string(),
  status: z.enum(['open', 'takenThisCareer', 'takenEarlier', 'closed']),
  buyKind: z.enum(['skill', 'mastery', 'talent']).nullable(),
  cost: z.number(),
  affordable: z.boolean(),
  undoIndex: z.number().nullable(),
  needsSpec: z.boolean(),
});
export type OptionProgress = z.infer<typeof optionProgressSchema>;

const groupProgressSchema = z.object({
  key: z.string(),
  satisfied: z.boolean(),
  needed: z.number(),
  options: z.array(optionProgressSchema),
});
export type GroupProgress = z.infer<typeof groupProgressSchema>;

const purchaseSchema = z.object({ index: z.number(), kind: z.string(), target: z.string(), spec: z.string().nullable(), xp: z.number() });

export const advancementSchema = z.object({
  careerSlug: z.string(),
  careerName: z.string(),
  isCreatureCareer: z.boolean(),
  xp: z.object({ total: z.number(), spent: z.number(), available: z.number() }).nullable(),
  locked: z.boolean(),
  creationChoicesOpen: z.boolean(),
  characteristics: z.array(characteristicProgressSchema),
  skills: z.array(groupProgressSchema),
  talents: z.array(groupProgressSchema),
  specialTraining: z.array(purchaseSchema),
  taken: z.number(),
  total: z.number(),
  completed: z.boolean(),
  finish: z.object({ advances: z.number(), skills: z.number(), talents: z.number(), xp: z.number() }),
  history: z.array(z.object({ careerSlug: z.string(), careerName: z.string(), status: z.enum(['current', 'completed', 'left']) })),
  profile: z.array(profileRowSchema),
  lockNote: z.string().nullable(),
  startingTrappingsMissing: z.boolean(),
});
export type Advancement = z.infer<typeof advancementSchema>;

export const advancementActionResponseSchema = z.object({
  character: characterResponseSchema,
  advancement: advancementSchema,
  xpCost: z.number(),
  requiresGmApproval: z.boolean(),
  isSpecialTraining: z.boolean(),
});
export type AdvancementActionResponse = z.infer<typeof advancementActionResponseSchema>;

export const careerOptionSchema = z.object({
  slug: z.string(),
  name: z.string(),
  group: z.enum(['exit', 'basic', 'creature']),
  cost: z.number().nullable(),
  requiresGmApproval: z.boolean(),
  refusal: z.string().nullable(),
  trappingsGained: z.array(z.string()),
});
export type CareerOption = z.infer<typeof careerOptionSchema>;

export const entryGroupSchema = z.object({
  key: z.string(),
  needed: z.number(),
  options: z.array(z.object({ slug: z.string(), spec: z.string().nullable(), label: z.string(), needsSpec: z.boolean() })),
});
export type EntryGroup = z.infer<typeof entryGroupSchema>;
