import { ABILITIES } from '../character/catalog.js';
import type { Character } from '../character/character.js';
import { allSkills } from '../character/skillTemplates.js';

export const METRIC_TARGETS = [
  'indicator:proficiency',
  'metric:armor',
  'metric:initiative',
  'metric:passive',
  'armor:total',
  'attack:bonus',
  'attack:damage'
] as const;

export const calculationTargets = (c: Character): string[] => [
  'spellcasting',
  ...ABILITIES.map(a => `attribute:${a.key}`),
  ...c.resources.map(r => `resource:${r.id}`),
  ...(c.calculations?.characteristics || []).map(r => `characteristic:${r.id}`),
  ...METRIC_TARGETS,
  ...ABILITIES.map(a => `save:${a.key}`),
  ...allSkills(c).map(s => `skill:${s.key}`),
  ...c.spells.map(s => `spell:${s.id}`)
];

export const currentResourceId = (id: string): string => `${id}:current`;
export const resourceNonNegative = (c: Character, id: string): boolean => c.calculations?.rules[id]?.nonNegative ?? true;
export function limitResourceCurrent(c: Character, id: string, current: number, maximum: number): number {
  return Math.min(maximum, resourceNonNegative(c, id) ? Math.max(0, current) : current);
}
