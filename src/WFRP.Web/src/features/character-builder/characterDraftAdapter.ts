import type { CharacterDraft } from '../../lib/schemas';
import type { EnrichedSkill, EnrichedTalent, StatBlockData } from '../stat-block/types';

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

/**
 * Draft -> `StatBlockData` (AD-12), for the pre-save generation wizard's live preview. Mirrors
 * `npcDraftAdapter.ts`'s `toStatBlockData` pattern exactly -- pure mapping, never a second
 * renderer -- with no career-choice-group skill/talent picks folded in differently: a PC's career
 * choices work the same way an NPC's do at generation time.
 */
export function toStatBlockData(draft: CharacterDraft, name: string): StatBlockData {
  const c = draft.characteristics;

  const racialSkills: EnrichedSkill[] = draft.racialSkills.map((s) => ({
    slug: s.skillSlug,
    name: titleCase(s.skillSlug),
    specialisation: s.specialisation ?? undefined,
    characteristic: s.characteristic,
    mastery: s.mastery > 0 ? `+${s.mastery}%` : undefined,
    effectiveValue: s.effectiveValue ?? undefined,
    description: '',
  }));

  const careerSkills: EnrichedSkill[] = draft.careerChoiceGroups
    .filter((g) => g.kind === 'skill' && g.chosenSlug)
    .map((g) => {
      const option = g.options.find((o) => o.slug === g.chosenSlug);
      return {
        slug: g.chosenSlug!,
        name: option?.label ?? g.chosenSlug!,
        characteristic: option?.characteristic ?? '',
        effectiveValue: g.chosenEffectiveValue ?? undefined,
        description: '',
      };
    });

  const racialTalents: EnrichedTalent[] = draft.racialTalents.map((t) => ({
    slug: t.talentSlug,
    name: titleCase(t.talentSlug),
    description: '',
  }));

  const randomTalents: EnrichedTalent[] = draft.randomTalents.map((slug) => ({
    slug,
    name: titleCase(slug),
    description: '',
  }));

  const chosenTalents: EnrichedTalent[] = draft.careerChoiceGroups
    .filter((g) => g.kind === 'talent' && g.chosenSlug)
    .map((g) => ({
      slug: g.chosenSlug!,
      name: g.options.find((o) => o.slug === g.chosenSlug)?.label ?? titleCase(g.chosenSlug!),
      description: '',
    }));

  return {
    slug: 'draft',
    name,
    mainProfile: { ws: c.ws, bs: c.bs, s: c.s, t: c.t, ag: c.ag, int: c.int, wp: c.wp, fel: c.fel },
    secondaryProfile: { a: c.a, w: c.w, sb: c.sb, tb: c.tb, m: c.m, mag: c.mag, ip: c.ip, fp: c.fp },
    skills: [...racialSkills, ...careerSkills],
    talents: [...racialTalents, ...randomTalents, ...chosenTalents],
    specialRules: [],
    armour: [],
    weapons: [],
  };
}

/**
 * Draft -> the `character.v2` document Save (`POST /api/characters`) expects, `kind: 'pc'`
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
    ...chosen('skill').map((slug) => ({ skillSlug: slug, spec: null, mastery: 0, source: `career:${draft.careerSlug}` })),
  ];

  const talents = dedupeTalents([
    ...draft.racialTalents.map((t) => ({ talentSlug: t.talentSlug, times: t.times, source: t.source })),
    ...draft.randomTalents.map((slug) => ({ talentSlug: slug, times: 1, source: 'table:2-4' })),
    ...chosen('talent').map((slug) => ({ talentSlug: slug, times: 1, source: `career:${draft.careerSlug}` })),
  ]);

  const trappings = chosen('trapping').map((slug) => ({ trappingSlug: slug, quantity: 1 }));

  return {
    schemaVersion: 2,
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
      ? [{ careerSlug: draft.careerSlug, completed: false, advancesTaken: draft.advances }]
      : [],
    freeAdvance: draft.freeAdvanceKey,
    skills,
    talents,
    equipment: { weapons: [], armour: [], trappings, money: { gc: 0, s: 0, p: 0 } },
    spells: [],
    vampire: null,
    insanities: [],
    injuries: [],
    state: { wounds: c.w ?? 0, insanity: 0, fate: c.fp ?? 0, fortune: c.fp ?? 0 },
    xp: { total: 0, spent: 0 },
    notes: '',
    shallyaMercyUsed: draft.shallyaMercyUsed,
  };
}

/**
 * A saved `character.v2` document -> `StatBlockData` (AD-12), for the post-save advancement
 * panel's live preview -- there is no enrichment endpoint for a saved character yet (out of this
 * story's Code Map), so `mainProfile`/`secondaryProfile` are computed as `base + advance`, the
 * single addition the schema itself names as the whole formula ("the current value is always
 * base + advance, computed, never persisted") -- the same order of complexity as AD-13's
 * whitelisted SB/TB, never a rules decision. Skills/talents render with a title-cased name and no
 * disclosure body, same degraded-but-honest rendering `npcDraftAdapter.ts` already established.
 */
export function documentToStatBlockData(document: Record<string, unknown>, name: string): StatBlockData {
  const base = (document.baseCharacteristics ?? {}) as Record<string, number | null>;
  const advances = (document.advances ?? {}) as Record<string, number>;
  const current = (key: string): number | null => {
    const b = base[key];
    return b === null || b === undefined ? null : b + (advances[key] ?? 0);
  };

  const skills = ((document.skills ?? []) as { skillSlug: string; specialisation?: string | null; mastery: number }[]).map(
    (s): EnrichedSkill => ({
      slug: s.skillSlug,
      name: titleCase(s.skillSlug),
      specialisation: s.specialisation ?? undefined,
      characteristic: '',
      mastery: s.mastery > 0 ? `+${s.mastery}%` : undefined,
      description: '',
    }),
  );

  const talents = ((document.talents ?? []) as { talentSlug: string }[]).map(
    (t): EnrichedTalent => ({ slug: t.talentSlug, name: titleCase(t.talentSlug), description: '' }),
  );

  return {
    slug: 'character',
    name,
    mainProfile: {
      ws: current('WS'), bs: current('BS'), s: current('S'), t: current('T'),
      ag: current('Ag'), int: current('Int'), wp: current('WP'), fel: current('Fel'),
    },
    secondaryProfile: {
      a: current('A'), w: current('W'),
      sb: base.S === null || base.S === undefined ? null : Math.floor((current('S') ?? 0) / 10),
      tb: base.T === null || base.T === undefined ? null : Math.floor((current('T') ?? 0) / 10),
      m: current('M'), mag: current('Mag'), ip: base.IP ?? null, fp: base.FP ?? null,
    },
    skills,
    talents,
    specialRules: [],
    armour: [],
    weapons: [],
  };
}
