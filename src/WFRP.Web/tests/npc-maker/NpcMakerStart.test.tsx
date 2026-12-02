import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'vitest-axe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../src/test/renderWithProviders';
import { NpcMakerStart } from '../../src/features/npc-maker/NpcMakerStart';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch() {
  // NpcMakerBuilder's book-settings query fires on mount; nothing else is exercised by this test.
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => [] }));
}

const GIANT_RAT_SUMMARY = {
  slug: 'giant-rat',
  name: 'Giant Rat',
  kind: 'Creature',
  description: null,
  faction: null,
  race: null,
  career: null,
  slaughterMarginPrinted: null,
  hitLocationTableCode: 'quadruped',
  book: 'WFRPCore',
};

const GIANT_RAT_DETAIL = {
  ...GIANT_RAT_SUMMARY,
  characteristics: {
    ws: 25, bs: 0, s: 15, t: 20, ag: 30, int: 18, wp: 15, fel: 0,
    a: 1, w: 4, sb: 1, tb: 2, m: 6, mag: 0, ip: 0, fp: 0,
  },
  skills: [],
  talents: [],
  weapons: [],
  armour: [],
  trappings: [],
  specialRules: [],
  lores: [],
  spells: [],
};

const VAMPIRE_DRAFT = {
  sex: 'female',
  race: 'human',
  characteristics: {
    ws: 65, bs: 30, s: 55, t: 55, ag: 55, int: 30, wp: 65, fel: 35,
    a: 3, w: 24, sb: 5, tb: 5, m: 6, mag: 1, ip: 0, fp: 0,
  },
  characteristicRolls: {},
  randomTalents: [],
  racialSkills: [],
  racialTalents: [{ talentSlug: 'keen-senses', times: 1, source: 'vampire:blood-dragon' }],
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
  vampire: {
    type: 'blood-dragon',
    bloodGifts: ['ndm:blood-drain', 'ndm:natural-necromancer', 'vampires-curse', 'ndm:pass-for-human'],
  },
};

/** Routes each fetch by matching the request URL against a substring; a 404 route responds with
 * the same shape `apiGet` expects for `ApiError` (`{code, message}` body). */
function stubFetchRoutes(routes: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const match = Object.entries(routes).find(([pattern]) => url.includes(pattern));
      if (!match) throw new Error(`Unhandled fetch in test: ${url}`);
      const [, body] = match;
      if (body === 404) {
        return {
          ok: false,
          status: 404,
          json: async () => ({ code: 'statblock_not_found', message: 'That stat block no longer exists.' }),
        };
      }
      return { ok: true, status: 200, json: async () => body };
    }),
  );
}

/** The four start paths' labels: none of them may follow the user into the builder. */
const PATH_LABELS = /From Scratch \(as a PC\)|From Scratch as A Vampire|From an NPC Template|From a Bestiary Entry|bestiary entry/i;

/** The start page, with `/npcs` registered so Back has somewhere to land. */
const renderStart = () =>
  renderWithProviders(<NpcMakerStart />, { route: '/npcs/new', path: '/npcs/new', extraRoutes: [{ path: '/npcs', element: <p>The NPC list</p> }] });

describe('NpcMakerStart — entry paths', () => {
  it('introduces the page and shows the four entry cards before any path is chosen', () => {
    stubFetch();
    renderWithProviders(<NpcMakerStart />);

    expect(screen.queryByText('Create a New Warhammer Fantasy Roleplay Second Edition NPC')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /From a NPC Template/ })).not.toBeInTheDocument();
    expect(screen.getByText('How would you like to start?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /From Scratch \(as a PC\)/ })).toHaveTextContent('9 Steps');
    expect(screen.getByRole('button', { name: /From an NPC Template/ })).toHaveTextContent('Pick a Template');
    expect(screen.getByRole('button', { name: /From a Bestiary Entry/ })).toHaveTextContent('Pick a Creature');
    expect(screen.getByRole('button', { name: /From Scratch as A Vampire/ })).toBeInTheDocument();
    // A creature career is picked in the builder's career step, not from its own card.
    expect(screen.queryByRole('button', { name: /creature career/ })).not.toBeInTheDocument();
  });

  it('the intro line carries the lead style', () => {
    stubFetch();
    renderWithProviders(<NpcMakerStart />);
    expect(screen.getByText('How would you like to start?')).toHaveClass('lead-ask');
  });

  it('the start page has a Back to NPCs button', async () => {
    stubFetch();
    const user = userEvent.setup();
    renderStart();
    await user.click(screen.getByRole('button', { name: 'Back to NPCs' }));
    expect(await screen.findByText('The NPC list')).toBeInTheDocument();
  });

  it('a pick page has Back to Start Options instead of a label line', async () => {
    stubFetchRoutes({ '/api/statblocks?kind=NPC': { items: [], booksExplicitlyEmpty: false } });
    const user = userEvent.setup();
    renderStart();

    await user.click(screen.getByRole('button', { name: /From an NPC Template/ }));
    expect(await screen.findByText('No stat blocks match.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start over' })).not.toBeInTheDocument();
    expect(screen.queryByText(PATH_LABELS)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back to Start Options' }));
    expect(screen.getByRole('button', { name: /From an NPC Template/ })).toBeInTheDocument();
    expect(screen.queryByText('The NPC list')).not.toBeInTheDocument();
  });

  it('picking "From Scratch (as a PC)" enters the builder inline, on the same screen', async () => {
    stubFetch();
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerStart />);

    await user.click(screen.getByRole('button', { name: /From Scratch \(as a PC\)/ }));

    expect(screen.getByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    // The builder has no Start over of its own (2026-11-09 feedback): the path is chosen once.
    expect(screen.queryByRole('button', { name: 'Start over' })).not.toBeInTheDocument();
    // The entry cards are gone -- one screen reused, not a second route -- and so is the path's
    // label (2026-11-15 feedback): the builder shows nothing about how it was started.
    expect(screen.queryByRole('button', { name: /From Scratch \(as a PC\)/ })).not.toBeInTheDocument();
    expect(screen.queryByText(PATH_LABELS)).not.toBeInTheDocument();
  });

  it('"From Scratch as A Vampire" rolls a full vampire via /generate and enters the builder', async () => {
    stubFetchRoutes({
      '/api/auth/antiforgery-token': { token: 'test-token' },
      '/api/npcs/generate': VAMPIRE_DRAFT,
      '/api/settings/books': [],
    });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerStart />);

    await user.click(screen.getByRole('button', { name: /From Scratch as A Vampire/ }));

    // Entered the builder off the vampire draft `/api/npcs/generate` returned -- no "not built
    // yet" block, no separate confirmation step.
    expect(await screen.findByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
    expect(screen.queryByText(PATH_LABELS)).not.toBeInTheDocument();
  });

  it('a seeded draft is unsaved work: Back asks first', async () => {
    // jsdom has no <dialog>.showModal.
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    stubFetchRoutes({
      '/api/auth/antiforgery-token': { token: 'test-token' },
      '/api/npcs/generate': VAMPIRE_DRAFT,
      '/api/settings/books': [],
    });
    const user = userEvent.setup();
    renderStart();

    await user.click(screen.getByRole('button', { name: /From Scratch as A Vampire/ }));
    await screen.findByRole('button', { name: 'Randomise all' });
    await user.click(screen.getByRole('button', { name: 'Back to NPCs' }));

    expect(screen.getByRole('dialog', { name: 'Discard unsaved changes?' })).toBeInTheDocument();
    expect(screen.queryByText('The NPC list')).not.toBeInTheDocument();
  });

  it('a failed vampire generate call surfaces an error and stays on the entry-card screen', async () => {
    stubFetchRoutes({
      '/api/auth/antiforgery-token': { token: 'test-token' },
      '/api/npcs/generate': 404,
    });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerStart />);

    await user.click(screen.getByRole('button', { name: /From Scratch as A Vampire/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn.t generate a vampire/i);
    expect(screen.queryByRole('button', { name: 'Randomise all' })).not.toBeInTheDocument();
  });

  it('picking "From a bestiary entry" then a creature seeds the builder via fromStatBlockDetail', async () => {
    stubFetchRoutes({
      '/api/statblocks?kind=Creature': { items: [GIANT_RAT_SUMMARY], booksExplicitlyEmpty: false },
      '/api/statblocks/giant-rat': GIANT_RAT_DETAIL,
      '/api/settings/books': [],
    });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerStart />);

    await user.click(screen.getByRole('button', { name: /From a Bestiary Entry/ }));
    await user.click(await screen.findByRole('button', { name: 'Giant Rat' }));

    // Entered the builder (same screen, story-17's own rule) with what fromStatBlockDetail maps:
    // race is null for a pure creature, characteristics and the (absent) career step reflect it.
    expect(await screen.findByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
    // Characteristics step: bold abbreviation, value, comma-separated (2026-11-12 feedback).
    const characteristics = screen.getByText((_, el) => el?.textContent === 'WS 25, BS 0, S 15, T 20, Ag 30, Int 18, WP 15, Fel 0' && el.tagName === 'SPAN');
    expect(within(characteristics).getByText('WS').tagName).toBe('B');
    expect(screen.queryByText(PATH_LABELS)).not.toBeInTheDocument();
  });

  it('an unknown slug 404 from the picker surfaces the existing /statblocks error, not a blank screen', async () => {
    stubFetchRoutes({
      '/api/statblocks?kind=Creature': { items: [GIANT_RAT_SUMMARY], booksExplicitlyEmpty: false },
      '/api/statblocks/giant-rat': 404,
    });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerStart />);

    await user.click(screen.getByRole('button', { name: /From a Bestiary Entry/ }));
    await user.click(await screen.findByRole('button', { name: 'Giant Rat' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/no longer exists/i);
    // Never entered the builder off a 404 -- the picker stays put so another slug can be tried.
    expect(screen.queryByRole('button', { name: 'Randomise all' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Giant Rat' })).toBeInTheDocument();
  });

  it('template list shows each template as a heading with its description', async () => {
    const roadWarden = { ...GIANT_RAT_SUMMARY, slug: 'road-warden', name: 'Road Warden', kind: 'NPC', description: 'Patrols the roads.' };
    stubFetchRoutes({
      '/api/statblocks?kind=NPC': { items: [roadWarden], booksExplicitlyEmpty: false },
      '/api/statblocks/road-warden': { ...GIANT_RAT_DETAIL, slug: 'road-warden', name: 'Road Warden', kind: 'NPC' },
      '/api/settings/books': [],
    });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerStart />);

    await user.click(screen.getByRole('button', { name: /From an NPC Template/ }));

    expect(await screen.findByRole('heading', { name: 'Road Warden' })).toBeInTheDocument();
    expect(screen.getByText('Patrols the roads.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Road Warden' }));
    expect(await screen.findByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
  });
});

describe('NpcMakerStart — started from a bestiary page', () => {
  const state = { fromStatBlock: { slug: 'giant-rat', kind: 'Creature' } };
  const renderSeeded = () =>
    renderWithProviders(<NpcMakerStart />, {
      route: { pathname: '/npcs/new', state },
      path: '/npcs/new',
      extraRoutes: [{ path: '/npcs', element: <p>The NPC list</p> }],
    });

  it('enters the builder seeded from the stat block, skipping the entry cards', async () => {
    stubFetchRoutes({
      '/api/statblocks?kind=Creature': { items: [GIANT_RAT_SUMMARY], booksExplicitlyEmpty: false },
      '/api/statblocks/giant-rat': GIANT_RAT_DETAIL,
      '/api/settings/books': [],
    });
    renderSeeded();
    expect(await screen.findByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
    expect(screen.queryByText('How would you like to start?')).not.toBeInTheDocument();
  });

  it('clears the router state once consumed, so a reload does not re-seed', async () => {
    stubFetchRoutes({
      '/api/statblocks?kind=Creature': { items: [GIANT_RAT_SUMMARY], booksExplicitlyEmpty: false },
      '/api/statblocks/giant-rat': GIANT_RAT_DETAIL,
      '/api/settings/books': [],
    });
    const { router } = renderSeeded();
    await screen.findByRole('button', { name: 'Randomise all' });
    expect(router.state.location.state).toBeNull();
    expect(router.state.location.pathname).toBe('/npcs/new');
  });

  it('shows no picker list while the seed loads', async () => {
    stubFetchRoutes({
      '/api/statblocks?kind=Creature': { items: [GIANT_RAT_SUMMARY], booksExplicitlyEmpty: false },
      '/api/statblocks/giant-rat': GIANT_RAT_DETAIL,
      '/api/settings/books': [],
    });
    renderSeeded();
    expect(screen.getByRole('heading', { name: 'NPC Maker' })).toBeInTheDocument();
    expect(screen.queryByRole('searchbox', { name: 'Search' })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
  });

  it('a stat block that no longer exists leaves the picker with the error', async () => {
    stubFetchRoutes({
      '/api/statblocks?kind=Creature': { items: [GIANT_RAT_SUMMARY], booksExplicitlyEmpty: false },
      '/api/statblocks/giant-rat': 404,
    });
    renderSeeded();
    expect(await screen.findByRole('alert')).toHaveTextContent(/no longer exists/i);
    expect(screen.getByRole('searchbox', { name: 'Search' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Randomise all' })).not.toBeInTheDocument();
  });

  it('Back to Start Options forgets the seed: a later picker does not auto-load it', async () => {
    stubFetchRoutes({
      '/api/statblocks?kind=Creature': { items: [GIANT_RAT_SUMMARY], booksExplicitlyEmpty: false },
      '/api/statblocks/giant-rat': 404,
    });
    const user = userEvent.setup();
    renderSeeded();
    await screen.findByRole('alert');
    const detailCalls = () => vi.mocked(fetch).mock.calls.filter(([u]) => String(u).includes('/api/statblocks/giant-rat')).length;
    expect(detailCalls()).toBe(1);

    await user.click(screen.getByRole('button', { name: 'Back to Start Options' }));
    await user.click(screen.getByRole('button', { name: /From a Bestiary Entry/ }));

    expect(await screen.findByRole('button', { name: 'Giant Rat' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Randomise all' })).not.toBeInTheDocument();
    expect(detailCalls()).toBe(1);
  });

  it('the seeded draft is unsaved work: Back asks first', async () => {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    stubFetchRoutes({
      '/api/statblocks?kind=Creature': { items: [GIANT_RAT_SUMMARY], booksExplicitlyEmpty: false },
      '/api/statblocks/giant-rat': GIANT_RAT_DETAIL,
      '/api/settings/books': [],
    });
    const user = userEvent.setup();
    renderSeeded();
    await screen.findByRole('button', { name: 'Randomise all' });
    await user.click(screen.getByRole('button', { name: 'Back to NPCs' }));
    expect(screen.getByRole('dialog', { name: 'Discard unsaved changes?' })).toBeInTheDocument();
  });
});

describe('NpcMakerStart — picker search', () => {
  const named = (slug: string, name: string, kind = 'Creature') => ({ ...GIANT_RAT_SUMMARY, slug, name, kind });
  const stubList = (kind: string) =>
    stubFetchRoutes({
      [`/api/statblocks?kind=${kind}`]: {
        items: [named('clanrat', 'Clanrat', kind), named('giant-rat', 'Giant Rat', kind), named('bandit', 'Bandit', kind)],
        booksExplicitlyEmpty: false,
      },
    });
  const open = async (card: RegExp) => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<NpcMakerStart />);
    await user.click(screen.getByRole('button', { name: card }));
    await screen.findByRole('button', { name: 'Bandit' });
    return { user, container };
  };

  it('filters by name, ignoring case and surrounding spaces', async () => {
    stubList('Creature');
    const { user } = await open(/From a Bestiary Entry/);
    await user.type(screen.getByLabelText('Search'), 'rat');
    expect(screen.getByRole('button', { name: 'Clanrat' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Giant Rat' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bandit' })).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText('Search'));
    await user.type(screen.getByLabelText('Search'), '  RAT ');
    expect(screen.getByRole('button', { name: 'Clanrat' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bandit' })).not.toBeInTheDocument();
  });

  it('says so when nothing matches, and clearing restores the list', async () => {
    stubList('Creature');
    const { user } = await open(/From a Bestiary Entry/);
    await user.type(screen.getByLabelText('Search'), 'zzz');
    expect(screen.queryByRole('button', { name: 'Bandit' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('No stat blocks match.');
    await user.clear(screen.getByLabelText('Search'));
    expect(screen.getAllByRole('button', { name: /Clanrat|Giant Rat|Bandit/ })).toHaveLength(3);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('the template picker has the search too', async () => {
    stubList('NPC');
    await open(/From an NPC Template/);
    expect(screen.getByLabelText('Search')).toBeInTheDocument();
  });

  it('is axe clean with a query typed', async () => {
    stubList('Creature');
    const { user, container } = await open(/From a Bestiary Entry/);
    await user.type(screen.getByLabelText('Search'), 'rat');
    expect((await axe(container)).violations).toEqual([]);
  });
});
