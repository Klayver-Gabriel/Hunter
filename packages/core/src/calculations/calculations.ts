import { ATTRS, type Character } from '../character/character.js';
import type { AbilityKey } from '../character/catalog.js';
import { calculationTargets } from './calculationTargets.js';
import { isRollableTarget, validateRollConfig, type RollConfig } from './diceExpression.js';
import { evaluate, formulaReferences } from './formulaEvaluator.js';

export type AttributeModifierMode = 'dnd5e' | 'none' | 'direct' | 'formula';

export interface AttributeModifierConfig {
  mode: AttributeModifierMode;
  formula?: string;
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

export interface CalculationsConfig {
  rules: Record<string, CalculationRule>;
  characteristics: CustomCharacteristic[];
  spellcasting: SpellcastingConfig;
  rolls?: Record<string, RollConfig>;
  attributeModifier?: AttributeModifierConfig;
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
  const targets = new Set(targetIds(c));
  for (const [id, rule] of Object.entries(config.rules)) {
    if (!targets.has(id)) throw new Error(`Característica removida ou desconhecida: ${id}.`);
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
        if (!isObj(bonus) || !Number.isInteger(bonus.level) || (bonus.level as number) < 1 || (bonus.level as number) > 20 || levels.has(bonus.level as number) || !expression(bonus.formula)) {
          throw new Error(`Bônus de nível inválido: ${id}.`);
        }
        levels.add(bonus.level as number);
      }
      if (rule.history != null) {
        const h = rule.history;
        if (!isObj(h) || !Number.isInteger(h.anchorLevel) || (h.anchorLevel as number) < 1 || (h.anchorLevel as number) > 20 || !finite(h.anchorValue) || !isObj(h.gains)) {
          throw new Error(`Histórico inválido: ${id}.`);
        }
        const anchorLevel = h.anchorLevel as number;
        const gains = h.gains as Record<string, unknown>;
        for (const [lvl, value] of Object.entries(gains)) {
          if (!/^\d+$/.test(lvl) || Number(lvl) <= anchorLevel || Number(lvl) > 20 || !finite(value)) {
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
