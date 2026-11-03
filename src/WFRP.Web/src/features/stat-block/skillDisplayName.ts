/** "Skill: Specialisation" with the specialisation's first letter capitalised (mirrors WFRP.Rules SkillNames). */
export function skillDisplayName(name: string, specialisation?: string | null): string {
  return specialisation ? `${name}: ${specialisation[0].toUpperCase()}${specialisation.slice(1)}` : name;
}
