import type { AdvancementActionResponse } from './schemas';

// The live-region wording (plan Call 7). An NPC (no XP) drops the XP sentence.

const flags = (r: AdvancementActionResponse) =>
  (r.requiresGmApproval ? ' Needs GM approval.' : '') + (r.isSpecialTraining ? ' Special Training.' : '');

export const boughtMessage = (label: string) => (r: AdvancementActionResponse) =>
  `Bought ${label}.${r.advancement.xp ? ` ${r.advancement.xp.available} XP left.` : ''}${flags(r)}`;

export const undidMessage = (label: string) => (r: AdvancementActionResponse) =>
  `Undid ${label}.${r.advancement.xp ? ` ${-r.xpCost} XP refunded.` : ''}${flags(r)}`;

/** The block note while the starting career's creation picks are open (Plan 2 decided 17). */
export const CREATION_CHOICES_OPEN = 'Pick your open Creation choices first.';

export const finishedMessage = (career: string) => (r: AdvancementActionResponse) => `Finished ${career}.${flags(r)}`;

export const enteredMessage = (career: string) => (r: AdvancementActionResponse) => `Entered ${career}.${flags(r)}`;

export const resetMessage = (career: string) => (r: AdvancementActionResponse) =>
  `Reset ${career}.${r.advancement.xp ? ` ${-r.xpCost} XP refunded.` : ''}`;

export const trappingsAddedMessage = (career: string) => (r: AdvancementActionResponse) => `Added ${career} trappings.${flags(r)}`;
