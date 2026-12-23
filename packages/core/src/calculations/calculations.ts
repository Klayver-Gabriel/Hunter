import { ATTRS, type Character } from '../character/character.js';
import type { AbilityKey } from '../character/catalog.js';
import { calculationTargets } from './calculationTargets.js';
import { validateCriticalRuleConfig, type CriticalRuleConfig } from './criticalEvaluator.js';
import { isRollableTarget, validateRollConfig, type RollConfig } from './diceExpression.js';
import { evaluate, formulaReferences } from './formulaEvaluator.js';

export type AttributeModifierMode = 'dnd5e' | 'none' | 'direct' | 'formula';

export interface AttributeModifierConfig {
  mode: AttributeModifierMode;
  formula?: string;
}

export type LevelingMode = 'standard' | 'stepped' | 'none';

export interface LevelingConfig {
  mode: LevelingMode;
  label: string;
  unit?: string;
  minValue: number;
  maxValue: number;
  step: number;
  startValue?: number;
  maxEffectiveLevel?: number;
  showSeal?: boolean;
  showRank?: boolean;
}

export interface ResolvedLevelingConfig {
  mode: LevelingMode;
  label: string;
  unit: string;
  minValue: number;
  maxValue: number;
  step: number;
  startValue: number;
  maxEffectiveLevel: number;
  showSeal: boolean;
  showRank: boolean;
}

export const DEFAULT_LEVELING_CONFIG: Readonly<ResolvedLevelingConfig> = Object.freeze({
  mode: 'standard',
  label: 'Nível',
  unit: '',
  minValue: 1,
  maxValue: 20,
  step: 1,
  startValue: 1,
  maxEffectiveLevel: 20,
  showSeal: true,
  showRank: true
});

export function normalizeLevelingConfig(raw: unknown): LevelingConfig {
  if (raw == null) return { ...DEFAULT_LEVELING_CONFIG };
  if (!isObj(raw)) throw new Error('Configuração de sistema de nível inválida.');
  const mode = raw.mode;
  if (mode !== 'standard' && mode !== 'stepped' && mode !== 'none') {
    throw new Error('Modo de progressão de nível inválido.');
  }
  const label =
    typeof raw.label === 'string' && raw.label.trim().length > 0
      ? raw.label.trim().slice(0, 40)
      : mode === 'stepped'
        ? 'NEX'
        : 'Nível';
  const unit =
    typeof raw.unit === 'string' ? raw.unit.trim().slice(0, 8) : '';

  if (mode === 'none') {
    return {
      mode: 'none',
      label,
      ...(unit ? { unit } : {}),
      minValue: 1,
      maxValue: 1,
      step: 1,
      startValue: 1,
      maxEffectiveLevel: 1,
      showSeal: raw.showSeal === true,
      showRank: raw.showRank === true
    };
  }

  const minValue = Number(raw.minValue ?? (mode === 'stepped' ? 0 : 1));
  const maxValue = Number(raw.maxValue ?? (mode === 'stepped' ? 99 : 20));
  const step = Number(raw.step ?? (mode === 'stepped' ? 5 : 1));
  const startValue = Number(raw.startValue ?? (mode === 'stepped' ? 5 : minValue));
  const maxEffectiveLevel = Number(raw.maxEffectiveLevel ?? 20);

  if (!Number.isFinite(minValue) || minValue < 0 || minValue > 100000) {
    throw new Error('Valor mínimo de nível inválido.');
  }
  if (!Number.isFinite(maxValue) || maxValue < minValue || maxValue > 100000) {
    throw new Error('Valor máximo de nível deve ser maior ou igual ao mínimo.');
  }
  if (!Number.isFinite(step) || step <= 0 || step > 10000) {
    throw new Error('Intervalo por nível (passo) deve ser maior que zero.');
  }
  if (!Number.isFinite(startValue) || startValue < minValue || startValue > maxValue) {
    throw new Error('Valor inicial do 1º nível deve estar entre o mínimo e o máximo.');
  }
  if (!Number.isInteger(maxEffectiveLevel) || maxEffectiveLevel < 1 || maxEffectiveLevel > 100) {
    throw new Error('Limite máximo de patamares efetivos deve ser um inteiro entre 1 e 100.');
  }

  return {
    mode,
    label,
    ...(unit ? { unit } : {}),
    minValue,
    maxValue,
    step: mode === 'standard' ? 1 : step,
    startValue: mode === 'standard' ? minValue : startValue,
    maxEffectiveLevel,
    showSeal: raw.showSeal !== false,
    showRank: raw.showRank !== false
  };
}

export function resolveLevelingConfig(config?: LevelingConfig | null): ResolvedLevelingConfig {
  if (!config) return { ...DEFAULT_LEVELING_CONFIG };
  const mode = config.mode ?? 'standard';
  if (mode === 'none') {
    return {
      mode: 'none',
      label: config.label?.trim() || 'Nível',
      unit: config.unit?.trim() || '',
      minValue: 1,
      maxValue: 1,
      step: 1,
      startValue: 1,
      maxEffectiveLevel: 1,
      showSeal: config.showSeal === true,
      showRank: config.showRank === true
    };
  }
  const minValue = Number.isFinite(config.minValue) ? config.minValue : mode === 'stepped' ? 0 : 1;
  const maxValue = Number.isFinite(config.maxValue)
    ? Math.max(minValue, config.maxValue)
    : mode === 'stepped'
      ? 99
      : 20;
  const step = mode === 'standard' ? 1 : Math.max(1, Number(config.step) || 5);
  const startValue =
    mode === 'standard'
      ? minValue
      : Number.isFinite(config.startValue)
        ? Math.max(minValue, Math.min(maxValue, config.startValue!))
        : minValue;
  const maxEffectiveLevel = Math.max(1, Math.min(100, Math.floor(Number(config.maxEffectiveLevel) || 20)));
  return {
    mode,
    label: config.label?.trim() || (mode === 'stepped' ? 'NEX' : 'Nível'),
    unit: config.unit?.trim() || '',
    minValue,
    maxValue,
    step,
    startValue,
    maxEffectiveLevel,
    showSeal: config.showSeal !== false,
    showRank: config.showRank !== false
  };
}

export function maxEffectiveLevelFor(config?: LevelingConfig | null): number {
  return resolveLevelingConfig(config).maxEffectiveLevel;
}

export function computeEffectiveLevel(rawValue: unknown, config?: LevelingConfig | null): number {
  const resolved = resolveLevelingConfig(config);
  if (resolved.mode === 'none') return 1;
  const numeric = Number(rawValue);
  if (resolved.mode === 'standard') {
    const val = Number.isFinite(numeric) ? Math.floor(numeric) : resolved.minValue;
    const clamped = Math.max(resolved.minValue, Math.min(resolved.maxValue, val));
    const offset = clamped - resolved.minValue + 1;
    return Math.max(1, Math.min(resolved.maxEffectiveLevel, offset));
  }
  // Stepped mode (e.g. Ordem Paranormal NEX: startValue=5, step=5 => 5->1, 10->2, 15->3...)
  const val = Number.isFinite(numeric) ? numeric : resolved.startValue;
  const clamped = Math.max(resolved.minValue, Math.min(resolved.maxValue, val));
  if (clamped < resolved.startValue) return 1;
  const tier = Math.floor((clamped - resolved.startValue) / resolved.step) + 1;
  return Math.max(1, Math.min(resolved.maxEffectiveLevel, tier));
}

export const DEFAULT_ATTRIBUTE_MODIFIER: Readonly<AttributeModifierConfig> = Object.freeze({ mode: 'dnd5e' });

export function normalizeAttributeModifier(raw: unknown): AttributeModifierConfig {
  if (raw == null) return { mode: 'dnd5e' };
  if (!isObj(raw)) throw new Error('Configuração de modificador de atributo inválida.');
  const mode = raw.mode;
  if (mode !== 'dnd5e' && mode !== 'none' && mode !== 'direct' && mode !== 'formula') {
    throw new Error('Modo de modificador de atributo inválido.');
  }
  if (mode === 'formula') {
    if (typeof raw.formula !== 'string' || !raw.formula.trim() || raw.formula.trim().length > 500) {
      throw new Error('Informe uma fórmula válida para o modificador de atributo.');
    }
    const formula = raw.formula.trim();
    const refs = formulaReferences(formula);
    const invalidRef = refs.find(ref => ref !== 'VALOR');
    if (invalidRef) {
      throw new Error(`A fórmula do modificador aceita apenas a variável VALOR (encontrado: ${invalidRef}).`);
    }
    const sample = evaluate(formula, { VALOR: 10 });
    if (!Number.isFinite(sample)) {
      throw new Error('A fórmula do modificador não produziu um número válido.');
    }
    return { mode: 'formula', formula };
  }
  return { mode };
}

export function computeAttributeModifier(
  score: unknown,
  config?: AttributeModifierConfig
): number | null {
  const mode = config?.mode ?? 'dnd5e';
  if (mode === 'none') return null;
  const n = Number(score);
  if (!Number.isFinite(n)) return null;
  if (mode === 'direct') return n;
  if (mode === 'formula') {
    const formula = config?.formula?.trim();
    if (!formula) return null;
    try {
      const value = evaluate(formula, { VALOR: n });
      return Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  }
  return Math.floor((n - 10) / 2);
}

export function effectiveAttributeModifier(
  score: unknown,
  config?: AttributeModifierConfig
): number {
  const value = computeAttributeModifier(score, config);
  return value === null ? 0 : value;
}

export type CalculationMode = 'default' | 'manual' | 'formula' | 'progression';
export type ProgressionPolicy = 'current' | 'recorded';

export interface ProgressionBonus {
  level: number;
  formula: string;
}

export interface ProgressionHistory {
  anchorLevel: number;
  anchorValue: number;
  gains: Record<string, number>;
}

export interface CalculationRule {
  mode: CalculationMode;
  value?: number;
  formula?: string;
  initial?: string;
  gain?: string;
  policy?: ProgressionPolicy;
  bonuses?: ProgressionBonus[];
  history?: ProgressionHistory;
  min?: number;
  max?: number;
  nonNegative?: boolean;
}

export interface CustomCharacteristic {
  id: string;
  name: string;
  base: number;
  originalName?: string;
}

export interface SpellcastingConfig {
  ability: AbilityKey;
  formula: string;
  bonus: number;
  base?: number;
}

export interface CalculationPresetVitality {
  hitDie?: string;
  firstLevelFormula?: string;
  laterLevelFormula?: string;
}

export interface CalculationPreset {
  id: string;
  name: string;
  description?: string;
  className?: string;
  rules: Record<string, CalculationRule>;
  targetNames?: Record<string, string>;
  vitality?: CalculationPresetVitality;
}

export interface CalculationsConfig {
  rules: Record<string, CalculationRule>;
  characteristics: CustomCharacteristic[];
  spellcasting: SpellcastingConfig;
  rolls?: Record<string, RollConfig>;
  attributeModifier?: AttributeModifierConfig;
  leveling?: LevelingConfig;
  presets?: CalculationPreset[];
  activePresetId?: string | null;
  criticalRule?: CriticalRuleConfig;
}

export type TemporalEventKind = 'turn' | 'round' | 'rest';

export interface TemporalEffect {
  id: string;
  name: string;
  kind: 'resource' | 'bonus';
  target: string;
  amount: number;
  event?: TemporalEventKind;
  durationUnit: 'turn' | 'round' | 'unlimited';
  duration: number;
  remaining: number;
  active: boolean;
}

export interface TemporalConfig {
  turn: number;
  round: number;
  rest: number;
  effects: TemporalEffect[];
}

export const DEFAULT_DT = '8 + PROFICIENCIA + MOD_CONJURACAO + BONUS_DT';

export const createCalculations = (): CalculationsConfig => ({
  rules: {},
  characteristics: [],
  spellcasting: { ability: 'int', formula: DEFAULT_DT, bonus: 0 },
  rolls: {},
  attributeModifier: { mode: 'dnd5e' }
});

export const createTemporal = (): TemporalConfig => ({ turn: 0, round: 0, rest: 0, effects: [] });
export const targetIds = calculationTargets;

export const referenceFor = (id: string): string =>
  `REF_${Array.from(id).map(char => (char.codePointAt(0) ?? 0).toString(16).padStart(2, '0')).join('').toUpperCase()}`;

const isObj = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const expression = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 2000;

const MAX_CALCULATION_PRESETS = 50;
const PRESET_ID_RE = /^[a-zA-Z0-9_-]{1,100}$/;

function validateCalculationRuleShape(id: string, rule: unknown, maxProgLevel: number): void {
  if (!isObj(rule) || !['default', 'manual', 'formula', 'progression'].includes(rule.mode as string)) {
    throw new Error(`Modo inválido: ${id}.`);
  }
  if (Object.hasOwn(rule, 'nonNegative') && typeof rule.nonNegative !== 'boolean') {
    throw new Error(`Não negativo inválido: ${id}.`);
  }
  if (rule.value != null && !finite(rule.value)) throw new Error(`Valor manual inválido: ${id}.`);
  if (rule.mode === 'manual' && id !== 'spellcasting' && !/^(attribute|resource|characteristic):/.test(id) && !finite(rule.value)) {
    throw new Error(`Valor manual ausente: ${id}.`);
  }
  if (rule.mode === 'formula' && !expression(rule.formula)) throw new Error(`Fórmula vazia ou muito longa: ${id}.`);
  if (rule.mode === 'progression') {
    if (!expression(rule.initial) || !expression(rule.gain) || !['current', 'recorded'].includes(rule.policy as string) || !Array.isArray(rule.bonuses)) {
      throw new Error(`Progressão inválida: ${id}.`);
    }
    const levels = new Set<number>();
    for (const bonus of rule.bonuses) {
      if (!isObj(bonus) || !Number.isInteger(bonus.level) || (bonus.level as number) < 1 || (bonus.level as number) > maxProgLevel || levels.has(bonus.level as number) || !expression(bonus.formula)) {
        throw new Error(`Bônus de nível inválido: ${id}.`);
      }
      levels.add(bonus.level as number);
    }
    if (rule.history != null) {
      const h = rule.history;
      if (!isObj(h) || !Number.isInteger(h.anchorLevel) || (h.anchorLevel as number) < 1 || (h.anchorLevel as number) > maxProgLevel || !finite(h.anchorValue) || !isObj(h.gains)) {
        throw new Error(`Histórico inválido: ${id}.`);
      }
      const anchorLevel = h.anchorLevel as number;
      const gains = h.gains as Record<string, unknown>;
      for (const [lvl, value] of Object.entries(gains)) {
        if (!/^\d+$/.test(lvl) || Number(lvl) <= anchorLevel || Number(lvl) > maxProgLevel || !finite(value)) {
          throw new Error(`Ganho histórico inválido: ${id}.`);
        }
      }
      const maxGainLvl = Math.max(anchorLevel, ...Object.keys(gains).map(Number));
      for (let at = anchorLevel + 1; at <= maxGainLvl; at++) {
        if (!Object.hasOwn(gains, at)) throw new Error(`Histórico incompleto: ${id}.`);
      }
    }
  }
  for (const key of ['min', 'max'] as const) {
    if (rule[key] != null && !finite(rule[key])) throw new Error(`Limite inválido: ${id}.`);
  }
  if (rule.min != null && rule.max != null && (rule.min as number) > (rule.max as number)) {
    throw new Error(`Mínimo maior que máximo: ${id}.`);
  }
}

export function validateCalculationPreset(raw: unknown, maxProgLevel = 20): CalculationPreset {
  if (!isObj(raw)) throw new Error('Preset de cálculo inválido.');
  if (
    typeof raw.id !== 'string' ||
    !PRESET_ID_RE.test(raw.id) ||
    ['__proto__', 'constructor', 'prototype'].includes(raw.id)
  ) {
    throw new Error('Identificador de preset de cálculo inválido.');
  }
  if (typeof raw.name !== 'string' || !raw.name.trim() || raw.name.trim().length > 120) {
    throw new Error('Informe um nome válido para o preset de cálculo.');
  }
  if (!isObj(raw.rules)) {
    throw new Error(`Regras inválidas no preset "${raw.name.trim()}".`);
  }
  const normalizedRules: Record<string, CalculationRule> = {};
  for (const [targetId, rule] of Object.entries(raw.rules)) {
    if (['__proto__', 'constructor', 'prototype'].includes(targetId) || !targetId.trim() || targetId.length > 120) {
      throw new Error(`Alvo inválido no preset "${raw.name.trim()}".`);
    }
    validateCalculationRuleShape(targetId, rule, maxProgLevel);
    const typed = rule as CalculationRule;
    const bounds: Partial<CalculationRule> = {
      ...(typed.min != null ? { min: typed.min } : {}),
      ...(typed.max != null ? { max: typed.max } : {}),
      ...(typed.nonNegative != null ? { nonNegative: typed.nonNegative } : {})
    };
    if (typed.mode === 'default') {
      normalizedRules[targetId] = { mode: 'default', ...bounds };
    } else if (typed.mode === 'manual') {
      normalizedRules[targetId] = { mode: 'manual', ...(typed.value != null ? { value: typed.value } : {}), ...bounds };
    } else if (typed.mode === 'formula') {
      normalizedRules[targetId] = { mode: 'formula', formula: typed.formula, ...bounds };
    } else {
      normalizedRules[targetId] = {
        mode: 'progression',
        initial: typed.initial,
        gain: typed.gain,
        policy: typed.policy,
        bonuses: structuredClone(typed.bonuses || []),
        ...bounds
      };
    }
  }

  let vitality: CalculationPresetVitality | undefined;
  if (raw.vitality !== undefined) {
    if (!isObj(raw.vitality)) throw new Error(`Configuração de vitalidade inválida no preset "${raw.name.trim()}".`);
    const v: CalculationPresetVitality = {};
    if (raw.vitality.hitDie !== undefined && String(raw.vitality.hitDie).trim()) {
      v.hitDie = String(raw.vitality.hitDie).trim().slice(0, 20);
    }
    if (raw.vitality.firstLevelFormula !== undefined && String(raw.vitality.firstLevelFormula).trim()) {
      if (!expression(raw.vitality.firstLevelFormula)) {
        throw new Error(`Fórmula de 1º nível inválida no preset "${raw.name.trim()}".`);
      }
      v.firstLevelFormula = String(raw.vitality.firstLevelFormula).trim();
    }
    if (raw.vitality.laterLevelFormula !== undefined && String(raw.vitality.laterLevelFormula).trim()) {
      if (!expression(raw.vitality.laterLevelFormula)) {
        throw new Error(`Fórmula de níveis seguintes inválida no preset "${raw.name.trim()}".`);
      }
      v.laterLevelFormula = String(raw.vitality.laterLevelFormula).trim();
    }
    if (Object.keys(v).length > 0) vitality = v;
  }

  const description =
    typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim().slice(0, 300)
      : undefined;
  const className =
    typeof raw.className === 'string' && raw.className.trim()
      ? raw.className.trim().slice(0, 120)
      : undefined;

  let targetNames: Record<string, string> | undefined;
  if (isObj(raw.targetNames)) {
    const cleanedNames: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw.targetNames)) {
      if (['__proto__', 'constructor', 'prototype'].includes(k)) continue;
      if (typeof v === 'string' && v.trim()) {
        cleanedNames[k] = v.trim().slice(0, 120);
      }
    }
    if (Object.keys(cleanedNames).length > 0) targetNames = cleanedNames;
  }

  return {
    id: raw.id,
    name: raw.name.trim(),
    ...(description ? { description } : {}),
    ...(className ? { className } : {}),
    rules: normalizedRules,
    ...(targetNames ? { targetNames } : {}),
    ...(vitality ? { vitality } : {})
  };
}

export function validateCalculations(c: Character): Character {
  const config = c.calculations;
  if (!isObj(config) || !isObj(config.rules) || !Array.isArray(config.characteristics)) {
    throw new Error('Configuração de cálculos inválida.');
  }
  const ids = new Set<string>();
  for (const item of config.characteristics) {
    if (
      !isObj(item) ||
      typeof item.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(item.id) ||
      ids.has(item.id) ||
      !finite(item.base) ||
      typeof item.name !== 'string' ||
      !item.name.trim() ||
      item.name.length > 120
    ) {
      throw new Error('Característica personalizada inválida.');
    }
    ids.add(item.id);
  }
  if (config.leveling !== undefined) {
    config.leveling = normalizeLevelingConfig(config.leveling);
  }
  const maxProgLevel = Math.max(20, maxEffectiveLevelFor(config.leveling));
  const targets = new Set(targetIds(c));
  for (const [id, rule] of Object.entries(config.rules)) {
    if (!targets.has(id)) throw new Error(`Característica removida ou desconhecida: ${id}.`);
    validateCalculationRuleShape(id, rule, maxProgLevel);
  }
  if (config.presets !== undefined) {
    if (!Array.isArray(config.presets) || config.presets.length > MAX_CALCULATION_PRESETS) {
      throw new Error(`Cada sistema aceita no máximo ${MAX_CALCULATION_PRESETS} presets de cálculo.`);
    }
    const seenPresets = new Set<string>();
    const normalizedPresets: CalculationPreset[] = [];
    for (const rawPreset of config.presets) {
      const preset = validateCalculationPreset(rawPreset, maxProgLevel);
      if (seenPresets.has(preset.id)) {
        throw new Error('Identificador de preset de cálculo duplicado.');
      }
      seenPresets.add(preset.id);
      normalizedPresets.push(preset);
    }
    config.presets = normalizedPresets;
    if (config.activePresetId && !seenPresets.has(config.activePresetId)) {
      config.activePresetId = null;
    }
  } else if (config.activePresetId != null) {
    config.activePresetId = null;
  }
  if (config.rolls !== undefined) {
    if (!isObj(config.rolls)) throw new Error('Configuração de rolagens inválida.');
    for (const [id, roll] of Object.entries(config.rolls)) {
      if (!isRollableTarget(id) || !targets.has(id)) {
        throw new Error(`Alvo de rolagem inválido ou desconhecido: ${id}.`);
      }
      config.rolls[id] = validateRollConfig(roll);
    }
  }
  if (config.attributeModifier !== undefined) {
    config.attributeModifier = normalizeAttributeModifier(config.attributeModifier);
  }
  if (config.criticalRule !== undefined) {
    config.criticalRule = validateCriticalRuleConfig(config.criticalRule);
  }
  const casting = config.spellcasting;
  if (!isObj(casting) || !ATTRS.includes(casting.ability as AbilityKey) || !expression(casting.formula) || !finite(casting.bonus) || (casting.base != null && !finite(casting.base))) {
    throw new Error('Configuração de conjuração inválida.');
  }
  for (const spell of c.spells) {
    const dt = spell.dt;
    if (dt == null) continue;
    if (!isObj(dt) || !['global', 'formula', 'fixed', 'none'].includes(dt.mode as string) || !finite(dt.bonus) || (dt.resistance && !ATTRS.includes(dt.resistance as AbilityKey))) {
      throw new Error(`DT inválida: ${spell.title}.`);
    }
    if (dt.mode === 'formula' && !expression(dt.formula)) throw new Error(`Fórmula de DT inválida: ${spell.title}.`);
    if (dt.mode === 'fixed' && !finite(dt.fixed)) throw new Error(`DT fixa inválida: ${spell.title}.`);
    if (spell.circle != null && (!Number.isInteger(spell.circle) || spell.circle < 0)) {
      throw new Error(`Círculo numérico inválido: ${spell.title}.`);
    }
  }
  const temporal = c.temporal;
  if (!isObj(temporal) || !Array.isArray(temporal.effects)) throw new Error('Efeitos temporais inválidos.');
  for (const event of ['turn', 'round', 'rest'] as const) {
    if (!Number.isSafeInteger(temporal[event]) || temporal[event] < 0) throw new Error('Contador temporal inválido.');
  }
  const effectIds = new Set<string>();
  for (const e of temporal.effects) {
    if (
      !isObj(e) ||
      typeof e.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(e.id) ||
      effectIds.has(e.id) ||
      typeof e.name !== 'string' ||
      !e.name.trim() ||
      !['resource', 'bonus'].includes(e.kind as string) ||
      !targets.has(e.target as string) ||
      !finite(e.amount) ||
      typeof e.active !== 'boolean'
    ) {
      throw new Error('Efeito ou característica afetada inválida.');
    }
    effectIds.add(e.id);
    if (e.kind === 'resource' && (!(e.target as string).startsWith('resource:') || !['turn', 'round', 'rest'].includes(e.event as string))) {
      throw new Error('Evento de recurso inválido.');
    }
    if (
      !['turn', 'round', 'unlimited'].includes(e.durationUnit as string) ||
      (e.durationUnit !== 'unlimited' &&
        (!Number.isInteger(e.duration) || (e.duration as number) < 1 || !Number.isInteger(e.remaining) || (e.remaining as number) < 0 || (e.remaining as number) > (e.duration as number)))
    ) {
      throw new Error('Duração inválida.');
    }
    if (e.durationUnit !== 'unlimited' && e.remaining === 0 && e.active) {
      throw new Error('Efeito expirado não pode estar ativo.');
    }
  }
  return c;
}
