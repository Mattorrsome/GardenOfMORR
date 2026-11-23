import type { AdvancementActionResponse } from './schemas';

// The live-region wording (plan Call 7). An NPC (no XP) drops the XP sentence.

const flags = (r: AdvancementActionResponse) =>
  (r.requiresGmApproval ? ' Needs GM approval.' : '') + (r.isSpecialTraining ? ' Special Training.' : '');

export const boughtMessage = (label: string) => (r: AdvancementActionResponse) =>
  `Bought ${label}.${r.advancement.xp ? ` ${r.advancement.xp.available} XP left.` : ''}${flags(r)}`;

export const undidMessage = (label: string) => (r: AdvancementActionResponse) =>
  `Undid ${label}.${r.advancement.xp ? ` ${-r.xpCost} XP refunded.` : ''}${flags(r)}`;
