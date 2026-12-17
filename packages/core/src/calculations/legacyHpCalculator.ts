import type { Character } from '../character/character.js';
import { computeEffectiveLevel, effectiveAttributeModifier } from './calculations.js';
import * as F from './formulaEvaluator.js';

export interface LegacyHpBreakdown {
  firstFormula: string;
  laterFormula: string;
  firstLevel: number | null;
  laterPerLevel: number | null;
  laterLevels: number;
  feats: number;
  buffs: number;
  errors: string[];
  total: number | null;
}

export function hitDieSides(character: Character): number {
  return Number(String(character.dnd.vitality.hitDie || 'd8').replace(/\D/g, '')) || 8;
}

export function legacyHpBreakdown(
  character: Character,
  constitution: number = character.attributes.con
): LegacyHpBreakdown {
  const lvl = computeEffectiveLevel(character.info.level, character.calculations?.leveling);
  const die = hitDieSides(character);
  const vitality = character.dnd.vitality;
  const con = effectiveAttributeModifier(constitution, character.calculations?.attributeModifier);
  const firstFormula = vitality.firstLevelFormula || `${die} + CON`;
  const laterFormula = vitality.laterLevelFormula || `${Math.floor(die / 2) + 1} + CON`;
  const variables = { CON: con, CON_MOD: con, LEVEL: lvl, NIVEL: lvl };
  const errors: string[] = [];
  let firstLevel: number | null;
  let laterPerLevel: number | null;

  try { firstLevel = Math.floor(F.evaluate(firstFormula, variables)); }
  catch (err) { firstLevel = null; errors.push(`1º nível: ${(err as Error).message}`); }
  try { laterPerLevel = Math.floor(F.evaluate(laterFormula, variables)); }
  catch (err) { laterPerLevel = null; errors.push(`níveis seguintes: ${(err as Error).message}`); }

  const laterLevels = Math.max(0, lvl - 1) * (laterPerLevel ?? 0);
  const feats = Number(character.dnd.vitality.featBonus) || 0;
  const buffs =
    (Number(character.dnd.vitality.buffs) || 0) +
    (character.buffs || []).reduce((sum, buff) => sum + (Number(buff.hp) || 0), 0);

  return {
    firstFormula,
    laterFormula,
    firstLevel,
    laterPerLevel,
    laterLevels,
    feats,
    buffs,
    errors,
    total: errors.length ? null : Math.max(1, (firstLevel ?? 0) + laterLevels + feats + buffs)
  };
}
