import type { AbilityKey } from '../character/catalog.js';
import { ATTRS, type Character } from '../character/character.js';
import type { SkillTrainingStep } from '../character/skillTemplates.js';
import { computeEffectiveLevel, effectiveAttributeModifier } from './calculations.js';
import { calculateCharacter } from './characterCalculator.js';
import { componentBreakdown } from './componentResults.js';
import { evaluate } from './formulaEvaluator.js';

export function skillBreakdown(character: Character, skill: { key: string }) {
  return componentBreakdown(character, `skill:${skill.key}`, {
    ability: 0,
    training: 0,
    external: 0,
    mastery: 0,
    manual: 0
  });
}

export function saveBreakdown(character: Character, ability: AbilityKey) {
  return componentBreakdown(character, `save:${ability}`, { ability: 0, proficiency: 0 });
}

export function evaluateTrainingStepBonus(
  character: Character,
  step: Pick<SkillTrainingStep, 'bonus' | 'bonusFormula' | 'formulaScope'>,
  stepIndex = 0,
  abilityKey: AbilityKey = 'for'
): { value: number; isFormula: boolean; replacesBase: boolean; error?: string } {
  const expr = step.bonusFormula?.trim();
  if (!expr) {
    return { value: Number(step.bonus) || 0, isFormula: false, replacesBase: false };
  }
  const replacesBase = step.formulaScope === 'total';
  try {
    const calculated = calculateCharacter(character);
    const effectiveLvl = computeEffectiveLevel(character.info.level, character.calculations?.leveling);
    const rawLvl = Number.isFinite(Number(character.info.level))
      ? Number(character.info.level)
      : effectiveLvl;
    const variables: Record<string, number> = {
      NIVEL: effectiveLvl,
      NIVEL_BRUTO: rawLvl,
      PROFICIENCIA: Number(calculated.values['indicator:proficiency'] ?? 0),
      BONUS: Number(step.bonus) || 0,
      ETAPA: stepIndex + 1
    };
    for (const key of ATTRS) {
      const score = Number(calculated.values[`attribute:${key}`] ?? character.attributes[key] ?? 10);
      const modVal = effectiveAttributeModifier(score, character.calculations?.attributeModifier);
      variables[key.toUpperCase()] = score;
      variables[`MOD_${key.toUpperCase()}`] = modVal;
      if (key === abilityKey) {
        variables.ATRIBUTO = score;
        variables.MOD_ATRIBUTO = modVal;
      }
    }
    const value = evaluate(expr, variables);
    return { value, isFormula: true, replacesBase };
  } catch (err) {
    return {
      value: Number(step.bonus) || 0,
      isFormula: true,
      replacesBase,
      error: err instanceof Error ? err.message : 'Fórmula inválida.'
    };
  }
}
