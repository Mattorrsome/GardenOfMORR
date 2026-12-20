import { useState } from 'react';
import { ConflictError } from '../../lib/api-client';
import type { CharacterResponse, ProfileRow } from '../../lib/schemas';
import { useCharacterStatBlock } from '../character-builder/useCharacterStatBlock';
import { ConflictBanner } from '../shared/ConflictBanner';
import { InlineError } from '../shared/InlineError';
import { LocalLoader } from '../shared/LocalLoader';
import type { BuyProps } from './ActionButton';
import { CareerPath } from './CareerPath';
import { GroupChips } from './GroupChips';
import { CREATION_CHOICES_OPEN } from './messages';
import { ProfileTable } from './ProfileTable';
import { SpecialTraining } from './SpecialTraining';
import { TrappingsSection } from './TrappingsSection';
import { useAdvancement, useAdvancementAction, useAdvancementWriting, useAnnouncer, useFieldPut } from './useAdvancement';
import { XpStrip } from './XpStrip';

export const SAVE_FIRST = 'Save your Creation changes before buying advances.';

type Props = {
  id?: string;
  saved?: CharacterResponse;
  draftProfile: ProfileRow[] | null;
  race: string | null;
  /** Unsaved Creation edits: a purchase would race them, so buying waits for Save. */
  dirty: boolean;
  /** Called as the tab's own write lands, before the new row reaches the cache: the page rebuilds its
   * steps from it, or waits while Creation has unsaved edits. */
  onWrite: () => void;
  /** The tab is showing: only then does it load the stat block its trapping names come from. */
  active: boolean;
  onConflictReload: () => void;
  /** NPC Maker: its Add item keeps creature weapons. */
  allowNaturalWeapons?: boolean;
};

/** The Advancement tab (spec goal 1). Before the first save it is the draft's profile table; after,
 * everything the projection offers. The client only collects picks -- the server judges (AD-13). */
export function AdvancementTab({ id, saved, draftProfile, race, dirty, active, onWrite, onConflictReload, allowNaturalWeapons }: Props) {
  if (!id || !saved) {
    return (
      <div>
        {draftProfile ? <ProfileTable rows={draftProfile} /> : null}
        <p className="mt-3 text-ink-muted">Save to start advancing.</p>
      </div>
    );
  }
  return <SavedAdvancement id={id} saved={saved} race={race} dirty={dirty} active={active} onWrite={onWrite} onConflictReload={onConflictReload} allowNaturalWeapons={allowNaturalWeapons} />;
}

function SavedAdvancement({ id, saved, race, dirty, active, onWrite, onConflictReload, allowNaturalWeapons }: Omit<Props, 'draftProfile' | 'id' | 'saved'> & { id: string; saved: CharacterResponse }) {
  const query = useAdvancement(id);
  const { message, announce, region } = useAnnouncer();
  const done = (_: unknown, message: string) => {
    onWrite();
    announce(message);
  };
  const action = useAdvancementAction(id, done);
  // A modal dialog shows its own failure inline; remember whether the last run came from one so the tab-level copy (a toast) stays quiet.
  const [fromDialog, setFromDialog] = useState(false);
  const run: typeof action.run = (...args) => {
    setFromDialog(document.activeElement?.closest('dialog') != null);
    action.run(...args);
  };
  const xpPut = useFieldPut(id, saved, onWrite);
  const trappingsPut = useFieldPut(id, saved, onWrite);
  const statBlock = useCharacterStatBlock(active ? id : undefined);
  // Any write in flight (a buy, a career dialog, Award XP, Trappings) holds every action on the tab.
  const pending = useAdvancementWriting(id);
  const advancement = query.data;

  if (!advancement) {
    return (
      <LocalLoader busy={query.isPending}>
        <InlineError error={query.error} action="load the advancement" />
        <div className="min-h-32" />
      </LocalLoader>
    );
  }

  const blocked = dirty ? SAVE_FIRST : advancement.creationChoicesOpen ? CREATION_CHOICES_OPEN : null;
  const buy: BuyProps = { blocked, pending, run, xpAvailable: advancement.xp?.available ?? null, message, error: action.error };
  const doc = saved.document;
  const fate = (doc.state as { fate?: number } | undefined)?.fate ?? null;
  const skills = (doc.skills as { skillSlug: string; spec: string | null }[] | undefined) ?? [];
  const talents = (doc.talents as { talentSlug: string; times: number }[] | undefined) ?? [];
  const known = {
    skills: skills.map((s) => ({ slug: s.skillSlug, spec: s.spec })),
    talents: Object.fromEntries(talents.map((t) => [t.talentSlug, t.times])),
  };
  const starting = advancement.history[0];
  const putError = xpPut.error ?? trappingsPut.error;

  return (
    <div>
      <h2 className="sr-only">Advancement</h2>
      {region}
      {advancement.xp ? (
        <XpStrip
          xp={advancement.xp}
          fate={fate}
          pending={pending}
          error={xpPut.error instanceof ConflictError ? null : xpPut.error}
          onAward={(amount) => xpPut.save((d) => {
            const xp = (d.xp ?? { total: 0, spent: 0 }) as { total: number; spent: number };
            return { ...d, xp: { ...xp, total: xp.total + amount } };
          })}
        />
      ) : null}
      <CareerPath race={race ?? 'Unknown'} advancement={advancement} buy={{ ...buy, characterId: id, onDone: done }} />
      <ProfileTable rows={advancement.profile} buy={{ ...buy, characteristics: advancement.characteristics }} />
      <GroupChips heading="Skills" groups={advancement.skills} buy={buy} />
      <GroupChips heading="Talents" groups={advancement.talents} buy={buy} />
      <SpecialTraining purchases={advancement.specialTraining} known={known} buy={buy} />
      <TrappingsSection
        document={doc}
        names={statBlock.data ? { weapons: statBlock.data.weapons ?? [], armour: statBlock.data.armour ?? [], trappings: statBlock.data.trappings ?? [] } : null}
        onSave={trappingsPut.save}
        pending={pending}
        allowNaturalWeapons={allowNaturalWeapons}
        addStarting={advancement.startingTrappingsMissing && starting
          ? { careerName: starting.careerName, careerSlug: starting.careerSlug, characterId: id, run, pending, error: action.error }
          : undefined}
      />
      {trappingsPut.error instanceof ConflictError ? null : <InlineError error={trappingsPut.error} action="save the trappings" />}
      <ConflictBanner error={putError} onReload={onConflictReload} />
      {action.error instanceof ConflictError ? <ConflictBanner error={action.error} onReload={onConflictReload} /> : <InlineError error={fromDialog ? null : action.error} action="advance" />}
    </div>
  );
}
