import type { AbilityKey } from '../character/catalog.js';
import { signed } from './common.js';
import { validateCriticalRuleConfig, type CriticalRuleConfig } from './criticalEvaluator.js';

export const DICE_LIMITS = Object.freeze({
  maxExpressionLength: 120,
  maxTerms: 12,
  maxDicePerTerm: 50,
  maxTotalDice: 100,
  minSides: 2,
  maxSides: 1000,
  maxConstant: 10000,
  maxAutoRules: 4,
  maxAutoParameter: 1000
} as const);

export type DiceTerm =
  | { kind: 'dice'; sign: 1 | -1; count: number; sides: number; sourceLabel?: string }
  | { kind: 'constant'; sign: 1 | -1; value: number; sourceLabel?: string };

export type AutoDiceSource =
  | 'attribute_score'
  | 'attribute_mod'
  | 'skill_stage_index'
  | 'level'
  | 'proficiency';

export type AutoDiceOperator = 'direct' | 'add' | 'multiply' | 'divide_floor';

export interface AutoDiceRule {
  id: string;
  enabled: boolean;
  source: AutoDiceSource;
  attributeKey?: AbilityKey;
  operator: AutoDiceOperator;
  parameter: number;
  sides: number;
  sign?: 1 | -1;
  minDice: number;
  maxDice: number;
}

export type DicePoolSelection = 'sum' | 'keep_highest' | 'keep_lowest';

export interface ZeroDiceRule {
  enabled: boolean;
  count: number;
  sides: number;
  selection: DicePoolSelection;
  extraPerNegative?: boolean;
}

export interface RollConfig {
  enabled: boolean;
  expression: string;
  includeTargetModifier: boolean;
  selection?: DicePoolSelection;
  autoRules?: AutoDiceRule[];
  zeroRule?: ZeroDiceRule;
  criticalRule?: CriticalRuleConfig;
}

export interface WeaponAttackRollConfig {
  enabled?: boolean;
  expression: string;
  selection?: DicePoolSelection;
  autoRules?: AutoDiceRule[];
  zeroRule?: ZeroDiceRule;
  ability?: AbilityKey;
  skillKey?: string;
  includeProficiency?: boolean;
  extraBonus?: number;
  criticalRule?: CriticalRuleConfig;
}

export type CriticalDamageMode =
  | 'multiply_dice'
  | 'multiply_dice_result'
  | 'multiply_total'
  | 'max_dice_plus_roll'
  | 'extra_dice';

export interface CriticalDamageEffectConfig {
  mode: CriticalDamageMode;
  multiplier?: number;
  extraDice?: string;
  applyToModifications?: boolean;
}

export const DEFAULT_CRITICAL_DAMAGE_EFFECT: Readonly<CriticalDamageEffectConfig> = Object.freeze({
  mode: 'multiply_dice',
  multiplier: 2,
  applyToModifications: false
});

export interface WeaponDamageRollConfig {
  enabled?: boolean;
  expression: string;
  selection?: DicePoolSelection;
  autoRules?: AutoDiceRule[];
  zeroRule?: ZeroDiceRule;
  ability?: AbilityKey;
  includeAbilityModifier?: boolean;
  extraBonus?: number;
  criticalEffect?: CriticalDamageEffectConfig;
  criticalRule?: CriticalRuleConfig;
}

const VALID_SELECTIONS: readonly DicePoolSelection[] = ['sum', 'keep_highest', 'keep_lowest'];
const VALID_CRITICAL_DAMAGE_MODES: readonly CriticalDamageMode[] = [
  'multiply_dice',
  'multiply_dice_result',
  'multiply_total',
  'max_dice_plus_roll',
  'extra_dice'
];

export function normalizeCriticalDamageEffect(
  raw?: CriticalDamageEffectConfig | null
): CriticalDamageEffectConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CRITICAL_DAMAGE_EFFECT };
  }
  const mode: CriticalDamageMode = VALID_CRITICAL_DAMAGE_MODES.includes(raw.mode)
    ? raw.mode
    : 'multiply_dice';
  const multRaw = Number(raw.multiplier ?? 2);
  const multiplier = Number.isFinite(multRaw) ? Math.min(10, Math.max(2, Math.round(multRaw))) : 2;
  const applyToModifications = Boolean(raw.applyToModifications);
  if (mode === 'extra_dice') {
    return {
      mode,
      extraDice: typeof raw.extraDice === 'string' && raw.extraDice.trim() ? raw.extraDice.trim() : '1d6',
      ...(applyToModifications ? { applyToModifications: true } : {})
    };
  }
  if (mode === 'max_dice_plus_roll') {
    return {
      mode,
      ...(applyToModifications ? { applyToModifications: true } : {})
    };
  }
  return {
    mode,
    multiplier,
    ...(applyToModifications ? { applyToModifications: true } : {})
  };
}

export function validateCriticalDamageEffect(raw: unknown): CriticalDamageEffectConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Configuração de efeito de crítico inválida.');
  }
  const c = raw as Record<string, unknown>;
  const mode = c.mode as CriticalDamageMode;
  if (!VALID_CRITICAL_DAMAGE_MODES.includes(mode)) {
    throw new Error('Modo de efeito de crítico inválido.');
  }
  const applyToModifications = Boolean(c.applyToModifications);

  if (mode === 'extra_dice') {
    const extraDice = validateDiceExpression(c.extraDice ?? '', { allowEmpty: false });
    return {
      mode,
      extraDice,
      ...(applyToModifications ? { applyToModifications: true } : {})
    };
  }

  if (mode === 'max_dice_plus_roll') {
    return {
      mode,
      ...(applyToModifications ? { applyToModifications: true } : {})
    };
  }

  const multiplier = Number(c.multiplier ?? 2);
  if (!Number.isInteger(multiplier) || multiplier < 2 || multiplier > 10) {
    throw new Error('Multiplicador de crítico deve ser um número inteiro entre 2 e 10.');
  }
  return {
    mode,
    multiplier,
    ...(applyToModifications ? { applyToModifications: true } : {})
  };
}

export function describeCriticalDamageEffect(raw?: CriticalDamageEffectConfig | null): string {
  const eff = normalizeCriticalDamageEffect(raw);
  const mult = eff.multiplier ?? 2;
  switch (eff.mode) {
    case 'multiply_dice':
      return `${mult}× dados`;
    case 'multiply_dice_result':
      return `${mult}× resultado dos dados`;
    case 'multiply_total':
      return `${mult}× valor total`;
    case 'max_dice_plus_roll':
      return 'Máx. dados + rolagem';
    case 'extra_dice':
      return `+${eff.extraDice || '1d6'} extra`;
  }
}

const VALID_ABILITIES: readonly AbilityKey[] = ['for', 'des', 'con', 'int', 'sab', 'car'];
const VALID_SOURCES: readonly AutoDiceSource[] = [
  'attribute_score',
  'attribute_mod',
  'skill_stage_index',
  'level',
  'proficiency'
];
const VALID_OPERATORS: readonly AutoDiceOperator[] = ['direct', 'add', 'multiply', 'divide_floor'];
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/;

export function isRollableTarget(targetId: string): boolean {
  return (
    targetId.startsWith('attribute:') ||
    targetId.startsWith('save:') ||
    targetId.startsWith('skill:')
  );
}

/**
 * Explicitly parses dice expressions like `1d20`, `1d4 + 1d6`, `1d5 - 1d2`, `1d5 + 1`.
 * Never executes arbitrary code. Enforces documented limits on length, terms, dice count, and faces.
 */
export function parseDiceExpression(rawInput: unknown, sourceLabel?: string): DiceTerm[] {
  if (typeof rawInput !== 'string') {
    throw new Error('Expressão de dados deve ser um texto.');
  }
  const input = rawInput.trim();
  if (!input) return [];
  if (input.length > DICE_LIMITS.maxExpressionLength) {
    throw new Error(`Expressão de dados deve ter no máximo ${DICE_LIMITS.maxExpressionLength} caracteres.`);
  }
  if (/[^0-9dD+\-\s]/.test(input)) {
    throw new Error(
      'Expressão de dados contém caracteres inválidos. Use apenas termos como 1d6, 2d8 + 3 ou 1d5 - 1d2.'
    );
  }

  const terms: DiceTerm[] = [];
  let index = 0;
  let totalDice = 0;

  while (index < input.length) {
    while (index < input.length && /\s/.test(input[index]!)) index++;
    if (index >= input.length) break;

    let sign: 1 | -1 = 1;
    if (terms.length > 0) {
      const op = input[index];
      if (op !== '+' && op !== '-') {
        throw new Error('Separe os termos da expressão de dados com + ou -.');
      }
      sign = op === '-' ? -1 : 1;
      index++;
      while (index < input.length && /\s/.test(input[index]!)) index++;
      if (index >= input.length) {
        throw new Error('Expressão de dados incompleta após operador.');
      }
    } else if (input[index] === '+' || input[index] === '-') {
      sign = input[index] === '-' ? -1 : 1;
      index++;
      while (index < input.length && /\s/.test(input[index]!)) index++;
      if (index >= input.length) {
        throw new Error('Expressão de dados incompleta.');
      }
    }

    const start = index;
    while (index < input.length && /[0-9dD]/.test(input[index]!)) index++;
    const token = input.slice(start, index);
    if (!token) {
      throw new Error('Termo inválido na expressão de dados.');
    }

    if (terms.length >= DICE_LIMITS.maxTerms) {
      throw new Error(`A expressão aceita no máximo ${DICE_LIMITS.maxTerms} termos.`);
    }

    const diceMatch = token.match(/^(\d*)[dD](\d+)$/);
    if (diceMatch) {
      const count = diceMatch[1] === '' ? 1 : Number(diceMatch[1]);
      const sides = Number(diceMatch[2]);
      if (!Number.isSafeInteger(count) || count < 1 || count > DICE_LIMITS.maxDicePerTerm) {
        throw new Error(`Quantidade de dados por termo deve estar entre 1 e ${DICE_LIMITS.maxDicePerTerm}.`);
      }
      if (!Number.isSafeInteger(sides) || sides < DICE_LIMITS.minSides || sides > DICE_LIMITS.maxSides) {
        throw new Error(`Número de faces do dado deve estar entre ${DICE_LIMITS.minSides} e ${DICE_LIMITS.maxSides}.`);
      }
      totalDice += count;
      if (totalDice > DICE_LIMITS.maxTotalDice) {
        throw new Error(`A rolagem não pode ultrapassar ${DICE_LIMITS.maxTotalDice} dados no total.`);
      }
      terms.push({
        kind: 'dice',
        sign,
        count,
        sides,
        ...(sourceLabel ? { sourceLabel } : {})
      });
      continue;
    }

    if (/^\d+$/.test(token)) {
      const value = Number(token);
      if (!Number.isSafeInteger(value) || value > DICE_LIMITS.maxConstant) {
        throw new Error(`Valor fixo deve ser um inteiro entre 0 e ${DICE_LIMITS.maxConstant}.`);
      }
      terms.push({
        kind: 'constant',
        sign,
        value,
        ...(sourceLabel ? { sourceLabel } : {})
      });
      continue;
    }

    throw new Error(`Termo de dado inválido: "${token}". Use formatos como 1d6, 2d10 ou números inteiros.`);
  }

  return terms;
}

export function formatDiceTerms(
  terms: readonly DiceTerm[],
  extraModifier = 0,
  selection: DicePoolSelection = 'sum'
): string {
  const parts: string[] = [];
  for (const term of terms) {
    const body = term.kind === 'dice' ? `${term.count}d${term.sides}` : String(term.value);
    if (parts.length === 0) {
      parts.push(term.sign < 0 ? `-${body}` : body);
    } else {
      parts.push(term.sign < 0 ? `- ${body}` : `+ ${body}`);
    }
  }
  const hasDice = terms.some(t => t.kind === 'dice');
  if (hasDice && selection === 'keep_highest') {
    parts.push('(maior)');
  } else if (hasDice && selection === 'keep_lowest') {
    parts.push('(menor)');
  }
  if (extraModifier !== 0) {
    const abs = Math.abs(extraModifier);
    if (parts.length === 0) {
      parts.push(signed(extraModifier));
    } else {
      parts.push(extraModifier < 0 ? `- ${abs}` : `+ ${abs}`);
    }
  }
  return parts.join(' ');
}

export function validateDiceExpression(rawInput: unknown, { allowEmpty = true } = {}): string {
  if (rawInput == null || rawInput === '') {
    if (allowEmpty) return '';
    throw new Error('Informe uma expressão de dados válida.');
  }
  const terms = parseDiceExpression(rawInput);
  if (!allowEmpty && terms.length === 0) {
    throw new Error('Informe uma expressão de dados válida.');
  }
  return formatDiceTerms(terms);
}

export function validateAutoDiceRule(raw: unknown): AutoDiceRule {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Regra automática de dados inválida.');
  }
  const candidate = raw as Record<string, unknown>;
  if (
    typeof candidate.id !== 'string' ||
    !ID_PATTERN.test(candidate.id) ||
    ['__proto__', 'constructor', 'prototype'].includes(candidate.id)
  ) {
    throw new Error('Identificador de regra automática inválido.');
  }
  if (typeof candidate.enabled !== 'boolean') {
    throw new Error('Estado da regra automática inválido.');
  }
  if (!VALID_SOURCES.includes(candidate.source as AutoDiceSource)) {
    throw new Error('Variável da regra automática inválida.');
  }
  if (
    candidate.attributeKey !== undefined &&
    candidate.attributeKey !== '' &&
    !VALID_ABILITIES.includes(candidate.attributeKey as AbilityKey)
  ) {
    throw new Error('Atributo da regra automática inválido.');
  }
  if (!VALID_OPERATORS.includes(candidate.operator as AutoDiceOperator)) {
    throw new Error('Relação de cálculo da regra automática inválida.');
  }
  const parameter = Number(candidate.parameter ?? 0);
  if (!Number.isFinite(parameter) || Math.abs(parameter) > DICE_LIMITS.maxAutoParameter) {
    throw new Error(
      `Parâmetro da regra automática deve estar entre -${DICE_LIMITS.maxAutoParameter} e ${DICE_LIMITS.maxAutoParameter}.`
    );
  }
  if (candidate.operator === 'divide_floor' && parameter <= 0) {
    throw new Error('O divisor da regra automática deve ser maior que zero.');
  }
  const sides = Number(candidate.sides);
  if (!Number.isInteger(sides) || sides < DICE_LIMITS.minSides || sides > DICE_LIMITS.maxSides) {
    throw new Error(`Faces do dado automático devem estar entre ${DICE_LIMITS.minSides} e ${DICE_LIMITS.maxSides}.`);
  }
  const sign = candidate.sign === -1 ? -1 : 1;
  const minDice = Number(candidate.minDice);
  const maxDice = Number(candidate.maxDice);
  if (
    !Number.isInteger(minDice) ||
    minDice < 0 ||
    minDice > DICE_LIMITS.maxDicePerTerm ||
    !Number.isInteger(maxDice) ||
    maxDice < 0 ||
    maxDice > DICE_LIMITS.maxDicePerTerm ||
    minDice > maxDice
  ) {
    throw new Error(
      `Limites de dados automáticos devem ser inteiros entre 0 e ${DICE_LIMITS.maxDicePerTerm}, com mínimo menor ou igual ao máximo.`
    );
  }
  return {
    id: candidate.id,
    enabled: candidate.enabled,
    source: candidate.source as AutoDiceSource,
    ...(candidate.attributeKey ? { attributeKey: candidate.attributeKey as AbilityKey } : {}),
    operator: candidate.operator as AutoDiceOperator,
    parameter,
    sides,
    sign,
    minDice,
    maxDice
  };
}

export function validateZeroDiceRule(raw: unknown): ZeroDiceRule {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Regra para valor zero inválida.');
  }
  const candidate = raw as Record<string, unknown>;
  if (typeof candidate.enabled !== 'boolean') {
    throw new Error('Estado da regra de valor zero deve ser booleano.');
  }
  const count = Number(candidate.count ?? 2);
  if (!Number.isInteger(count) || count < 1 || count > DICE_LIMITS.maxDicePerTerm) {
    throw new Error(`Quantidade de dados na regra de zero deve estar entre 1 e ${DICE_LIMITS.maxDicePerTerm}.`);
  }
  const sides = Number(candidate.sides ?? 20);
  if (!Number.isInteger(sides) || sides < DICE_LIMITS.minSides || sides > DICE_LIMITS.maxSides) {
    throw new Error(`Faces do dado na regra de zero devem estar entre ${DICE_LIMITS.minSides} e ${DICE_LIMITS.maxSides}.`);
  }
  const selection = (candidate.selection ?? 'keep_lowest') as DicePoolSelection;
  if (!VALID_SELECTIONS.includes(selection)) {
    throw new Error('Modo de seleção na regra de zero inválido.');
  }
  return {
    enabled: candidate.enabled,
    count,
    sides,
    selection,
    ...(candidate.extraPerNegative ? { extraPerNegative: true } : {})
  };
}

export function validateRollConfig(raw: unknown): RollConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Configuração de rolagem inválida.');
  }
  const candidate = raw as Record<string, unknown>;
  if (typeof candidate.enabled !== 'boolean') {
    throw new Error('Estado da rolagem deve ser booleano.');
  }
  const includeTargetModifier =
    candidate.includeTargetModifier === undefined ? true : Boolean(candidate.includeTargetModifier);
  const expression = validateDiceExpression(candidate.expression ?? '', { allowEmpty: true });
  const selection = (candidate.selection ?? 'sum') as DicePoolSelection;
  if (!VALID_SELECTIONS.includes(selection)) {
    throw new Error('Modo de seleção de dados inválido.');
  }
  const rawAutoRules = candidate.autoRules ?? [];
  if (!Array.isArray(rawAutoRules) || rawAutoRules.length > DICE_LIMITS.maxAutoRules) {
    throw new Error(`Cada elemento aceita no máximo ${DICE_LIMITS.maxAutoRules} regras automáticas de dados.`);
  }
  const seenIds = new Set<string>();
  const autoRules: AutoDiceRule[] = [];
  for (const item of rawAutoRules) {
    const validated = validateAutoDiceRule(item);
    if (seenIds.has(validated.id)) {
      throw new Error('Identificador de regra automática duplicado.');
    }
    seenIds.add(validated.id);
    autoRules.push(validated);
  }
  const zeroRule = candidate.zeroRule !== undefined ? validateZeroDiceRule(candidate.zeroRule) : undefined;
  const criticalRule =
    candidate.criticalRule !== undefined
      ? validateCriticalRuleConfig(candidate.criticalRule)
      : undefined;

  return {
    enabled: candidate.enabled,
    expression,
    includeTargetModifier,
    ...(selection !== 'sum' ? { selection } : {}),
    autoRules,
    ...(zeroRule ? { zeroRule } : {}),
    ...(criticalRule ? { criticalRule } : {})
  };
}

export function validateWeaponAttackRollConfig(raw: unknown): WeaponAttackRollConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Configuração de rolagem de ataque inválida.');
  }
  const c = raw as Record<string, unknown>;
  const enabled = c.enabled !== false;
  const expression = validateDiceExpression(c.expression ?? '1d20', { allowEmpty: true });
  const selection = (c.selection ?? 'sum') as DicePoolSelection;
  if (!VALID_SELECTIONS.includes(selection)) {
    throw new Error('Modo de seleção na rolagem de ataque inválido.');
  }
  const rawAuto = Array.isArray(c.autoRules) ? c.autoRules : [];
  if (rawAuto.length > DICE_LIMITS.maxAutoRules) {
    throw new Error(`Ataque aceita no máximo ${DICE_LIMITS.maxAutoRules} regras automáticas.`);
  }
  const autoRules = rawAuto.map(validateAutoDiceRule);
  const zeroRule = c.zeroRule !== undefined ? validateZeroDiceRule(c.zeroRule) : undefined;
  const ability =
    c.ability !== undefined && c.ability !== ''
      ? (() => {
          if (!VALID_ABILITIES.includes(c.ability as AbilityKey)) {
            throw new Error('Atributo da rolagem de ataque inválido.');
          }
          return c.ability as AbilityKey;
        })()
      : undefined;
  const skillKey =
    typeof c.skillKey === 'string' && c.skillKey.trim()
      ? (() => {
          const k = c.skillKey.trim();
          if (!ID_PATTERN.test(k)) throw new Error('Perícia da rolagem de ataque inválida.');
          return k;
        })()
      : undefined;
  const includeProficiency = c.includeProficiency === undefined ? undefined : Boolean(c.includeProficiency);
  const extraBonus = c.extraBonus === undefined || c.extraBonus === '' ? 0 : Number(c.extraBonus);
  if (!Number.isFinite(extraBonus) || Math.abs(extraBonus) > DICE_LIMITS.maxConstant) {
    throw new Error('Bônus extra de ataque fora dos limites permitidos.');
  }
  const criticalRule =
    c.criticalRule !== undefined ? validateCriticalRuleConfig(c.criticalRule) : undefined;

  return {
    enabled,
    expression,
    ...(selection !== 'sum' ? { selection } : {}),
    ...(autoRules.length > 0 ? { autoRules } : {}),
    ...(zeroRule ? { zeroRule } : {}),
    ...(ability ? { ability } : {}),
    ...(skillKey ? { skillKey } : {}),
    ...(includeProficiency !== undefined ? { includeProficiency } : {}),
    ...(extraBonus !== 0 ? { extraBonus } : {}),
    ...(criticalRule ? { criticalRule } : {})
  };
}

export function validateWeaponDamageRollConfig(raw: unknown): WeaponDamageRollConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Configuração de rolagem de dano inválida.');
  }
  const c = raw as Record<string, unknown>;
  const enabled = c.enabled !== false;
  const expression = validateDiceExpression(c.expression ?? '', { allowEmpty: true });
  const selection = (c.selection ?? 'sum') as DicePoolSelection;
  if (!VALID_SELECTIONS.includes(selection)) {
    throw new Error('Modo de seleção na rolagem de dano inválido.');
  }
  const rawAuto = Array.isArray(c.autoRules) ? c.autoRules : [];
  if (rawAuto.length > DICE_LIMITS.maxAutoRules) {
    throw new Error(`Dano aceita no máximo ${DICE_LIMITS.maxAutoRules} regras automáticas.`);
  }
  const autoRules = rawAuto.map(validateAutoDiceRule);
  const zeroRule = c.zeroRule !== undefined ? validateZeroDiceRule(c.zeroRule) : undefined;
  const ability =
    c.ability !== undefined && c.ability !== ''
      ? (() => {
          if (!VALID_ABILITIES.includes(c.ability as AbilityKey)) {
            throw new Error('Atributo da rolagem de dano inválido.');
          }
          return c.ability as AbilityKey;
        })()
      : undefined;
  const includeAbilityModifier =
    c.includeAbilityModifier === undefined ? true : Boolean(c.includeAbilityModifier);
  const extraBonus = c.extraBonus === undefined || c.extraBonus === '' ? 0 : Number(c.extraBonus);
  if (!Number.isFinite(extraBonus) || Math.abs(extraBonus) > DICE_LIMITS.maxConstant) {
    throw new Error('Bônus extra de dano fora dos limites permitidos.');
  }
  const criticalEffect =
    c.criticalEffect !== undefined ? validateCriticalDamageEffect(c.criticalEffect) : undefined;
  const criticalRule =
    c.criticalRule !== undefined ? validateCriticalRuleConfig(c.criticalRule) : undefined;

  return {
    enabled,
    expression,
    ...(selection !== 'sum' ? { selection } : {}),
    ...(autoRules.length > 0 ? { autoRules } : {}),
    ...(zeroRule ? { zeroRule } : {}),
    ...(ability ? { ability } : {}),
    includeAbilityModifier,
    ...(extraBonus !== 0 ? { extraBonus } : {}),
    ...(criticalEffect ? { criticalEffect } : {}),
    ...(criticalRule ? { criticalRule } : {})
  };
}
