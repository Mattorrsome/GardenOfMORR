import type { NpcChoiceGroup, NpcDraft, StatBlockDetail } from '../../lib/schemas';
import type { EnrichedSkill, EnrichedTalent, StatBlockData } from '../stat-block/types';
import { entryContent } from '../bestiary/StatBlockAdapter';
import { careerEquipmentData } from '../character-builder/characterStatBlockAdapter';
import { entryId } from '../stat-block/StatBlock';

/** The empty draft every "from scratch" entry path starts from -- mirrors the API's own
 * `EmptyDraft()` (`NpcGenerationEndpoints.cs`). */
export const EMPTY_NPC_DRAFT: NpcDraft = {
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
  advanceCount: 0,
  advances: {},
  staleSteps: [],
  staleReasons: {},
  talentLines: {},
  ruleTexts: {},
  vampire: null,
  careerKind: null,
  statBlockSlug: null,
  entry: null,
  current: null,
  careerEquipment: null,
  profile: null,
};

/**
 * Entry paths "From a bestiary entry" and "From a NPC template" (both
 * are just a `StatBlock` row, `frontend.md` §2): seeds race, characteristics and career, and
 * records `statBlockSlug` -- the server rebuilds the entry's own skills/talents/weapons/armour/
 * rules/lores/spells (`draft.entry`) from it on every generate call, so they are not copied here.
 */
export function fromStatBlockDetail(detail: StatBlockDetail): NpcDraft {
  const c = detail.characteristics;
  return {
    ...EMPTY_NPC_DRAFT,
    race: detail.race?.slug ?? null,
    characteristics: {
      ws: c.ws, bs: c.bs, s: c.s, t: c.t, ag: c.ag, int: c.int, wp: c.wp, fel: c.fel,
      a: c.a, w: c.w, sb: c.sb, tb: c.tb, m: c.m, mag: c.mag, ip: c.ip, fp: c.fp,
    },
    careerSlug: detail.career?.slug ?? null,
    // `StatBlockSummary`'s `career` ref carries only `{ slug, kind }` -- no display name -- so
    // title-casing the slug is the best honest fill; matches the roll/override path, which stores
    // the career row's real `Name`.
    careerName: detail.career ? titleCase(detail.career.slug) : null,
    statBlockSlug: detail.slug,
  };
}

/** Best-effort rehydration of an already-saved `character.v3` document back into a draft, for
 * `/npcs/:id` reopening a saved NPC to keep adjusting it. `ponytail:` covers the fields the nine
 * steps themselves produce (race/sex/characteristics/career/advances/freeAdvance/shallyaMercyUsed,
 * racial and random skills/talents); career picks come back through `careerPicksFromDocument`.
 * Skills/talents bought outside generation (Special Training, manual edits) do not round-trip back
 * into a step -- they stay on the saved document and simply are not
 * re-shown as part of a step. Upgrade path: a dedicated character->draft reconciliation once the
 * Character Builder (story 18+) needs the same round trip for PCs.
 */
export function fromCharacterDocument(doc: Record<string, unknown>): NpcDraft {
  const bc = (doc.baseCharacteristics ?? {}) as Record<string, number | null>;
  const careerHistory = (doc.careerHistory as { careerSlug: string }[] | undefined) ?? [];
  const lastCareer = careerHistory.at(-1)?.careerSlug ?? null;
  const { skills, talents } = docSkillsAndTalents(doc);
  return {
    ...EMPTY_NPC_DRAFT,
    // The server re-totals these (and fills each skill's characteristic) on the next generate call.
    racialSkills: skills
      .filter((s) => s.source.startsWith('race:'))
      .map((s) => ({ skillSlug: s.skillSlug, specialisation: s.spec, mastery: s.mastery, source: s.source, characteristic: '', effectiveValue: null, bonus: 0 })),
    racialTalents: talents.filter((t) => t.source.startsWith('race:')),
    randomTalents: talents.filter((t) => t.source === 'table:2-4').flatMap((t) => Array<string>(t.times).fill(t.talentSlug)),
    sex: (doc.sex as string | undefined) ?? null,
    race: (doc.race as string | undefined) ?? null,
    characteristics: {
      ws: bc.WS ?? null, bs: bc.BS ?? null, s: bc.S ?? null, t: bc.T ?? null,
      ag: bc.Ag ?? null, int: bc.Int ?? null, wp: bc.WP ?? null, fel: bc.Fel ?? null,
      a: bc.A ?? null, w: bc.W ?? null, sb: null, tb: null, m: bc.M ?? null,
      mag: bc.Mag ?? null, ip: bc.IP ?? null, fp: bc.FP ?? null,
    },
    careerSlug: lastCareer,
    // Only the slug survives on a saved document (`careerHistory[].careerSlug`) -- title-case it
    // for the same reason `fromStatBlockDetail` does, rather than showing the raw slug.
    careerName: lastCareer ? titleCase(lastCareer) : null,
    freeAdvanceKey: (doc.freeAdvance as string | null | undefined) ?? null,
    advances: (doc.advances as Record<string, number> | undefined) ?? {},
    shallyaMercyUsed: Boolean(doc.shallyaMercyUsed),
    // The server reloads the entry's content from this slug on the next generate call.
    statBlockSlug: (doc.statBlockSlug as string | null | undefined) ?? null,
  };
}

function docSkillsAndTalents(doc: Record<string, unknown>) {
  return {
    skills: (doc.skills as { skillSlug: string; spec: string | null; mastery: number; source: string }[] | undefined) ?? [],
    talents: (doc.talents as NpcDraft['racialTalents'] | undefined) ?? [],
  };
}

/** A group's chosen option. `chosenSlug` is the option's identity (`entryId`: slug, plus its
 * specialisation when it has one), since a group can offer one skill twice with different ones. */
export function chosenOption(g: NpcChoiceGroup) {
  return g.options.find((o) => entryId(o) === g.chosenSlug);
}

/** `key` is the option identity a selection names (`entryId`). */
type CareerPick = { kind: 'skill' | 'talent' | 'trapping'; key: string };

/** A saved NPC's career-choice picks: skills/talents sourced `career:`, and everything it holds,
 * keyed by kind (`trapping:`/`weapon:`/`armour:` slug, `text:` text) so a trapping option is
 * matched back by all it links (2026-11-17). Groups are rebuilt by the server on reopen; these
 * are matched back onto them by `selectionsForPicks`. */
export function careerPicksFromDocument(doc: Record<string, unknown>): CareerPick[] {
  const { skills, talents } = docSkillsAndTalents(doc);
  const equipment = (doc.equipment as Partial<Pick<Equipment, 'trappings' | 'weapons' | 'armour'>> | undefined) ?? {};
  const textTrappings = (doc.textTrappings as { text: string }[] | undefined) ?? [];
  const held = (key: string) => ({ kind: 'trapping' as const, key });
  return [
    ...skills.filter((s) => s.source.startsWith('career:')).map((s) => ({ kind: 'skill' as const, key: entryId({ slug: s.skillSlug, specialisation: s.spec }) })),
    ...talents.filter((t) => t.source.startsWith('career:')).map((t) => ({ kind: 'talent' as const, key: t.talentSlug })),
    ...(equipment.trappings ?? []).map((t) => held(`trapping:${t.trappingSlug}`)),
    ...(equipment.weapons ?? []).map((w) => held(`weapon:${w.weaponSlug}`)),
    ...(equipment.armour ?? []).map((a) => held(`armour:${a.armourSlug}`)),
    ...textTrappings.map((t) => held(`text:${t.text}`)),
  ];
}

/** `careerChoiceSelections` for the server: each multi-option skill/talent group gets the first
 * unused pick of its kind among its options -- a pick is used at most once, so two groups offering
 * it don't both take it. A trapping group gets its first option the character holds in full: every
 * linked row and the text they leave over, or the option's own text. */
export function selectionsForPicks(groups: NpcChoiceGroup[], picks: CareerPick[]): Record<string, string> {
  const unused = picks.filter((p) => p.kind !== 'trapping');
  const take = (g: NpcChoiceGroup) => {
    const i = unused.findIndex((p) => p.kind === g.kind && g.options.some((o) => entryId(o) === p.key));
    return i < 0 ? null : unused.splice(i, 1)[0].key;
  };
  const held = new Set(picks.filter((p) => p.kind === 'trapping').map((p) => p.key));
  // An option's own text counts too: a pick saved before its option was linked holds only that.
  const isHeld = (o: NpcChoiceGroup['options'][number]) =>
    held.has(o.slug) ||
    (!!o.items?.length && o.items.every((i) => held.has(`${i.kind}:${i.slug}`)) && (!o.remainder || held.has(`text:${o.remainder}`)));
  // A single-option group resolves itself, but its pick is in the document too: claim it first,
  // or a multi-option group offering the same skill would take it in place of its own pick.
  for (const g of groups.filter((g) => g.options.length === 1 && g.kind !== 'trapping')) take(g);
  const selections: Record<string, string> = {};
  for (const g of groups.filter((g) => g.options.length > 1)) {
    const heldOption = g.kind === 'trapping' ? g.options.find(isHeld) : undefined;
    const key = g.kind === 'trapping' ? (heldOption ? entryId(heldOption) : null) : take(g);
    if (key !== null) selections[`${g.kind}:${g.groupIndex}`] = key;
  }
  return selections;
}

/** The equipment a character document carries (character.v3), plus its text trappings. */
export type Equipment = {
  weapons: { weaponSlug: string; craftsmanship: string; equipped: boolean }[];
  armour: { armourSlug: string; craftsmanship: string }[];
  trappings: { trappingSlug: string; quantity: number }[];
  textTrappings: { text: string; quantity: number }[];
};

/**
 * `held` plus what the chosen career trapping options give (2026-11-17): linked rows into
 * equipment (a career weapon is carried, not in hand), and the printed text the links leave over
 * -- or an unlinked option's whole text -- as a text trapping. An item or text already there is
 * not added again; the text already carries any printed count, so it is quantity 1.
 */
export function withCareerTrappings(groups: NpcChoiceGroup[], held: Equipment): Equipment {
  const out: Equipment = { weapons: [...held.weapons], armour: [...held.armour], trappings: [...held.trappings], textTrappings: [...held.textTrappings] };
  const addText = (text: string) => {
    if (!out.textTrappings.some((t) => t.text === text)) out.textTrappings.push({ text, quantity: 1 });
  };
  for (const option of groups.filter((g) => g.kind === 'trapping').map(chosenOption)) {
    if (!option) continue;
    if (!option.items?.length) {
      addText(option.slug.startsWith('text:') ? option.slug.slice('text:'.length) : option.label);
      continue;
    }
    for (const item of option.items) {
      const craftsmanship = item.craftsmanship ?? 'Common';
      if (item.kind === 'weapon' && !out.weapons.some((w) => w.weaponSlug === item.slug)) {
        out.weapons.push({ weaponSlug: item.slug, craftsmanship, equipped: false });
      } else if (item.kind === 'armour' && !out.armour.some((a) => a.armourSlug === item.slug)) {
        out.armour.push({ armourSlug: item.slug, craftsmanship });
      } else if (item.kind === 'trapping' && !out.trappings.some((t) => t.trappingSlug === item.slug)) {
        out.trappings.push({ trappingSlug: item.slug, quantity: item.quantity });
      }
    }
    if (option.remainder) addText(option.remainder);
  }
  return out;
}

/** Merges same-`talentSlug`-same-`source` entries into one with `times` summed -- the same talent
 * rolled twice off table 2-4 is legal (story 16) but would otherwise be two byte-identical
 * document rows, which `character.v2.schema.json`'s `uniqueItems` on `talents` refuses. */
function dedupeTalents<T extends { talentSlug: string; times: number; source: string }>(entries: T[]): T[] {
  const merged = new Map<string, T>();
  for (const entry of entries) {
    const key = `${entry.talentSlug}::${entry.source}`;
    const existing = merged.get(key);
    merged.set(key, existing ? { ...existing, times: existing.times + entry.times } : entry);
  }
  return [...merged.values()];
}

/** `male` -> `Male`: a lowercase rules value shown as a label. */
export function capitalise(s: string): string {
  return s.length > 0 ? s[0].toUpperCase() + s.slice(1) : s;
}

const CHARACTERISTIC_NAMES: Record<string, string> = {
  WS: 'Weapon Skill', BS: 'Ballistic Skill', S: 'Strength', T: 'Toughness', Ag: 'Agility', Int: 'Intelligence',
  WP: 'Will Power', Fel: 'Fellowship', A: 'Attacks', W: 'Wounds', M: 'Movement', Mag: 'Magic',
};

/** `T` -> `Toughness (T)`; an unknown key is returned as-is. */
export function characteristicLabel(key: string): string {
  const name = CHARACTERISTIC_NAMES[key];
  return name ? `${name} (${key})` : key;
}

/** `slug-case` -> `Title Case`, for the names the draft doesn't carry yet (see module doc). */
export function titleCase(slug: string): string {
  return slug
    .split('-')
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

/**
 * Draft → `StatBlockData` (AD-12): the live preview reuses the exact story-11 `StatBlock`
 * component, mirroring `StatBlockAdapter.ts`'s division of labour -- pure mapping, never a second
 * renderer.
 *
 * `NpcDraftDto` (the generation endpoint's wire shape) carries slugs, not the full enrichment
 * (name/description/effective value) `StatBlockDetailDto` carries -- the endpoint is a stateless
 * roll/resolve service, not a second `/statblocks/{slug}` lookup for every name on every call.
 * Skills/talents/spells the draft names therefore render here with a title-cased name and no
 * disclosure body (never invented prose); `StatBlock`'s `LabelRow` already renders a plain span
 * rather than a `Disclosure` when `description` is absent, so this degrades honestly rather than
 * fabricating rule text. Full enrichment is what the saved character view (existing
 * `/api/statblocks/{slug}` / `/api/characters/{id}` reads) already provides once the NPC is saved.
 */
export function toStatBlockData(draft: NpcDraft, name: string): StatBlockData {
  // The server's base-plus-advances profile when it has sent one; never computed here (AD-13).
  const c = draft.current ?? draft.characteristics;

  const entry = draft.entry;
  // The server's name and rule text (AD-13 enrichment); a title-cased slug and no panel without one.
  const text = (kind: 'skill' | 'talent', slug: string) => draft.ruleTexts[`${kind}:${slug}`];
  const talent = (slug: string): EnrichedTalent => ({
    slug,
    name: text('talent', slug)?.name ?? titleCase(slug),
    description: text('talent', slug)?.description ?? '',
    lines: draft.talentLines[slug],
  });
  const toSkill = (s: NpcDraft['racialSkills'][number]): EnrichedSkill => ({
    slug: s.skillSlug,
    name: text('skill', s.skillSlug)?.name ?? titleCase(s.skillSlug),
    specialisation: s.specialisation ?? undefined,
    characteristic: s.characteristic,
    mastery: s.mastery > 0 ? `+${s.mastery}%` : undefined,
    bonus: s.bonus,
    effectiveValue: s.effectiveValue ?? undefined,
    description: text('skill', s.skillSlug)?.description ?? '',
  });
  const racialSkills = draft.racialSkills.map(toSkill);
  const entrySkills = (entry?.skills ?? []).map(toSkill);

  // A pick the entry already holds is already in its mastery (server-side `HeldSkills.Merge`).
  const careerSkills: EnrichedSkill[] = draft.careerChoiceGroups
    .filter((g) => g.kind === 'skill' && chosenOption(g))
    .filter((g) => !entry?.skills.some((s) => entryId({ slug: s.skillSlug, specialisation: s.specialisation }) === g.chosenSlug))
    .map((g) => {
      const option = chosenOption(g)!;
      const specialisation = option.specialisation ?? undefined;
      return {
        slug: option.slug,
        // The option label already carries the specialisation; the display name adds it back once.
        name: text('skill', option.slug)?.name ?? (specialisation ? titleCase(option.slug) : option.label),
        specialisation,
        characteristic: option.characteristic ?? '',
        bonus: g.chosenBonus,
        effectiveValue: g.chosenEffectiveValue ?? undefined,
        description: text('skill', option.slug)?.description ?? '',
      };
    });

  const chosenTalentSlugs = draft.careerChoiceGroups.filter((g) => g.kind === 'talent' && g.chosenSlug).map((g) => g.chosenSlug!);
  // One row per talent (racial, entry, random and chosen can name the same one): a second row would
  // repeat it and share its disclosure id.
  const talentSlugs = [
    ...new Set([...draft.racialTalents, ...(entry?.talents ?? [])].map((t) => t.talentSlug).concat(draft.randomTalents, chosenTalentSlugs)),
  ];

  return {
    slug: 'draft',
    name,
    career: draft.careerName ?? undefined,
    mainProfile: { ws: c.ws, bs: c.bs, s: c.s, t: c.t, ag: c.ag, int: c.int, wp: c.wp, fel: c.fel },
    secondaryProfile: { a: c.a, w: c.w, sb: c.sb, tb: c.tb, m: c.m, mag: c.mag, ip: c.ip, fp: c.fp },
    skills: [...racialSkills, ...entrySkills, ...careerSkills].filter((s, i, all) => all.findIndex((o) => entryId(o) === entryId(s)) === i),
    talents: talentSlugs.map(talent),
    ...withCareerEquipment(
      entry ? entryContent({ slug: draft.statBlockSlug ?? 'draft', ...entry }) : { specialRules: [], armour: [], weapons: [] },
      // A weapon the entry already prints is written once on save, so it is shown once.
      careerEquipmentData(draft.careerEquipment && {
        ...draft.careerEquipment,
        weapons: draft.careerEquipment.weapons.filter((w) => !entry?.weapons.some((e) => e.slug === w.slug)),
      }),
    ),
  };
}

/** The entry's weapons and armour, then the career's; trappings are the career's (2026-11-18). */
function withCareerEquipment<T extends Pick<StatBlockData, 'weapons' | 'armour'>>(
  entry: T,
  career: Pick<StatBlockData, 'weapons' | 'armour' | 'trappings'>,
): T & Pick<StatBlockData, 'trappings'> {
  return { ...entry, weapons: [...entry.weapons, ...career.weapons], armour: [...entry.armour, ...career.armour], trappings: career.trappings };
}

/**
 * Draft → the `character.v3` document Save (`POST /api/characters`) expects. Unresolved career
 * choice groups are simply absent from `skills`/`talents`/`trappings` -- never blocking, never a
 * persisted "unresolved" flag (this story's own rule). A bestiary entry's skills (at the mastery
 * the server already merged career repeats into), talents, weapons, spells and slugged trappings
 * are written too; its special rules, lores, armour text and text-only trappings are read from
 * `statBlockSlug` on display, so are never copied here.
 */
export function toCharacterDocument(draft: NpcDraft, name: string, books: string[]) {
  const c = draft.characteristics;
  const chosen = (kind: 'skill' | 'talent' | 'trapping') =>
    draft.careerChoiceGroups.filter((g) => g.kind === kind && g.chosenSlug).map((g) => g.chosenSlug!);

  const entry = draft.entry;
  const toSkill = (s: NpcDraft['racialSkills'][number]) => ({
    skillSlug: s.skillSlug,
    spec: s.specialisation,
    mastery: s.mastery,
    source: s.source,
  });
  const entrySkills = (entry?.skills ?? []).map(toSkill);
  const sameSkill = (a: { skillSlug: string; spec: string | null }, b: { skillSlug: string; spec: string | null }) =>
    a.skillSlug === b.skillSlug && (a.spec ?? '').toLowerCase() === (b.spec ?? '').toLowerCase();

  const skills = [
    ...draft.racialSkills.map(toSkill),
    ...entrySkills,
    // The option carries its own specialisation (DW-46) -- the client copies it, never guesses one.
    // A pick the entry already holds is already in its mastery (server-side `HeldSkills.Merge`).
    ...draft.careerChoiceGroups
      .filter((g) => g.kind === 'skill' && chosenOption(g))
      .map((g) => ({
        skillSlug: chosenOption(g)!.slug,
        spec: chosenOption(g)!.specialisation,
        mastery: 0,
        source: `career:${draft.careerSlug}`,
      }))
      .filter((s) => !entrySkills.some((e) => sameSkill(e, s))),
  ];

  // `randomTalents` can legally roll the same slug twice (story 16) -- a byte-identical
  // `{talentSlug, times: 1, source}` entry twice violates `character.v2.schema.json`'s
  // `uniqueItems` on `talents` and fails Save with an undiagnosable `schema_validation_failed`.
  // Merge same-slug-same-source repeats into one entry with `times` incremented instead.
  const entryTalents = (entry?.talents ?? []).map((t) => ({ talentSlug: t.talentSlug, times: t.times, source: t.source }));
  const talents = dedupeTalents([
    ...draft.racialTalents.map((t) => ({ talentSlug: t.talentSlug, times: t.times, source: t.source })),
    ...entryTalents,
    ...draft.randomTalents.map((slug) => ({ talentSlug: slug, times: 1, source: 'table:2-4' })),
    ...chosen('talent')
      .filter((slug) => !entryTalents.some((t) => t.talentSlug === slug))
      .map((slug) => ({ talentSlug: slug, times: 1, source: `career:${draft.careerSlug}` })),
  ]);

  // The entry's weapons and slugged trappings first (its text-only ones are read from
  // `statBlockSlug` on display), then the career's picks, each item once.
  const equipment = withCareerTrappings(draft.careerChoiceGroups, {
    weapons: [...new Set((entry?.weapons ?? []).map((w) => w.slug))].map((slug) => ({ weaponSlug: slug, craftsmanship: 'Common', equipped: true })),
    armour: [],
    trappings: (entry?.trappings ?? []).flatMap((t) => (t.trapping ? [{ trappingSlug: t.trapping.slug, quantity: t.quantity ?? 1 }] : [])),
    textTrappings: [],
  });
  const spells = [...new Set((entry?.spells ?? []).map((s) => s.slug))].map((slug) => ({ spellSlug: slug }));

  return {
    schemaVersion: 4,
    name,
    kind: 'npc' as const,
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
    equipment: { weapons: equipment.weapons, armour: equipment.armour, trappings: equipment.trappings, money: { gc: 0, s: 0, p: 0 } },
    spells,
    vampire: draft.vampire ? { type: draft.vampire.type, bloodGifts: draft.vampire.bloodGifts } : null,
    insanities: [],
    injuries: [],
    // Full wounds: the current W, which a Starting Profile talent (Hardy) raises (2026-11-17).
    state: { wounds: draft.current?.w ?? c.w ?? 0, insanity: 0, fate: c.fp ?? 0, fortune: c.fp ?? 0 },
    xp: { total: 0, spent: 0 },
    notes: '',
    shallyaMercyUsed: draft.shallyaMercyUsed,
    statBlockSlug: draft.statBlockSlug,
    textTrappings: equipment.textTrappings,
  };
}

type State = { wounds: number; insanity: number; fate: number; fortune: number };
type Base = Record<string, number | null>;
type Row = Record<string, unknown>;

/** `held` minus what `before` gave that `after` no longer gives, plus what `after` newly gives and
 * `held` lacks -- matched on `key`, one row each. A row both give keeps the held copy (its quantity,
 * craftsmanship or `equipped` may have changed since). */
function swapPicks(held: Row[] = [], before: Row[] = [], after: Row[] = [], key: string): Row[] {
  const out = [...held];
  const gone = [...before];
  const added: Row[] = [];
  for (const row of after) {
    const i = gone.findIndex((b) => b[key] === row[key]);
    if (i >= 0) gone.splice(i, 1);
    else added.push(row);
  }
  for (const row of gone) {
    const i = out.findIndex((h) => h[key] === row[key]);
    if (i >= 0) out.splice(i, 1);
  }
  return [...out, ...added.filter((a) => !out.some((h) => h[key] === a[key]))];
}

/** The PUT body for re-saved creation steps: the rebuilt document (name, books, rolls), keeping the
 * saved `xp.total`, `notes` and play `state` (the encounter runner writes wounds/insanity/fortune).
 * Only a new base Wounds resets current wounds, and a new base Fate resets fate and fortune.
 * Equipment is the saved copy (money, and anything the Advancement tab added -- spec goal 7) with
 * only the creation-given items swapped: `before` is the document the steps built when they were
 * last saved or loaded; omitted, the creation picks are taken as unchanged. */
export function mergeForSave(loaded: Row, built: Row, before: Row = built): Row {
  const total = (loaded.xp as { total?: number } | undefined)?.total ?? 0;
  const builtState = built.state as State;
  const loadedBase = (loaded.baseCharacteristics ?? {}) as Base;
  const builtBase = built.baseCharacteristics as Base;
  const state = { ...builtState, ...(loaded.state as State | undefined) };
  if (builtBase.W !== loadedBase.W) state.wounds = builtState.wounds;
  if (builtBase.FP !== loadedBase.FP) Object.assign(state, { fate: builtState.fate, fortune: builtState.fortune });
  const eq = (doc: Row) => (doc.equipment ?? {}) as Record<string, Row[] | Row | undefined>;
  const list = (doc: Row, name: string) => eq(doc)[name] as Row[] | undefined;
  const equipment = {
    weapons: swapPicks(list(loaded, 'weapons'), list(before, 'weapons'), list(built, 'weapons'), 'weaponSlug'),
    armour: swapPicks(list(loaded, 'armour'), list(before, 'armour'), list(built, 'armour'), 'armourSlug'),
    trappings: swapPicks(list(loaded, 'trappings'), list(before, 'trappings'), list(built, 'trappings'), 'trappingSlug'),
    money: eq(loaded).money ?? eq(built).money,
  };
  const textTrappings = swapPicks(loaded.textTrappings as Row[] | undefined, before.textTrappings as Row[] | undefined, built.textTrappings as Row[] | undefined, 'text');
  return { ...built, xp: { ...(built.xp as object), total }, notes: loaded.notes ?? built.notes, state, equipment, textTrappings };
}

export const RACE_LABELS: Record<string, string> = { human: 'Human', halfling: 'Halfling', dwarf: 'Dwarf', 'wood-elf': 'Wood Elf' };

/** A race slug as a display label; an unknown slug falls back to `titleCase`. */
export function raceLabel(slug: string): string {
  return RACE_LABELS[slug] ?? titleCase(slug);
}
