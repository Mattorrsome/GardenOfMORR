import type { StatBlockDetail } from '../../lib/schemas';
import type {
  EnrichedArmour,
  EnrichedDetailEntry,
  EnrichedSkill,
  EnrichedSpecialRule,
  EnrichedTalent,
  EnrichedWeapon,
  StatBlockData,
} from '../stat-block/types';
import { spellDetails } from '../stat-block/spellDetails';

/**
 * `StatBlockDetailDto` (server, nullable characteristics per AD-14) and `StatBlockData` (the
 * story-11 renderer's prop, camelCase nested profiles) are different shapes by design — this is a
 * pure mapping, not a second source of truth. It must never coalesce a null characteristic or
 * effective value to a default; the en-dash/absent distinction has to survive the trip unchanged.
 */
export function toStatBlockData(dto: StatBlockDetail): StatBlockData {
  const c = dto.characteristics;

  const skills: EnrichedSkill[] = dto.skills.map((s) => ({
    slug: s.slug,
    name: s.name,
    specialisation: s.specialisation ?? undefined,
    characteristic: s.characteristic,
    mastery: `+${s.mastery}%`,
    bonus: s.bonus,
    effectiveValue: s.effectiveValue ?? undefined,
    description: s.description,
  }));

  const talents: EnrichedTalent[] = dto.talents.map((t) => ({
    slug: t.slug,
    name: t.name,
    description: t.description,
    lines: t.lines,
  }));

  return {
    slug: dto.slug,
    name: dto.name,
    mainProfile: { ws: c.ws, bs: c.bs, s: c.s, t: c.t, ag: c.ag, int: c.int, wp: c.wp, fel: c.fel },
    secondaryProfile: { a: c.a, w: c.w, sb: c.sb, tb: c.tb, m: c.m, mag: c.mag, ip: c.ip, fp: c.fp },
    skills,
    talents,
    ...entryContent(dto),
  };
}

/** A stat block's special rules, armour, weapons and spells as renderer rows -- shared with the
 * NPC Maker preview of a bestiary-seeded draft (its `entry`). */
export function entryContent(
  dto: Pick<StatBlockDetail, 'slug' | 'specialRules' | 'armour' | 'weapons' | 'lores' | 'spells'>,
): Pick<StatBlockData, 'specialRules' | 'armour' | 'armourPoints' | 'weapons' | 'spells'> {
  const specialRules: EnrichedSpecialRule[] = dto.specialRules.map((r) => ({
    slug: r.slug,
    name: r.name,
    description: r.text,
    lines: r.lines,
    // Every bonus folded into a skill value: the server surfaced no line for any of them.
    allBonusesApplied: r.hasTestBonuses && r.lines.length === 0,
  }));

  // Story 30b: one flat row per spell -- each lore's spells, then the single spells -- its lore
  // name leading the facts line. No grouped lore section (AD-12, one renderer).
  const spells: EnrichedDetailEntry[] = [...dto.lores.flatMap((l) => l.spells), ...dto.spells].map((s) => ({
    slug: s.slug,
    name: s.name,
    description: s.description,
    details: [s.lore, spellDetails(s)].join(' · '),
  }));

  const armour: EnrichedArmour[] = dto.armour.map((a, i) => ({
    slug: `${dto.slug}-armour-${i}`,
    name: a.armourText,
  }));

  const weapons: EnrichedWeapon[] = dto.weapons.map((w) => ({
    slug: w.slug,
    // Server-built (RulesEnrichment): "(… etc.)" example list dropped, note appended.
    name: w.displayName,
    class: w.class,
    damage: w.damage,
    damageFormula: w.damageFormula,
    specialRule: w.specialRule ?? undefined,
    qualities: w.qualities.map((q) => ({ name: q.name, description: q.description })),
    reload: w.reload ?? undefined,
    range: w.range ?? undefined,
    description: describeQualities(w.qualities, w.specialRule),
  }));

  const apTotals = dto.armour.reduce(
    (acc, a) => ({
      head: acc.head + a.apHead,
      arms: acc.arms + a.apArms,
      body: acc.body + a.apBody,
      legs: acc.legs + a.apLegs,
    }),
    { head: 0, arms: 0, body: 0, legs: 0 },
  );

  return {
    specialRules,
    armour,
    armourPoints:
      dto.armour.length > 0
        ? `Head ${apTotals.head}, Arms ${apTotals.arms}, Body ${apTotals.body}, Legs ${apTotals.legs}`
        : undefined,
    weapons,
    spells,
  };
}

/** Undefined without qualities, so a plain weapon stays a plain name, not a disclosure. */
function describeQualities(qualities: { name: string; description: string }[], specialRule: string | null): string | undefined {
  // The Special rule has its own always-visible line, so its generic "see the description" text is dropped.
  const shown = qualities.filter((q) => !(specialRule && q.name === 'Special'));
  return shown.length > 0 ? shown.map((q) => `${q.name}: ${q.description}`).join(' ') : undefined;
}
