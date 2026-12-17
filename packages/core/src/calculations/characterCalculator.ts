import { ATTRS, type Character } from '../character/character.js';
import type { AbilityKey } from '../character/catalog.js';
import {
  computeEffectiveLevel,
  createCalculations,
  effectiveAttributeModifier,
  maxEffectiveLevelFor,
  referenceFor,
  targetIds,
  type ProgressionHistory
} from './calculations.js';
import { evaluate, formulaReferences } from './formulaEvaluator.js';
import { defaultBreakdown, type BreakdownResult } from './defaultCalculations.js';
import { currentResourceId, limitResourceCurrent } from './calculationTargets.js';

export interface CalculationDetailPart {
  label: string;
  value: number | null;
  variables?: Record<string, number>;
  bonuses?: Array<{ value: number; variables: Record<string, number> }>;
}

export interface SpellCalculationResult {
  value?: number | null;
  variables?: Record<string, number>;
  mode?: string;
  bonus?: number;
  resistance?: string;
  error?: string;
}

export interface CharacterCalculationResult {
  values: Record<string, number | null>;
  baseValues: Record<string, number | null>;
  errors: Record<string, string>;
  details: Record<string, CalculationDetailPart[]>;
  histories: Record<string, ProgressionHistory>;
  breakdowns: Record<string, BreakdownResult>;
  casting: { value?: number | null; variables?: Record<string, number>; error?: string };
  spells: Record<string, SpellCalculationResult>;
}

const cache = new WeakMap<Character, CharacterCalculationResult>();

export function characterLevel(c: Character): number {
  return computeEffectiveLevel(c.info.level, c.calculations?.leveling);
}

export function baseValue(c: Character, id: string): number | undefined {
  if (id === 'spellcasting') return c.calculations?.spellcasting.base ?? 10;
  const [kind, key = ''] = id.split(':');
  if (kind === 'attribute') return c.attributes[key as AbilityKey];
  if (kind === 'resource') {
    const r = c.resources.find(item => item.id === key);
    return r?.baseMax ?? r?.max;
  }
  if (kind === 'characteristic') return c.calculations?.characteristics.find(item => item.id === key)?.base;
  return c.calculations?.rules[id]?.value;
}

export function calculateCharacter(
  c: Character,
  { validateRules = false }: { validateRules?: boolean } = {}
): CharacterCalculationResult {
  if (!validateRules && Object.isFrozen(c) && cache.has(c)) return cache.get(c)!;
  const config = c.calculations || createCalculations();
  const configuredCharacter: Character = c.calculations ? c : { ...c, calculations: config };
  const lvl = characterLevel(c);
  const targets = targetIds(c);
  const currentResources = new Map(
    c.resources.map(r => [currentResourceId(`resource:${r.id}`), { resource: r, target: `resource:${r.id}` }])
  );
  const referenceIds = [...targets, ...currentResources.keys()];
  const refs = new Map(referenceIds.map(id => [referenceFor(id), id]));
  ATTRS.forEach(key => refs.set(key.toUpperCase(), `attribute:${key}`));

  const values: Record<string, number | null> = {};
  const baseValues: Record<string, number | null> = {};
  const errors: Record<string, string> = {};
  const details: Record<string, CalculationDetailPart[]> = {};
  const histories: Record<string, ProgressionHistory> = {};
  const breakdowns: Record<string, BreakdownResult> = {};
  const visiting = new Set<string>();

  const temporary = (id: string): number =>
    (c.temporal?.effects || [])
      .filter(e => e.active && e.kind === 'bonus' && e.target === id)
      .reduce((sum, e) => sum + e.amount, 0);

  function formula(
    expression: string,
    atLevel = lvl,
    extra: Record<string, number> = {},
    target?: string
  ): { value: number; variables: Record<string, number> } {
    const spell = target?.startsWith('spell:') ? c.spells.find(s => `spell:${s.id}` === target) : null;
    const variables: Record<string, number> = {
      NIVEL: lvl,
      NIVEL_FINAL: lvl,
      NIVEL_AVALIADO: atLevel,
      NIVEL_BRUTO: Number.isFinite(Number(c.info.level)) ? Number(c.info.level) : lvl,
      BONUS_DT: config.spellcasting.bonus,
      ...(spell ? { CIRCULO: spell.circle ?? NaN, BONUS_MAGIA: spell.dt?.bonus ?? 0 } : {}),
      ...extra
    };
    for (const name of formulaReferences(expression)) {
      if (Object.hasOwn(variables, name)) continue;
      if (name === 'PROFICIENCIA') variables[name] = resolve('indicator:proficiency') ?? NaN;
      else if (name === 'VALOR_PADRAO' && target) variables[name] = standard(target).total ?? NaN;
      else if (name === 'MOD_CONJURACAO') {
        variables[name] = effectiveAttributeModifier(
          resolve(`attribute:${config.spellcasting.ability}`),
          config.attributeModifier
        );
      } else if (name.startsWith('MOD_') && ATTRS.includes(name.slice(4).toLowerCase() as AbilityKey)) {
        variables[name] = effectiveAttributeModifier(
          resolve(`attribute:${name.slice(4).toLowerCase()}`),
          config.attributeModifier
        );
      } else if (refs.has(name)) {
        variables[name] = resolve(refs.get(name)!) ?? NaN;
      } else {
        throw new Error(`Variável desconhecida ou referência removida: ${name}.`);
      }
      if (typeof variables[name] !== 'number' || !Number.isFinite(variables[name])) {
        throw new Error(`Variável sem valor numérico válido: ${name}.`);
      }
    }
    return {
      value: evaluate(expression, variables),
      variables: Object.fromEntries(formulaReferences(expression).map(key => [key, variables[key]!]))
    };
  }

  const defaultVisiting = new Set<string>();
  function standard(id: string): BreakdownResult {
    if (defaultVisiting.has(id)) throw new Error(`Dependência circular no cálculo padrão: ${id}.`);
    defaultVisiting.add(id);
    try {
      return defaultBreakdown(configuredCharacter, id, resolve, (expr, at, extra) => formula(expr, at, extra, id));
    } finally {
      defaultVisiting.delete(id);
    }
  }

  function resolve(id: string): number | null {
    if (Object.hasOwn(values, id)) return values[id] ?? null;
    if (errors[id]) throw new Error(errors[id]);
    if (visiting.has(id)) throw new Error(`Dependência circular: ${[...visiting, id].join(' → ')}.`);
    visiting.add(id);
    try {
      if (currentResources.has(id)) {
        const entry = currentResources.get(id)!;
        const maxVal = resolve(entry.target);
        const value = limitResourceCurrent(c, entry.target, entry.resource.current, maxVal ?? 0);
        if (!Number.isFinite(value)) throw new Error('Resultado não finito.');
        values[id] = value;
        baseValues[id] = value;
        return value;
      }
      const rule = config.rules[id];
      let value: number | null = Number(baseValue(c, id));
      const parts: CalculationDetailPart[] = [];
      if (!rule || rule.mode === 'default') {
        const result = standard(id);
        value = result.total;
        breakdowns[id] = result;
        parts.push({ label: 'Padrão', value, variables: result.variables || {} });
      } else if (rule.mode === 'manual') {
        if (!Number.isFinite(value)) value = standard(id).total;
      } else if (rule.mode === 'formula') {
        const part = formula(rule.formula || '', lvl, {}, id);
        value = part.value;
        parts.push({ label: 'Fórmula', ...part });
      } else if (rule.mode === 'progression') {
        const gain = (at: number): number => {
          const main = formula(at === 1 ? (rule.initial || '') : (rule.gain || ''), at, {}, id);
          const bonuses = (rule.bonuses || []).filter(b => b.level === at).map(b => formula(b.formula, at, {}, id));
          const total = main.value + bonuses.reduce((sum, b) => sum + b.value, 0);
          parts.push({ label: `Nível ${at}`, value: total, variables: main.variables, bonuses });
          return total;
        };
        if (validateRules) {
          const maxEvalLvl = maxEffectiveLevelFor(config.leveling);
          formula(rule.initial || '', 1, {}, id);
          for (let at = 2; at <= maxEvalLvl; at++) formula(rule.gain || '', at, {}, id);
          (rule.bonuses || []).forEach(b => formula(b.formula, b.level, {}, id));
        }
        if (rule.policy === 'recorded') {
          const history: ProgressionHistory = structuredClone(
            rule.history || {
              anchorLevel: lvl,
              anchorValue: Number.isFinite(value) ? (value as number) : (standard(id).total ?? 0),
              gains: {}
            }
          );
          value = history.anchorValue;
          parts.push({ label: `Ponto inicial no nível ${history.anchorLevel} (sem histórico anterior)`, value });
          for (let at = history.anchorLevel + 1; at <= lvl; at++) {
            const key = String(at);
            if (!Object.hasOwn(history.gains, key)) history.gains[key] = gain(at);
            else parts.push({ label: `Nível ${at} registrado`, value: history.gains[key]! });
            value += history.gains[key]!;
          }
          histories[id] = history;
        } else {
          value = gain(1);
          for (let at = 2; at <= lvl; at++) value += gain(at);
        }
      }
      if (value === null && id.startsWith('spell:')) {
        values[id] = null;
        baseValues[id] = null;
        details[id] = parts;
        return null;
      }
      if (value === null || !Number.isFinite(value)) throw new Error('Resultado não finito.');
      if (rule?.min != null) value = Math.max(rule.min, value);
      if (rule?.max != null) value = Math.min(rule.max, value);
      if (!Number.isFinite(value)) throw new Error('Resultado não finito.');
      baseValues[id] = value;
      value += temporary(id);
      if (id.startsWith('resource:') || rule?.nonNegative) value = Math.max(0, value);
      if (!Number.isFinite(value)) throw new Error('Resultado não finito.');
      values[id] = value;
      details[id] = parts;
      return value;
    } catch (error) {
      const msg = (error as Error).message;
      errors[id] = msg;
      throw error;
    } finally {
      visiting.delete(id);
    }
  }

  for (const id of referenceIds) {
    try { resolve(id); } catch { /* Each affected target has its own error. */ }
  }

  let casting: { value?: number | null; variables?: Record<string, number>; error?: string };
  try {
    casting = { value: resolve('spellcasting'), variables: details.spellcasting?.[0]?.variables || {} };
  } catch (error) {
    const msg = (error as Error).message;
    casting = { error: msg };
    errors.spellcasting = msg;
  }

  const spells: Record<string, SpellCalculationResult> = {};
  for (const spell of c.spells) {
    const dt = spell.dt || { mode: 'none' as const, bonus: 0, resistance: '' as const };
    try {
      const target = `spell:${spell.id}`;
      const result: SpellCalculationResult = { value: resolve(target), variables: details[target]?.[0]?.variables || {} };
      if (dt.mode === 'global' && (!config.rules[target] || config.rules[target]!.mode === 'default')) {
        result.variables = { ...casting.variables };
        if (details[target]?.[0]) details[target]![0]!.variables = result.variables;
      }
      if (result.value !== null && !Number.isFinite(result.value)) throw new Error('DT não finita.');
      spells[spell.id] = { ...result, mode: dt.mode, bonus: dt.bonus, resistance: dt.resistance || '' };
    } catch (error) {
      const msg = (error as Error).message;
      spells[spell.id] = { error: msg };
      errors[`spell:${spell.id}`] = msg;
    }
  }

  const result: CharacterCalculationResult = { values, baseValues, errors, details, histories, breakdowns, casting, spells };
  if (!validateRules && Object.isFrozen(c)) cache.set(c, result);
  return result;
}

export interface AssertCalculationsOptions {
  allowRuntimeErrors?: boolean;
}

export function assertCalculations(
  c: Character,
  { allowRuntimeErrors = false }: AssertCalculationsOptions = {}
): CharacterCalculationResult {
  const result = calculateCharacter(c, { validateRules: true });
  const failing = Object.entries(result.errors).filter(
    ([, error]) =>
      !allowRuntimeErrors ||
      !error.split(' · ').every(part =>
        /(?:Divisão por zero|A fórmula não produziu um número válido|Resultado não finito|DT não finita)\.$/.test(part)
      )
  );
  if (failing.length) throw new Error(failing.map(([id, error]) => `${id}: ${error}`).join('\n'));
  return result;
}
