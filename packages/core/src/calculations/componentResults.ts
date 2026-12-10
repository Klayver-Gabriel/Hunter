import type { Character } from '../character/character.js';
import { calculateCharacter } from './characterCalculator.js';

export function componentBreakdown<T extends Record<string, unknown>>(
  character: Character,
  id: string,
  empty: T = {} as T
): T & { total: number; configured?: boolean; error?: string } {
  const result = calculateCharacter(character);
  const total = result.values[id] ?? NaN;
  const rule = character.calculations?.rules[id];
  return {
    ...((result.breakdowns[id] as T | undefined) || empty),
    total,
    ...(rule && rule.mode !== 'default' ? { configured: true } : {}),
    ...(result.errors[id] ? { error: result.errors[id] } : {})
  };
}
