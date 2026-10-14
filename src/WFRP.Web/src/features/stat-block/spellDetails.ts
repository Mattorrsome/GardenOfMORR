interface SpellFacts {
  castingNumber: number | null;
  castingTime: string | null;
  range: string | null;
  target: string | null;
  duration: string | null;
  ingredient: string | null;
  ingredientBonus: number | null;
}

/** The pre-joined facts line under a spell row's description: `CN 5 · Casting time … · Range …`. */
export function spellDetails(s: SpellFacts): string {
  return [
    s.castingNumber !== null && `CN ${s.castingNumber}`,
    s.castingTime && `Casting time ${s.castingTime}`,
    s.range && `Range ${s.range}`,
    s.target && `Target ${s.target}`,
    s.duration && `Duration ${s.duration}`,
    s.ingredient && `Ingredient ${s.ingredient}${s.ingredientBonus !== null ? ` (+${s.ingredientBonus})` : ''}`,
  ]
    .filter(Boolean)
    .join(' · ');
}
