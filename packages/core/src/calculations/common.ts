import * as D from '../character/catalog.js';
import type { AbilityKey } from '../character/catalog.js';
import type { Armor, Character, Weapon } from '../character/character.js';
import { computeEffectiveLevel } from './calculations.js';
import { calculateCharacter } from './characterCalculator.js';
import * as F from './formulaEvaluator.js';

export function signed(value: unknown): string {
  if (!Number.isFinite(Number(value))) return 'Erro';
  const n = Number(value);
  return `${n >= 0 ? '+' : ''}${n}`;
}

export function level(character: Character): number {
  return computeEffectiveLevel(character.info.level, character.calculations?.leveling);
}

export function proficiency(character: Character): number {
  return calculateCharacter(character).values['indicator:proficiency'] ?? NaN;
}

export function abilityModifier(character: Character, ability: AbilityKey): number {
  return F.mod(calculateCharacter(character).values[`attribute:${ability}`] ?? NaN);
}

export function buffTotals(character: Character): {
  attack: number;
  damage: number;
  armorClass: number;
  initiative: number;
  hp: number;
} {
  return (character.buffs || []).reduce(
    (totals, buff) => {
      totals.attack += Number(buff.attack) || 0;
      totals.damage += Number(buff.damage) || 0;
      totals.armorClass += Number(buff.armorClass) || 0;
      totals.initiative += Number(buff.initiative) || 0;
      totals.hp += Number(buff.hp) || 0;
      return totals;
    },
    { attack: 0, damage: 0, armorClass: 0, initiative: 0, hp: 0 }
  );
}

export function equippedArmor(character: Character): Armor[] {
  const armorLibrary = character.library.armors || [];
  const equipped = character.equipment.armor || {};
  return D.ARMOR_SLOTS.map(slot => armorLibrary.find(item => item.id === equipped[slot.key])).filter(
    (a): a is Armor => Boolean(a)
  );
}

export function equippedWeapon(character: Character): Weapon | null {
  return (character.library.weapons || []).find(weapon => weapon.id === character.equipment.weaponId) || null;
}
