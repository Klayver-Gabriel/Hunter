import type { Character, Weapon } from '../character/character.js';
import { resolveUniqueModifications } from '../character/modifications.js';
import { signed } from './common.js';
import { componentBreakdown } from './componentResults.js';
import { defaultBreakdown } from './defaultCalculations.js';
import { calculateCharacter } from './characterCalculator.js';

export function armorClassBreakdown(character: Character) {
  return componentBreakdown(character, 'metric:armor', { base: 0, dex: 0, armor: 0, shield: 0, buffs: 0 });
}

export function initiativeBreakdown(character: Character) {
  return componentBreakdown(character, 'metric:initiative', { dex: 0, buffs: 0, feats: 0 });
}

function weaponResult(character: Character, weapon: Weapon, id: string) {
  if (weapon.id === character.equipment.weaponId) {
    return componentBreakdown(character, id, { ability: 0, proficiency: 0, buffs: 0, mastery: 0 });
  }
  const calculated = calculateCharacter(character);
  return defaultBreakdown(character, id, target => calculated.values[target] ?? null, () => ({ value: 0, variables: {} }), weapon) as {
    ability: number;
    proficiency?: number;
    buffs: number;
    mastery: number;
    total: number;
    configured?: boolean;
    error?: string;
  };
}

export function attackBreakdown(character: Character, weapon: Weapon | null) {
  if (!weapon) return { ability: 0, proficiency: 0, buffs: 0, mastery: 0, total: 0 };
  return weaponResult(character, weapon, 'attack:bonus');
}

export function damageBreakdown(character: Character, weapon: Weapon | null) {
  if (!weapon) return { dice: '—', ability: 0, buffs: 0, mastery: 0, totalBonus: 0, additionalDice: [] as string[], expression: '—' };
  const result = weaponResult(character, weapon, 'attack:damage');
  const { total: totalBonus, ...rest } = result;
  const parts = { ...rest };
  delete parts.proficiency;
  const baseDice = (weapon.damageRoll?.expression || '').trim() || weapon.damageDice || '1d6';
  const buffDice = character.buffs.map(b => String(b.damageDice || '').trim()).filter(Boolean);
  const modDice = resolveUniqueModifications(
    character.modifications,
    [`weapon:${weapon.id}`, 'global'],
    { scope: 'damage', applyMode: 'auto' }
  )
    .map(m => m.diceExpression.trim())
    .filter(Boolean);
  const additionalDice = [...buffDice, ...modDice];
  const baseExpression = `${baseDice}${totalBonus === 0 ? '' : signed(totalBonus)}`;
  return {
    dice: baseDice,
    ...parts,
    totalBonus,
    additionalDice,
    expression: Number.isFinite(totalBonus) ? [baseExpression, ...additionalDice].join(' + ') : 'Erro de cálculo'
  };
}
