import type { Character } from '../character/character.js';
import type { TemporalEventKind } from '../calculations/calculations.js';
import { calculateCharacter } from '../calculations/characterCalculator.js';
import { limitResourceCurrent } from '../calculations/calculationTargets.js';

// Events are commands. Rendering and synchronization never call this function.
export function advanceEvent(c: Character, event: TemporalEventKind): void {
  if (!['turn', 'round', 'rest'].includes(event)) throw new Error('Evento temporal inválido.');
  const calculated = calculateCharacter(c);
  const changes = new Map<string, number>();
  for (const effect of c.temporal.effects) {
    if (!effect.active || effect.kind !== 'resource' || effect.event !== event) continue;
    if (calculated.errors[effect.target]) {
      throw new Error(`Recurso com erro: ${calculated.errors[effect.target]}`);
    }
    changes.set(effect.target, (changes.get(effect.target) || 0) + effect.amount);
  }
  // Simultaneous resource changes use the maximum at the start of the event.
  for (const [target, amount] of changes) {
    const resource = c.resources.find(r => `resource:${r.id}` === target);
    if (!resource) continue;
    resource.current = limitResourceCurrent(c, target, resource.current + amount, calculated.values[target] ?? resource.max);
  }
  c.temporal[event] += 1;
  for (const effect of c.temporal.effects) {
    if (!effect.active || effect.durationUnit !== event) continue;
    effect.remaining -= 1;
    if (effect.remaining === 0) effect.active = false;
  }
}
