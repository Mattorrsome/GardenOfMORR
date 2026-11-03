/** `1d10` plus the server-resolved bonus; the stored formula when the creature has no SB (same rule as C# `DamageText`). */
export function damageText(damage: number | null, formula: string): string {
  if (damage === null) return `1d10+${formula}`;
  return damage === 0 ? '1d10' : `1d10${damage > 0 ? '+' : ''}${damage}`;
}
