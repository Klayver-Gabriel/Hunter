import {
  findCalculableComponent,
  type CalculableComponent,
  type SheetDocumentLike
} from '../calculations/calculableComponents.js';
import { allSkills, validateSkillTables } from '../character/skillTemplates.js';
import { recordFor, recordNameKey, displayName } from '../character/componentCatalog.js';
import { validateAppearance } from '../appearance/sheetAppearance.js';
import type { CalculationRule } from '../calculations/calculations.js';
import { isRollableTarget, type RollConfig } from '../calculations/diceExpression.js';
import { applyCommand } from './commands.js';
import { calculateCharacter, type CharacterCalculationResult } from '../calculations/characterCalculator.js';

export interface ComponentConfigurationPatch {
  componentId: string;
  createCharacteristic?: { id: string };
  name?: string | null;
  parameters?: Record<string, unknown>;
  rule?: CalculationRule;
  nonNegative?: boolean | null;
  value?: number;
  roll?: RollConfig | null;
}

/** Shared by preview and commit; changes only the caller's private document draft. */
export function applyComponentConfiguration(
  document: SheetDocumentLike,
  patch: ComponentConfigurationPatch
): CalculableComponent {
  if (patch.createCharacteristic) {
    const { id } = patch.createCharacteristic;
    if (
      typeof id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(id) ||
      document.character.calculations.characteristics.some(c => c.id === id) ||
      patch.componentId !== `characteristic:${id}`
    ) {
      throw new Error('Identificador de nova característica inválido.');
    }
    document.character.calculations.characteristics.push({ id, name: 'Nova característica', base: 0 });
  }
  const component = findCalculableComponent(document, patch.componentId);
  const c = document.character;
  const labelId = component.aliases.includes(patch.componentId) ? patch.componentId : component.labelId;
  if (patch.name != null) {
    if (typeof patch.name !== 'string' || !patch.name.trim() || patch.name.length > 120) {
      throw new Error('Nome deve conter de 1 a 120 caracteres.');
    }
    if (patch.name.trim() !== displayName(c, document.sheetAppearance, labelId, component.name)) {
      const record = recordFor(c, labelId);
      if (record) {
        const key = recordNameKey(record, labelId);
        record.originalName ||= String(record[key] ?? '');
        record[key] = patch.name.trim();
      } else {
        (document.sheetAppearance.components[labelId] ||= {}).label = patch.name.trim();
      }
    }
  }
  const params = patch.parameters || {};
  const normalized: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(params)) {
    const field = component.fields.find(f => f.key === key);
    if (!field) throw new Error(`Parâmetro inválido: ${key}.`);
    let value: unknown = raw;
    if (field.type === 'number') {
      value = field.optional && raw === '' ? null : Number(raw);
      if (
        value !== null &&
        (raw === '' ||
          !Number.isFinite(value as number) ||
          (field.min != null && (value as number) < field.min) ||
          (field.step === 1 && !Number.isInteger(value as number)))
      ) {
        throw new Error(`${field.label}: informe um número válido.`);
      }
    } else if (field.type === 'checkbox') {
      if (typeof value !== 'boolean') throw new Error(`${field.label}: valor inválido.`);
    } else if (
      typeof value !== 'string' ||
      (field.type === 'select' && !field.options?.some(o => String(o.value) === value))
    ) {
      throw new Error(`${field.label}: valor inválido.`);
    }
    normalized[key] = value;
  }
  if (component.kind === 'skill') {
    const key = component.id.slice(6);
    const skill = allSkills(c).find(s => s.key === key);
    if (skill) {
      for (const field of ['ability', 'bonus'] as const) {
        if (Object.hasOwn(normalized, field)) {
          (skill as unknown as Record<string, unknown>)[field] = normalized[field];
        }
      }
    }
    validateSkillTables(c.skillTables);
    const state = c.dnd.skills[key];
    if (state && Object.hasOwn(normalized, 'trainingStepId')) {
      const nextStepId = String(normalized.trainingStepId || '');
      state.trainingStepId = nextStepId || null;
    }
  } else {
    for (const [key, value] of Object.entries(normalized)) {
      if (key.startsWith('casting.')) {
        (c.calculations.spellcasting as unknown as Record<string, unknown>)[key.slice(8)] = value;
      } else if (component.kind === 'spell') {
        const spell = c.spells.find(s => `spell:${s.id}` === component.id);
        if (spell) {
          spell.dt ||= { mode: 'none', bonus: 0, resistance: '' };
          if (key.startsWith('dt.')) (spell.dt as unknown as Record<string, unknown>)[key.slice(3)] = value;
          else spell[key] = value;
        }
      } else {
        const parts = key.split('.');
        const leaf = parts.pop()!;
        const target = parts.reduce<Record<string, unknown>>(
          (o, k) => o[k] as Record<string, unknown>,
          c as unknown as Record<string, unknown>
        );
        target[leaf] = value;
      }
    }
  }
  const rule = structuredClone(patch.rule || component.calculation);
  if (patch.nonNegative != null) rule.nonNegative = patch.nonNegative;
  applyCommand(c, 'setCalculationRule', { target: component.id, rule, value: patch.value });
  if (patch.roll !== undefined && isRollableTarget(component.id)) {
    applyCommand(c, 'setRollConfig', { target: component.id, roll: patch.roll });
  }
  document.sheetAppearance = validateAppearance(document.sheetAppearance);
  return component;
}

export function previewComponentConfiguration(
  document: SheetDocumentLike,
  patch: ComponentConfigurationPatch
): { document: SheetDocumentLike; component: CalculableComponent; result: CharacterCalculationResult } {
  const draft = structuredClone(document);
  const component = applyComponentConfiguration(draft, patch);
  return { document: draft, component, result: calculateCharacter(draft.character) };
}
