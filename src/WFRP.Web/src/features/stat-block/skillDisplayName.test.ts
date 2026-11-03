import { describe, expect, it } from 'vitest';
import { skillDisplayName } from './skillDisplayName';

describe('skillDisplayName', () => {
  it.each([
    ['Common Knowledge', 'the Empire', 'Common Knowledge: The Empire'],
    ['Academic Knowledge', 'any three', 'Academic Knowledge: Any three'],
    ['Speak Language', "Thieves' Tongue", "Speak Language: Thieves' Tongue"],
    ['Dodge Blow', null, 'Dodge Blow'],
  ])('%s + %s', (name, spec, expected) => {
    expect(skillDisplayName(name, spec)).toBe(expected);
  });
});
