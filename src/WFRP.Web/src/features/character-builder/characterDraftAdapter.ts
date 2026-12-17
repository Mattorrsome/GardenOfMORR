import type { CharacterDraft } from '../../lib/schemas';
import type { EnrichedSkill, EnrichedTalent, StatBlockData } from '../stat-block/types';
import { chosenOption, fromCharacterDocument as npcFromCharacterDocument, withCareerTrappings, type Equipment } from '../npc-maker/npcDraftAdapter';
export { mergeForSave } from '../npc-maker/npcDraftAdapter';
import { entryId } from '../stat-block/StatBlock';
import { careerEquipmentData } from './characterStatBlockAdapter';

/** The empty draft `/characters/new`'s "from scratch" entry path starts from -- mirrors the API's
 * own `EmptyDraft()` (`CharacterGenerationEndpoints.cs`), and `npcDraftAdapter.ts`'s
 * `EMPTY_NPC_DRAFT` minus `vampire`/`advanceCount` (a PC has neither). */
export const EMPTY_CHARACTER_DRAFT: CharacterDraft = {
  sex: null,
  race: null,
  characteristics: {
    ws: null, bs: null, s: null, t: null, ag: null, int: null, wp: null, fel: null,
    a: null, w: null, sb: null, tb: null, m: null, mag: null, ip: null, fp: null,
  },
  characteristicRolls: {},
  randomTalents: [],
  racialSkills: [],
  racialTalents: [],
  careerSlug: null,
  careerName: null,
  rolledCareerSlug: null,
  careerChoiceGroups: [],
  unresolvedGroupCount: 0,
  freeAdvanceKey: null,
  shallyaMercyUsed: false,
  pendingShallyaMercyOffer: null,
  advances: {},
  staleSteps: [],
  staleReasons: {},
  talentLines: {},
  ruleTexts: {},
  current: null,
  careerEquipment: null,
  profile: null,
  startingGc: null,
  startingKit: [],
};

/** `slug-case` -> `Title Case`, same convention `npcDraftAdapter.ts` uses for a slug the draft
 * doesn't carry a display name for. */
function titleCase(slug: string): string {
  return slug
    .split('-')
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function dedupeTalents<T extends { talentSlug: string; times: number; source: string }>(entries: T[]): T[] {
  const merged = new Map<string, T>();
  for (const entry of entries) {
    const key = `${entry.talentSlug}::${entry.source}`;
    const existing = merged.get(key);
    merged.set(key, existing ? { ...existing, times: existing.times + entry.times } : entry);
  }
  return [...merged.values()];
}

/** `held` plus the universal starting kit: weapons always added, trappings merged by slug (quantities
 * summed), a text line only if not already there. Only a new PC's first save passes a non-empty kit. */
export function withStartingKit(kit: CharacterDraft['startingKit'], held: Equipment): Equipment {
  const out: Equipment = { weapons: [...held.weapons], armour: [...held.armour], trappings: held.trappings.map((t) => ({ ...t })), textTrappings: [...held.textTrappings] };
  for (const item of kit) {
    if (item.kind === 'weapon') out.weapons.push({ weaponSlug: item.slug!, craftsmanship: 'Common', equipped: false });
    else if (item.kind === 'trapping') {
      const have = out.trappings.find((t) => t.trappingSlug === item.slug);
      if (have) have.quantity += item.quantity;
      else out.trappings.push({ trappingSlug: item.slug!, quantity: item.quantity });
    } else if (!out.textTrappings.some((t) => t.text === item.name)) out.textTrappings.push({ text: item.name, quantity: item.quantity });
  }
  return out;
}

/**
 * Draft -> `StatBlockData` (AD-12), for the pre-save generation wizard's live preview. Mirrors
 * `npcDraftAdapter.ts`'s `toStatBlockData` pattern exactly -- pure mapping, never a second
 * renderer -- with no career-choice-group skill/talent picks folded in differently: a PC's career
 * choices work the same way an NPC's do at generation time.
 */
export function toStatBlockData(draft: CharacterDraft, name: string): StatBlockData {
  // The server's current profile when it has sent one; never computed here (AD-13).
  const c = draft.current ?? draft.characteristics;
  // The server's name and rule text (AD-13 enrichment); a title-cased slug and no panel without one.
  const text = (kind: 'skill' | 'talent', slug: string) => draft.ruleTexts[`${kind}:${slug}`];
  const talent = (slug: string, label?: string): EnrichedTalent => ({
    slug,
    name: text('talent', slug)?.name ?? label ?? titleCase(slug),
    description: text('talent', slug)?.description ?? '',
    lines: draft.talentLines[slug],
  });

  const racialSkills: EnrichedSkill[] = draft.racialSkills.map((s) => ({
    slug: s.skillSlug,
    name: text('skill', s.skillSlug)?.name ?? titleCase(s.skillSlug),
    specialisation: s.specialisation ?? undefined,
    characteristic: s.characteristic,
    mastery: s.mastery > 0 ? `+${s.mastery}%` : undefined,
    bonus: s.bonus,
    effectiveValue: s.effectiveValue ?? undefined,
    description: text('skill', s.skillSlug)?.description ?? '',
  }));

  const careerSkills: EnrichedSkill[] = draft.careerChoiceGroups
    .filter((g) => g.kind === 'skill' && g.chosenSlug)
    .map((g) => {
      const option = chosenOption(g);
      const specialisation = option?.specialisation ?? undefined;
      return {
        slug: option?.slug ?? g.chosenSlug!,
        // The label already carries the specialisation; the display name adds it back once.
        name: text('skill', option?.slug ?? g.chosenSlug!)?.name
          ?? (specialisation ? titleCase(option!.slug) : option?.label ?? g.chosenSlug!),
        specialisation,
        characteristic: option?.characteristic ?? '',
        bonus: g.chosenBonus,
        effectiveValue: g.chosenEffectiveValue ?? undefined,
        description: text('skill', option?.slug ?? g.chosenSlug!)?.description ?? '',
      };
    });

  const racialTalents = draft.racialTalents.map((t) => talent(t.talentSlug));
  const randomTalents = draft.randomTalents.map((slug) => talent(slug));
  const chosenTalents = draft.careerChoiceGroups
    .filter((g) => g.kind === 'talent' && g.chosenSlug)
    .map((g) => talent(g.chosenSlug!, g.options.find((o) => o.slug === g.chosenSlug)?.label));

  return {
    slug: 'draft',
    name,
    mainProfile: { ws: c.ws, bs: c.bs, s: c.s, t: c.t, ag: c.ag, int: c.int, wp: c.wp, fel: c.fel },
    secondaryProfile: { a: c.a, w: c.w, sb: c.sb, tb: c.tb, m: c.m, mag: c.mag, ip: c.ip, fp: c.fp },
    // One row per skill: a career pick of a racial skill is folded into the racial row's total by the server.
    skills: [...racialSkills, ...careerSkills].filter((s, i, all) => all.findIndex((o) => entryId(o) === entryId(s)) === i),
    talents: [...racialTalents, ...randomTalents, ...chosenTalents],
    specialRules: [],
    // The starting career's trapping picks, as the server sent them (2026-11-18).
    ...careerEquipmentData(draft.careerEquipment),
  };
}

/**
 * Draft -> the `character.v3` document Save (`POST /api/characters`) expects, `kind: 'pc'`
 * (mirrors `npcDraftAdapter.ts`'s `toCharacterDocument`, `kind: 'npc'` swapped for the one PC
 * value). Unresolved career choice groups are simply absent, never blocking (this story's own
 * rule, same as story 17's).
 */
export function toCharacterDocument(draft: CharacterDraft, name: string, books: string[]) {
  const c = draft.characteristics;
  const chosen = (kind: 'skill' | 'talent' | 'trapping') =>
    draft.careerChoiceGroups.filter((g) => g.kind === kind && g.chosenSlug).map((g) => g.chosenSlug!);

  const skills = [
    ...draft.racialSkills.map((s) => ({
      skillSlug: s.skillSlug,
      spec: s.specialisation,
      mastery: s.mastery,
      source: s.source,
    })),
    // The option carries its own specialisation (DW-46) -- the client copies it, never guesses one.
    ...draft.careerChoiceGroups
      .filter((g) => g.kind === 'skill' && g.chosenSlug)
      .map((g) => ({
        skillSlug: chosenOption(g)?.slug ?? g.chosenSlug!,
        spec: chosenOption(g)?.specialisation ?? null,
        mastery: 0,
        source: `career:${draft.careerSlug}`,
      })),
  ];

  const talents = dedupeTalents([
    ...draft.racialTalents.map((t) => ({ talentSlug: t.talentSlug, times: t.times, source: t.source })),
    ...draft.randomTalents.map((slug) => ({ talentSlug: slug, times: 1, source: 'table:2-4' })),
    ...chosen('talent').map((slug) => ({ talentSlug: slug, times: 1, source: `career:${draft.careerSlug}` })),
  ]);

  // The starting career's trapping picks: linked rows into equipment, the rest as text (2026-11-17).
  const equipment = withStartingKit(draft.startingKit, withCareerTrappings(draft.careerChoiceGroups, { weapons: [], armour: [], trappings: [], textTrappings: [] }));

  return {
    schemaVersion: 4,
    name,
    kind: 'pc' as const,
    race: draft.race,
    sex: draft.sex,
    books,
    baseCharacteristics: {
      WS: c.ws, BS: c.bs, S: c.s, T: c.t, Ag: c.ag, Int: c.int, WP: c.wp, Fel: c.fel,
      A: c.a, W: c.w, M: c.m, Mag: c.mag, IP: c.ip, FP: c.fp,
    },
    advances: draft.advances,
    careerHistory: draft.careerSlug
      ? [{ careerSlug: draft.careerSlug, completed: false, advancesTaken: draft.advances, purchases: [] }]
      : [],
    freeAdvance: draft.freeAdvanceKey,
    skills,
    talents,
    equipment: { weapons: equipment.weapons, armour: equipment.armour, trappings: equipment.trappings, money: { gc: draft.startingGc ?? 0, s: 0, p: 0 } },
    spells: [],
    vampire: null,
    insanities: [],
    injuries: [],
    // Full wounds: the current W, which a Starting Profile talent (Hardy) raises (2026-11-17).
    state: { wounds: draft.current?.w ?? c.w ?? 0, insanity: 0, fate: c.fp ?? 0, fortune: c.fp ?? 0 },
    xp: { total: 0, spent: 0 },
    notes: '',
    shallyaMercyUsed: draft.shallyaMercyUsed,
    statBlockSlug: null,
    textTrappings: equipment.textTrappings,
  };
}


/** A saved PC document -> its step draft, for `/characters/:id` reopening the nine steps. The NPC
 * reader already covers every creation field a PC shares; this drops its NPC-only fields and takes
 * the starting career (step 7) from the first career entry, not the current one. Career-choice
 * picks come back through `careerPicksFromDocument` + `selectionsForPicks`, like the NPC page. */
export function fromCharacterDocument(doc: Record<string, unknown>): CharacterDraft {
  // `current` is server enrichment: null until the reopened draft is regenerated.
  const { vampire: _v, advanceCount: _a, careerKind: _k, statBlockSlug: _s, entry: _e, current: _c, ...draft } = npcFromCharacterDocument(doc);
  const starting = (doc.careerHistory as { careerSlug: string }[] | undefined)?.[0]?.careerSlug ?? null;
  return { ...draft, careerSlug: starting, careerName: starting ? titleCase(starting) : null, current: null,
    // The saved money is the truth; the kit is already in the saved equipment, never re-added.
    startingGc: (doc.equipment as { money?: { gc?: number } } | undefined)?.money?.gc ?? null, startingKit: [] };
}

/**
 * True once the saved character has anything bought through `POST /api/characters/{id}/advance` -- what
 * `CharacterEndpoints.ApplyOutcome` writes that `toCharacterDocument` never does:
 * - `xp.spent > 0`: every paid purchase (characteristic, skill, mastery, talent, special training,
 *   career entry) adds its cost here.
 * - a second `careerHistory` entry: `CareerEntry` appends one.
 * - any logged purchase (`careerHistory[].purchases`, saved character v4): the server's own lock
 *   (`CreationLock`) -- the only signal for an NPC, whose purchases cost 0 xp.
 * - `careerHistory[0].advancesTaken` naming any characteristic but the Free Advance: creation writes
 *   only that one there; a characteristic purchase adds to it. Redundant with xp today, kept so an
 *   advance survives a hand-edited/refunded xp total.
 * Deliberately not a signal: a Free Advance bought after save costs 0 xp and writes `freeAdvance`
 * plus the same one `advancesTaken` entry step 9 writes at creation -- byte-identical to a creation
 * pick, and it is step 9, so the steps stay open.
 */
export function isCreationLocked(doc: Record<string, unknown>): boolean {
  const spent = (doc.xp as { spent?: number } | undefined)?.spent ?? 0;
  const history = (doc.careerHistory as { advancesTaken?: Record<string, number>; purchases?: unknown[] }[] | undefined) ?? [];
  const taken = Object.keys(history[0]?.advancesTaken ?? {});
  return spent > 0 || history.length > 1 || history.some((h) => (h.purchases?.length ?? 0) > 0) || taken.some((key) => key !== doc.freeAdvance);
}

