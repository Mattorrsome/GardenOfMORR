/**
 * Prop shapes mirror api-surface.md's enrichment contract so story 13's real
 * fetch is "pass the response in", not "reshape the component". Nothing in
 * this story calls the API — these types are built and tested only against
 * local fixtures.
 *
 * `characteristic: number | null` throughout: an absent characteristic is
 * `null` ("cannot ever test") and must never be coalesced to `0` or blank.
 * A creature that tests at zero (e.g. the Zombie's BS) carries the number
 * `0`, which is a distinct, renderable value.
 */
export type Characteristic = number | null;

export interface MainProfile {
  ws: Characteristic;
  bs: Characteristic;
  s: Characteristic;
  t: Characteristic;
  ag: Characteristic;
  int: Characteristic;
  wp: Characteristic;
  fel: Characteristic;
}

export interface SecondaryProfile {
  a: Characteristic;
  w: Characteristic;
  sb: Characteristic;
  tb: Characteristic;
  m: Characteristic;
  mag: Characteristic;
  ip: Characteristic;
  fp: Characteristic;
}

/** Content from a book the caller has flagged disabled still renders, flagged inline. */
export interface DisabledBookFlag {
  disabledBookCode?: string;
}

export interface EnrichedSkill extends DisabledBookFlag {
  slug: string;
  name: string;
  specialisation?: string;
  characteristic: string;
  mastery?: string;
  /** Mastery plus always-on talent and special-rule bonuses, from the server. */
  bonus?: number;
  /** The total: characteristic + bonus, from the server. */
  effectiveValue?: number;
  description: string;
}

/** A result shown in a talent's or special rule's entry (server-computed): `skill` is null on a
 * characteristic line; `halved` marks an untrained basic skill. */
export interface TestLine {
  skill: string | null;
  characteristic: string;
  halved: boolean;
  bonus: number;
  total: number;
  condition: string | null;
}

export interface EnrichedTalent extends DisabledBookFlag {
  slug: string;
  name: string;
  description: string;
  lines?: TestLine[];
}

export interface WeaponQuality {
  name: string;
  description: string;
}

export interface EnrichedWeapon extends DisabledBookFlag {
  slug: string;
  name: string;
  /** `Melee` attacks on WS, `Missile` on BS. */
  class?: string;
  /** Resolved by the server; null when the creature has no SB (then `damageFormula` is shown). */
  damage: number | null;
  damageFormula: string;
  /** The weapon's own Special rule text, shown in its panel instead of the generic quality text. */
  specialRule?: string;
  qualities?: WeaponQuality[];
  reload?: string;
  range?: string;
  description?: string;
}

export interface EnrichedArmour extends DisabledBookFlag {
  slug: string;
  name: string;
  description?: string;
}

export interface EnrichedSpecialRule extends DisabledBookFlag {
  slug: string;
  name: string;
  description: string;
  lines?: TestLine[];
  /** The rule's test bonuses are all already counted in skill values (shown as a note). */
  allBonusesApplied?: boolean;
}

/** A spell or insanity: a disclosable row. `details` is the pre-joined facts line shown under the description. */
export interface EnrichedDetailEntry extends DisabledBookFlag {
  slug: string;
  name: string;
  description: string;
  details?: string;
  /** A spell's casting number, for the compact card's `Name (CN n)`. */
  castingNumber?: number;
}

export interface EnrichedTrapping extends DisabledBookFlag {
  slug: string;
  name: string;
  quantity: number;
}

export interface Money {
  gc: number;
  s: number;
  p: number;
}

export interface StatBlockData {
  slug: string;
  name: string;
  mainProfile: MainProfile;
  secondaryProfile: SecondaryProfile;
  skills: EnrichedSkill[];
  talents: EnrichedTalent[];
  specialRules: EnrichedSpecialRule[];
  armour: EnrichedArmour[];
  armourPoints?: string;
  /** Current Fate (saved characters only): the base FP in the profile, lowered by Burn Fate. */
  fate?: number;
  weapons: EnrichedWeapon[];
  /** The book's printed Slaughter Margin (`Challenging`), shown under the secondary profile. */
  slaughterMargin?: string;
  /** The Career line under the name: current career, then earlier ones (server-built). */
  career?: string;
  /** The compact card's italic line under the name (`Human, Watchman, Male`), server-built. */
  identity?: string;

  // Saved-character sections (story 24). Optional so bestiary and combatant callers render unchanged.
  spells?: EnrichedDetailEntry[];
  trappings?: EnrichedTrapping[];
  /** Printed as stored in the three denominations, even when all zero -- no carry or conversion. */
  money?: Money;
  insanities?: EnrichedDetailEntry[];
  /** Story 30a: `details` carries `Location: <hit location>`. */
  injuries?: EnrichedDetailEntry[];
}

/** Which descriptions the compact card shows (the export ticks). Skills are never described; special rules always are. */
export interface DescriptionTicks {
  talents: boolean;
  qualities: boolean;
  spells: boolean;
}
