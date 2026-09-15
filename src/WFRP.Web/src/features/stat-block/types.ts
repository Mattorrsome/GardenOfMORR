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
  effectiveValue?: number;
  description: string;
}

export interface EnrichedTalent extends DisabledBookFlag {
  slug: string;
  name: string;
  description: string;
}

export interface WeaponQuality {
  name: string;
  description: string;
}

export interface EnrichedWeapon extends DisabledBookFlag {
  slug: string;
  name: string;
  damage: string;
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
  weapons: EnrichedWeapon[];
}
