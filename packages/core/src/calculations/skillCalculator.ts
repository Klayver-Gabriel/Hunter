import type { AbilityKey } from '../character/catalog.js';
import type { Character } from '../character/character.js';
import { componentBreakdown } from './componentResults.js';

export function skillBreakdown(character: Character, skill: { key: string }) {
  return componentBreakdown(character, `skill:${skill.key}`, {
    ability: 0,
    proficiency: 0,
    external: 0,
    mastery: 0,
    manual: 0,
    profMultiplier: 0
  });
}

export function saveBreakdown(character: Character, ability: AbilityKey) {
  return componentBreakdown(character, `save:${ability}`, { ability: 0, proficiency: 0 });
}
