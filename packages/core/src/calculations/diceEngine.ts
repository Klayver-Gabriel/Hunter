import { ABILITIES, type AbilityKey } from '../character/catalog.js';
import { ATTRS, uid, type Character } from '../character/character.js';
import { activeSkills, allSkills, resolveSkillTrainingStep } from '../character/skillTemplates.js';
import { calculateCharacter, characterLevel } from './characterCalculator.js';
import { signed } from './common.js';
import { mod } from './formulaEvaluator.js';
import { saveBreakdown, skillBreakdown } from './skillCalculator.js';
import {
  DICE_LIMITS,
  formatDiceTerms,
  isRollableTarget,
  parseDiceExpression,
  type AutoDiceRule,
  type DiceTerm
} from './diceExpression.js';

export interface DieRollOutcome {
  sides: number;
  value: number;
  sign: 1 | -1;
  sourceLabel?: string;
}

export interface RollEvaluationPlan {
  targetId: string;
  targetLabel: string;
  canRoll: boolean;
  formula: string;
  terms: DiceTerm[];
  modifier: number;
  modifierLabel: string;
  autoSummaries: string[];
  stageExpression: string;
  error?: string;
}

export interface RollExecutionResult {
  id: string;
  targetId: string;
  targetLabel: string;
  characterName: string;
  formula: string;
  dice: DieRollOutcome[];
  diceSubtotal: number;
  constantSubtotal: number;
  modifier: number;
  modifierLabel: string;
  total: number;
  timestamp: string;
}

export type DiceRng = (sides: number) => number;

export function secureRollDie(sides: number): number {
  if (!Number.isInteger(sides) || sides < DICE_LIMITS.minSides || sides > DICE_LIMITS.maxSides) {
    throw new Error(`Dado inválido: d${sides}.`);
  }
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    const buffer = new Uint32Array(1);
    const maxUnbiased = Math.floor(0x100000000 / sides) * sides;
    let value: number;
    do {
      cryptoApi.getRandomValues(buffer);
      value = buffer[0]!;
    } while (value >= maxUnbiased);
    return (value % sides) + 1;
  }
  return Math.floor(Math.random() * sides) + 1;
}

function defaultAbilityForTarget(c: Character, targetId: string): AbilityKey {
  if (targetId.startsWith('attribute:')) {
    const key = targetId.slice(10) as AbilityKey;
    if (ATTRS.includes(key)) return key;
  }
  if (targetId.startsWith('save:')) {
    const key = targetId.slice(5) as AbilityKey;
    if (ATTRS.includes(key)) return key;
  }
  if (targetId.startsWith('skill:')) {
    const key = targetId.slice(6);
    const skill = allSkills(c).find(s => s.key === key);
    if (skill) return skill.ability;
  }
  return 'for';
}

export function evaluateAutoDiceQuantity(
  c: Character,
  targetId: string,
  rule: AutoDiceRule
): { count: number; rawValue: number; summary: string } {
  const calc = calculateCharacter(c);
  const attrKey = rule.attributeKey || defaultAbilityForTarget(c, targetId);
  const attrLabel = ABILITIES.find(a => a.key === attrKey)?.label || attrKey.toUpperCase();

  let sourceValue = 0;
  let sourceDescription = '';

  switch (rule.source) {
    case 'attribute_score':
      sourceValue = Number(calc.values[`attribute:${attrKey}`] ?? c.attributes[attrKey] ?? 0);
      sourceDescription = `${attrLabel} (${sourceValue})`;
      break;
    case 'attribute_mod':
      sourceValue = mod(Number(calc.values[`attribute:${attrKey}`] ?? c.attributes[attrKey] ?? 10));
      sourceDescription = `Mod. ${attrLabel} (${signed(sourceValue)})`;
      break;
    case 'skill_stage_index': {
      if (targetId.startsWith('skill:')) {
        const key = targetId.slice(6);
        const skill = allSkills(c).find(s => s.key === key);
        const state = c.dnd.skills[key];
        const idx =
          skill && state?.trainingStepId
            ? skill.trainingSteps.findIndex(step => step.id === state.trainingStepId)
            : -1;
        sourceValue = idx >= 0 ? idx + 1 : 0;
      } else {
        sourceValue = 0;
      }
      sourceDescription = `Estágio da perícia (${sourceValue})`;
      break;
    }
    case 'level':
      sourceValue = characterLevel(c);
      sourceDescription = `Nível (${sourceValue})`;
      break;
    case 'proficiency':
      sourceValue = Number(calc.values['indicator:proficiency'] ?? 0);
      sourceDescription = `Proficiência (${sourceValue})`;
      break;
  }

  let computed = sourceValue;
  switch (rule.operator) {
    case 'direct':
      computed = sourceValue;
      break;
    case 'add':
      computed = sourceValue + rule.parameter;
      break;
    case 'multiply':
      computed = sourceValue * rule.parameter;
      break;
    case 'divide_floor':
      computed = Math.floor(sourceValue / Math.max(1, rule.parameter));
      break;
  }

  const floored = Number.isFinite(computed) ? Math.floor(computed) : 0;
  const count = Math.max(rule.minDice, Math.min(rule.maxDice, floored));
  const prefix = rule.sign === -1 ? '-' : '+';
  const summary = `${sourceDescription} → ${count > 0 ? `${prefix}${count}d${rule.sides}` : '0 dados'} (lim. ${rule.minDice}..${rule.maxDice})`;
  return { count, rawValue: sourceValue, summary };
}

export function resolveTargetRollPlan(
  c: Character,
  targetId: string,
  targetLabel: string
): RollEvaluationPlan {
  if (!isRollableTarget(targetId)) {
    return {
      targetId,
      targetLabel,
      canRoll: false,
      formula: '',
      terms: [],
      modifier: 0,
      modifierLabel: '',
      autoSummaries: [],
      stageExpression: ''
    };
  }

  const config = c.calculations.rolls?.[targetId];
  const calc = calculateCharacter(c);
  const terms: DiceTerm[] = [];
  const autoSummaries: string[] = [];
  let stageExpression = '';

  let modifier = 0;
  let modifierLabel = '';

  if (targetId.startsWith('attribute:')) {
    const key = targetId.slice(10) as AbilityKey;
    const score = calc.values[targetId] ?? c.attributes[key] ?? 10;
    modifier = mod(score);
    modifierLabel = `Modificador de ${targetLabel}`;
  } else if (targetId.startsWith('save:')) {
    const key = targetId.slice(5) as AbilityKey;
    modifier = saveBreakdown(c, key).total ?? 0;
    modifierLabel = `Salvaguarda (${targetLabel})`;
  } else if (targetId.startsWith('skill:')) {
    const key = targetId.slice(6);
    const skill = activeSkills(c).find(s => s.key === key) || allSkills(c).find(s => s.key === key);
    if (skill) {
      modifier = skillBreakdown(c, skill).total ?? 0;
      modifierLabel = `Bônus da perícia (${targetLabel})`;
      const step = resolveSkillTrainingStep(skill, c.dnd.skills[key]);
      if (step?.rollExpression && step.rollExpression.trim()) {
        stageExpression = step.rollExpression.trim();
      }
    }
  }

  try {
    if (config?.enabled) {
      if (config.expression.trim()) {
        terms.push(...parseDiceExpression(config.expression, 'Base'));
      }
      for (const rule of config.autoRules || []) {
        if (!rule.enabled) continue;
        const evaluated = evaluateAutoDiceQuantity(c, targetId, rule);
        autoSummaries.push(evaluated.summary);
        if (evaluated.count > 0) {
          terms.push({
            kind: 'dice',
            sign: rule.sign === -1 ? -1 : 1,
            count: evaluated.count,
            sides: rule.sides,
            sourceLabel: 'Automático'
          });
        }
      }
    }

    if (stageExpression) {
      terms.push(...parseDiceExpression(stageExpression, 'Estágio'));
    }

    const totalDice = terms.reduce((sum, t) => sum + (t.kind === 'dice' ? t.count : 0), 0);
    if (totalDice > DICE_LIMITS.maxTotalDice) {
      return {
        targetId,
        targetLabel,
        canRoll: false,
        formula: '',
        terms: [],
        modifier: 0,
        modifierLabel,
        autoSummaries,
        stageExpression,
        error: `A soma de dados (${totalDice}) ultrapassa o limite seguro de ${DICE_LIMITS.maxTotalDice} dados.`
      };
    }

    const hasConfiguredRoll = Boolean(config?.enabled) || Boolean(stageExpression);
    const hasDiceOrTerms = terms.length > 0;
    const includeModifier = config ? config.includeTargetModifier !== false : true;
    const appliedModifier = includeModifier ? modifier : 0;
    const canRoll = hasConfiguredRoll && hasDiceOrTerms;
    const formula = canRoll ? formatDiceTerms(terms, appliedModifier) : '';

    return {
      targetId,
      targetLabel,
      canRoll,
      formula,
      terms,
      modifier: appliedModifier,
      modifierLabel: includeModifier ? modifierLabel : 'Sem modificador da ficha',
      autoSummaries,
      stageExpression
    };
  } catch (err) {
    return {
      targetId,
      targetLabel,
      canRoll: false,
      formula: '',
      terms: [],
      modifier: 0,
      modifierLabel,
      autoSummaries,
      stageExpression,
      error: err instanceof Error ? err.message : 'Expressão de rolagem inválida.'
    };
  }
}

export function executeTargetRoll(
  c: Character,
  targetId: string,
  targetLabel: string,
  rng: DiceRng = secureRollDie
): RollExecutionResult {
  const plan = resolveTargetRollPlan(c, targetId, targetLabel);
  if (plan.error) throw new Error(plan.error);
  if (!plan.canRoll) {
    throw new Error('Rolagem não configurada para este elemento.');
  }

  const dice: DieRollOutcome[] = [];
  let diceSubtotal = 0;
  let constantSubtotal = 0;

  for (const term of plan.terms) {
    if (term.kind === 'dice') {
      for (let i = 0; i < term.count; i++) {
        const value = rng(term.sides);
        if (!Number.isInteger(value) || value < 1 || value > term.sides) {
          throw new Error('Resultado de dado fora do intervalo válido.');
        }
        dice.push({
          sides: term.sides,
          value,
          sign: term.sign,
          ...(term.sourceLabel ? { sourceLabel: term.sourceLabel } : {})
        });
        diceSubtotal += term.sign * value;
      }
    } else {
      constantSubtotal += term.sign * term.value;
    }
  }

  const total = diceSubtotal + constantSubtotal + plan.modifier;
  if (!Number.isSafeInteger(total)) {
    throw new Error('Resultado da rolagem excedeu os limites numéricos seguros.');
  }

  return {
    id: uid('roll'),
    targetId,
    targetLabel,
    characterName: c.info.name?.trim() || 'Personagem',
    formula: plan.formula,
    dice,
    diceSubtotal,
    constantSubtotal,
    modifier: plan.modifier,
    modifierLabel: plan.modifierLabel,
    total,
    timestamp: new Date().toISOString()
  };
}
