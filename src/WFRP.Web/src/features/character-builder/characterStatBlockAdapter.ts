import type { CharacterStatBlock, DraftEquipment } from '../../lib/schemas';
import { spellDetails } from '../stat-block/spellDetails';
import type { StatBlockData } from '../stat-block/types';

/** `Name` or `Name (Craftsmanship)` -- Common is the unmarked default. */
function withCraftsmanship(name: string, craftsmanship: string): string {
  return craftsmanship === 'Common' ? name : `${name} (${craftsmanship})`;
}

/**
 * Weapons, armour and trappings as the stat block shows them -- the saved stat block's, and a
 * draft's chosen career trappings in the builders' previews (2026-11-18), so both read alike.
 * `uid` keeps each row's disclosure id unique within the block.
 */
export function equipmentToData(
  dto: DraftEquipment,
  uid: (slug: string) => string = (slug) => slug,
): Pick<StatBlockData, 'weapons' | 'armour' | 'trappings'> {
  const flag = (code: string | null) => ({ disabledBookCode: code ?? undefined });
  return {
    armour: dto.armour.map((a) => ({
      slug: uid(a.slug),
      name: withCraftsmanship(a.name, a.craftsmanship),
      description: [a.type, a.locationsCovered && `Covers ${a.locationsCovered}`, a.armourPoints !== null && `Armour Points ${a.armourPoints}`]
        .filter(Boolean)
        .join('. '),
      ...flag(a.disabledBookCode),
    })),
    weapons: dto.weapons.map((w) => ({
      slug: uid(w.slug),
      name: withCraftsmanship(w.name, w.craftsmanship),
      class: w.class,
      damage: w.damage,
      damageFormula: w.damageFormula,
      specialRule: w.specialRule ?? undefined,
      qualities: w.qualities.map((q) => ({ name: q.name, description: q.description })),
      reload: w.reload ?? undefined,
      range: w.range ?? undefined,
      ...flag(w.disabledBookCode),
    })),
    trappings: dto.trappings.map((t) => ({ slug: uid(t.slug), name: t.name, quantity: t.quantity, ...flag(t.disabledBookCode) })),
  };
}

/** A draft's chosen career trappings (server enrichment, 2026-11-18) as the builders' previews show
 * them; row ids are prefixed so they never collide with the entry's or each other's. */
export function careerEquipmentData(equipment: DraftEquipment | null): Pick<StatBlockData, 'weapons' | 'armour' | 'trappings'> {
  let n = 0;
  return equipment
    ? equipmentToData(equipment, (slug) => `career-${slug || 'text'}-${++n}`)
    : { weapons: [], armour: [], trappings: [] };
}

/**
 * `GET /api/characters/{id}/statblock` -> `StatBlockData` (AD-12): the ONE mapping for a saved
 * character, shared by the builder's post-save preview and the print route (`export.md` reads the
 * same projection server-side). Pure and total -- a null characteristic or effective value stays
 * absent, never `0` (AD-14); the server has already resolved every slug (or kept a title-cased
 * name for one that no longer resolves), so nothing here invents a name.
 *
 * Row ids are the slug, made unique across the whole block: the same skill taken with two
 * specialisations, or two identical daggers, must not share a disclosure id.
 */
export function characterStatBlockToData(dto: CharacterStatBlock): StatBlockData {
  const c = dto.characteristics;
  const seen = new Map<string, number>();
  const uid = (slug: string) => {
    const n = (seen.get(slug) ?? 0) + 1;
    seen.set(slug, n);
    return n === 1 ? slug : `${slug}-${n}`;
  };
  const flag = (code: string | null) => ({ disabledBookCode: code ?? undefined });

  return {
    slug: 'character',
    name: dto.name,
    career: dto.career ?? undefined,
    identity: dto.identity ?? undefined,
    armourPoints: dto.armourPoints ?? undefined,
    fate: dto.fate ?? undefined,
    mainProfile: { ws: c.ws, bs: c.bs, s: c.s, t: c.t, ag: c.ag, int: c.int, wp: c.wp, fel: c.fel },
    secondaryProfile: { a: c.a, w: c.w, sb: c.sb, tb: c.tb, m: c.m, mag: c.mag, ip: c.ip, fp: c.fp },
    skills: dto.skills.map((s) => ({
      slug: uid(s.slug),
      name: s.name,
      specialisation: s.specialisation ?? undefined,
      characteristic: s.characteristic,
      mastery: s.mastery > 0 ? `+${s.mastery}%` : undefined,
      bonus: s.bonus,
      effectiveValue: s.effectiveValue ?? undefined,
      description: s.description,
      ...flag(s.disabledBookCode),
    })),
    talents: dto.talents.map((t) => ({
      slug: uid(t.slug),
      name: t.times > 1 ? `${t.name} ×${t.times}` : t.name,
      description: t.description,
      lines: t.lines,
      ...flag(t.disabledBookCode),
    })),
    specialRules: dto.specialRules.map((r) => ({ slug: uid(r.slug), name: r.name, description: r.text, lines: r.lines })),
    ...equipmentToData(dto, uid),
    spells: [
      ...dto.spells.map((s) => ({
        slug: uid(s.slug),
        name: s.name,
        description: s.description,
        details: spellDetails(s),
        castingNumber: s.castingNumber ?? undefined,
        ...flag(s.disabledBookCode),
      })),
      // Then a bestiary entry's lores: one flat row per spell, lore name leading (as the bestiary page).
      ...dto.lores.flatMap((l) => l.spells).map((s) => ({
        slug: uid(s.slug),
        name: s.name,
        description: s.description,
        details: [s.lore, spellDetails(s)].join(' · '),
        castingNumber: s.castingNumber,
      })),
    ],
    money: dto.money,
    insanities: dto.insanities.map((i) => ({
      slug: uid(i.slug),
      name: i.name,
      description: i.description,
      details: i.gainedFrom ? `Gained from: ${i.gainedFrom}` : undefined,
      ...flag(i.disabledBookCode),
    })),
    injuries: dto.injuries.map((i) => ({
      slug: uid(i.slug),
      name: i.name,
      description: i.description,
      details: `Location: ${i.location}`,
      ...flag(i.disabledBookCode),
    })),
  };
}
