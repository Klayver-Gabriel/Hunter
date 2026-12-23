import { ABILITIES, SKILLS, type AbilityKey } from '../character/catalog.js';
import {
  ATTRS,
  createDefault,
  DEFAULT_RESOURCES,
  type Character,
  type Resource,
  type SystemOverrides
} from '../character/character.js';
import {
  defaultTrainingStepsForTemplate,
  normalizeTrainingSteps,
  type SkillTemplateRow
} from '../character/skillTemplates.js';
import {
  createCalculations,
  validateCalculations,
  type CalculationsConfig
} from '../calculations/calculations.js';
import {
  createAppearance,
  validateAppearance,
  type SheetAppearance
} from '../appearance/sheetAppearance.js';
import type { SheetDocumentLike } from '../calculations/calculableComponents.js';

export interface SystemAttributesConfig {
  values: Record<AbilityKey, number>;
  labels: Partial<Record<AbilityKey, string>>;
}

export interface SystemProfileConfig {
  skills: SkillTemplateRow[];
  calculations: CalculationsConfig;
  appearance: SheetAppearance;
  attributes: SystemAttributesConfig;
  resources: Resource[];
}

export interface SystemProfile {
  id: string;
  title: string;
  revision: number;
  config: SystemProfileConfig;
}

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function assertSafeTree(value: unknown): void {
  let count = 0;
  function visit(node: unknown, depth = 0): void {
    if (depth > 25 || ++count > 50000) throw new Error('Configuração de sistema complexa demais.');
    if (node && typeof node === 'object') {
      for (const [key, child] of Object.entries(node)) {
        if (['__proto__', 'constructor', 'prototype'].includes(key)) {
          throw new Error('Configuração de sistema inválida.');
        }
        visit(child, depth + 1);
      }
    }
  }
  visit(value);
}

const tormenta: ReadonlyArray<readonly [AbilityKey, ReadonlyArray<readonly [string, string]>]> = [
  ['for', [['atletismo', 'Atletismo'], ['luta', 'Luta']]],
  ['des', [['acrobacia', 'Acrobacia'], ['cavalgar', 'Cavalgar'], ['furtividade', 'Furtividade'], ['iniciativa', 'Iniciativa'], ['ladinagem', 'Ladinagem'], ['pilotagem', 'Pilotagem'], ['pontaria', 'Pontaria'], ['reflexos', 'Reflexos']]],
  ['con', [['fortitude', 'Fortitude']]],
  ['int', [['conhecimento', 'Conhecimento'], ['guerra', 'Guerra'], ['investigacao', 'Investigação'], ['misticismo', 'Misticismo'], ['nobreza', 'Nobreza'], ['oficio', 'Ofício']]],
  ['sab', [['cura', 'Cura'], ['intuicao', 'Intuição'], ['percepcao', 'Percepção'], ['religiao', 'Religião'], ['sobrevivencia', 'Sobrevivência'], ['vontade', 'Vontade']]],
  ['car', [['adestramento', 'Adestramento'], ['atuacao', 'Atuação'], ['diplomacia', 'Diplomacia'], ['enganacao', 'Enganação'], ['intimidacao', 'Intimidação'], ['jogatina', 'Jogatina']]]
];

function defaultSkills(id: 'dnd5e' | 'tormenta20'): SkillTemplateRow[] {
  if (id === 'dnd5e') {
    return SKILLS.map(skill => ({
      ...skill,
      bonus: 0,
      trainingSteps: defaultTrainingStepsForTemplate('dnd5e')
    }));
  }
  return tormenta.flatMap(([ability, skills]) =>
    skills.map(([key, name]) => ({
      key: `t20_${key}`,
      name,
      ability,
      bonus: 0,
      trainingSteps: defaultTrainingStepsForTemplate('tormenta20')
    }))
  );
}

export function createDefaultSystem(id: string): SystemProfile {
  if (id !== 'dnd5e' && id !== 'tormenta20') throw new Error('Sistema padrão desconhecido.');
  return {
    id,
    title: id === 'dnd5e' ? 'D&D 5e' : 'Tormenta20',
    revision: 1,
    config: {
      skills: defaultSkills(id),
      calculations: createCalculations(),
      appearance: createAppearance(),
      attributes: {
        values: Object.fromEntries(ATTRS.map(key => [key, 10])) as Record<AbilityKey, number>,
        labels: {}
      },
      resources: DEFAULT_RESOURCES.map(resource => ({ ...resource }))
    }
  };
}

export const createDefaultSystems = (): SystemProfile[] => [
  createDefaultSystem('dnd5e'),
  createDefaultSystem('tormenta20')
];

export function validateSystemProfile(value: unknown): SystemProfile {
  assertSafeTree(value);
  if (
    !isObject(value) ||
    typeof value.id !== 'string' ||
    !idPattern.test(value.id) ||
    typeof value.title !== 'string' ||
    !value.title.trim() ||
    value.title.trim().length > 120 ||
    !isObject(value.config)
  ) {
    throw new Error('Sistema inválido.');
  }
  const config = value.config;
  if (!Array.isArray(config.skills) || config.skills.length > 100) {
    throw new Error('Tabela de perícias inválida.');
  }
  const seen = new Set<string>();
  const normalizedSkills: SkillTemplateRow[] = [];
  for (const row of config.skills) {
    if (
      !isObject(row) ||
      typeof row.key !== 'string' ||
      !idPattern.test(row.key) ||
      seen.has(row.key) ||
      typeof row.name !== 'string' ||
      !row.name.trim() ||
      row.name.length > 120 ||
      !ABILITIES.some(item => item.key === row.ability) ||
      typeof row.bonus !== 'number' ||
      !Number.isFinite(row.bonus)
    ) {
      throw new Error('Perícia inválida.');
    }
    const trainingSteps = normalizeTrainingSteps(row.trainingSteps, value.id);
    seen.add(row.key);
    normalizedSkills.push({
      key: row.key,
      name: row.name.trim(),
      ability: row.ability as AbilityKey,
      bonus: row.bonus,
      trainingSteps
    });
  }
  if (
    !isObject(config.calculations) ||
    !isObject(config.calculations.rules) ||
    !Array.isArray(config.calculations.characteristics)
  ) {
    throw new Error('Cálculos do sistema inválidos.');
  }
  const validationCharacter = createDefault();
  validationCharacter.calculations = structuredClone(config.calculations) as unknown as CalculationsConfig;
  validationCharacter.resources = structuredClone((config.resources || []) as Resource[]);
  validationCharacter.skillTables = {
    activeId: value.id,
    templates: { [value.id]: structuredClone(normalizedSkills) }
  };
  validateCalculations(validationCharacter);
  validateAppearance(config.appearance);
  if (
    !isObject(config.attributes) ||
    !isObject(config.attributes.values) ||
    !isObject(config.attributes.labels)
  ) {
    throw new Error('Atributos do sistema inválidos.');
  }
  for (const key of ATTRS) {
    const amount = config.attributes.values[key];
    if (typeof amount !== 'number' || !Number.isFinite(amount)) {
      throw new Error('Valor padrão de atributo inválido.');
    }
    const label = config.attributes.labels[key];
    if (label != null && (typeof label !== 'string' || !label.trim() || label.length > 120)) {
      throw new Error('Nome de atributo inválido.');
    }
  }
  if (!Array.isArray(config.resources) || config.resources.length > 100) {
    throw new Error('Recursos do sistema inválidos.');
  }
  const resourceIds = new Set<string>();
  for (const resource of config.resources) {
    if (
      !isObject(resource) ||
      typeof resource.id !== 'string' ||
      !idPattern.test(resource.id) ||
      resourceIds.has(resource.id) ||
      typeof resource.name !== 'string' ||
      !resource.name.trim() ||
      resource.name.length > 120 ||
      typeof resource.type !== 'string' ||
      typeof resource.max !== 'number' ||
      !Number.isFinite(resource.max)
    ) {
      throw new Error('Recurso do sistema inválido.');
    }
    resourceIds.add(resource.id);
  }
  const clonedConfig = structuredClone(config) as unknown as SystemProfileConfig;
  clonedConfig.skills = normalizedSkills;
  return {
    id: value.id,
    title: value.title.trim(),
    revision: typeof value.revision === 'number' && Number.isSafeInteger(value.revision) ? value.revision : 1,
    config: clonedConfig
  };
}

function itemIdentity(item: Record<string, unknown>): string {
  return String(item.id || item.key);
}

function isIdentifiedArray(items: unknown[]): items is Record<string, unknown>[] {
  return items.every(item => isObject(item) && typeof (item.id || item.key) === 'string');
}

function objectMerge(base: unknown, override: unknown): unknown {
  if (Array.isArray(base) && Array.isArray(override) && isIdentifiedArray([...base, ...override])) {
    const baseItems = base as Record<string, unknown>[];
    const overrideItems = override as Record<string, unknown>[];
    const changes = new Map(overrideItems.map(item => [itemIdentity(item), item]));
    const removed = new Set(overrideItems.filter(item => Boolean(item.removed)).map(itemIdentity));
    const result = baseItems
      .filter(item => !removed.has(itemIdentity(item)))
      .map(item => {
        const change = changes.get(itemIdentity(item));
        return change ? objectMerge(item, change) : structuredClone(item);
      });
    const known = new Set(baseItems.map(itemIdentity));
    return result.concat(
      overrideItems
        .filter(item => !item.removed && !known.has(itemIdentity(item)))
        .map(item => structuredClone(item))
    );
  }
  if (!isObject(base) || !isObject(override)) return structuredClone(override ?? base);
  const result = structuredClone(base);
  for (const [key, value] of Object.entries(override)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) continue;
    if (value === null) delete result[key];
    else {
      result[key] =
        (isObject(value) || Array.isArray(value)) && (isObject(base[key]) || Array.isArray(base[key]))
          ? objectMerge(base[key], value)
          : structuredClone(value);
    }
  }
  return result;
}

function difference(base: unknown, current: unknown): unknown {
  if (JSON.stringify(base) === JSON.stringify(current)) return undefined;
  if (Array.isArray(base) && Array.isArray(current) && isIdentifiedArray([...base, ...current])) {
    const baseItems = base as Record<string, unknown>[];
    const currentItems = current as Record<string, unknown>[];
    const baseById = new Map(baseItems.map(item => [itemIdentity(item), item]));
    const currentById = new Map(currentItems.map(item => [itemIdentity(item), item]));
    const result: Record<string, unknown>[] = [];
    for (const item of currentItems) {
      const id = itemIdentity(item);
      const original = baseById.get(id);
      if (!original) result.push(structuredClone(item));
      else {
        const changed = difference(original, item);
        if (changed !== undefined && isObject(changed)) {
          result.push({ [Object.hasOwn(item, 'id') ? 'id' : 'key']: id, ...changed });
        }
      }
    }
    for (const item of baseItems) {
      if (!currentById.has(itemIdentity(item))) {
        result.push({ [Object.hasOwn(item, 'id') ? 'id' : 'key']: itemIdentity(item), removed: true });
      }
    }
    return result.length ? result : undefined;
  }
  if (!isObject(base) || !isObject(current)) return structuredClone(current);
  const result: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(base), ...Object.keys(current)])) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) continue;
    if (!Object.hasOwn(current, key)) result[key] = null;
    else {
      const changed = difference(base[key], current[key]);
      if (changed !== undefined) result[key] = changed;
    }
  }
  return result;
}

function appearanceForSystem(profile: SystemProfile): SheetAppearance {
  const appearance = validateAppearance(profile.config.appearance);
  for (const [key, label] of Object.entries(profile.config.attributes.labels || {})) {
    if (!label) continue;
    appearance.components[`attribute:${key}`] ||= {};
    appearance.components[`attribute:${key}`]!.label = label;
    appearance.components[`save:${key}`] ||= {};
    appearance.components[`save:${key}`]!.label = label;
  }
  return appearance;
}

interface SkillOverrideRow extends Partial<SkillTemplateRow> {
  key: string;
  removed?: boolean;
}

function skillDifference(base: SkillTemplateRow[], current: SkillTemplateRow[]): SkillOverrideRow[] {
  const baseById = new Map(base.map(row => [row.key, row]));
  const currentById = new Map(current.map(row => [row.key, row]));
  const result: SkillOverrideRow[] = [];
  for (const row of current) {
    const original = baseById.get(row.key);
    if (!original) {
      result.push({ ...row });
      continue;
    }
    const changed: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) {
      if (JSON.stringify(value) !== JSON.stringify((original as unknown as Record<string, unknown>)[key])) {
        changed[key] = structuredClone(value);
      }
    }
    if (Object.keys(changed).length) result.push({ key: row.key, ...changed } as SkillOverrideRow);
  }
  for (const row of base) {
    if (!currentById.has(row.key)) result.push({ key: row.key, removed: true });
  }
  return result;
}

function mergeRows(base: SkillTemplateRow[], overrideRows: unknown, systemId: string): SkillTemplateRow[] {
  if (!Array.isArray(overrideRows)) return structuredClone(base);
  const typed = overrideRows as SkillOverrideRow[];
  const removed = new Set(typed.filter(row => row.removed).map(row => row.key));
  const rows = typed.filter(row => !row.removed);
  const overrides = new Map(rows.map(row => [row.key, row]));
  const result = base
    .filter(row => !removed.has(row.key))
    .map(row => {
      const merged = overrides.has(row.key)
        ? ({ ...structuredClone(row), ...structuredClone(overrides.get(row.key)) } as SkillTemplateRow)
        : structuredClone(row);
      merged.trainingSteps = normalizeTrainingSteps(merged.trainingSteps, systemId);
      return merged;
    });
  const known = new Set(base.map(row => row.key));
  return result.concat(
    rows
      .filter(row => !known.has(row.key))
      .map(row => {
        const cloned = structuredClone(row) as SkillTemplateRow;
        cloned.trainingSteps = normalizeTrainingSteps(cloned.trainingSteps, systemId);
        return cloned;
      })
  );
}

function normalizedResources(resources: Resource[] = []): Resource[] {
  return resources.map(({ baseMax, max, ...resource }) => ({ ...resource, max: baseMax ?? max }));
}

export function resolveSystemDocument(
  raw: SheetDocumentLike,
  system: SystemProfile | null | undefined,
  { allowLegacy = true }: { allowLegacy?: boolean } = {}
): SheetDocumentLike {
  if (!system) return raw;
  const profile = validateSystemProfile(system);
  const result = structuredClone(raw);
  const character = result.character;
  const overrides = (character.systemOverrides || {}) as SystemOverrides & Record<string, unknown>;
  assertSafeTree(overrides);
  const profilesMap = overrides.profiles as Record<string, Record<string, unknown>> | undefined;
  const skillsBySystemMap = overrides.skillsBySystem as Record<string, unknown> | undefined;
  const profileOverrides = profilesMap?.[profile.id];
  const legacy = allowLegacy && character.systemId === profile.id && !profileOverrides;
  let skillOverrides = profileOverrides?.skills;
  let calculationOverrides = profileOverrides?.calculations;
  let attributeOverrides = profileOverrides?.attributes;
  let resourceOverrides = profileOverrides?.resources;
  let appearanceOverrides = profileOverrides?.appearance;
  if (legacy) {
    skillOverrides ??= skillsBySystemMap?.[profile.id] ?? overrides.skills;
    if (skillOverrides == null && character.skillTables?.templates?.[profile.id]) {
      skillOverrides = skillDifference(profile.config.skills, character.skillTables.templates[profile.id]!);
    }
    calculationOverrides ??= overrides.calculations ?? difference(profile.config.calculations, character.calculations) ?? {};
    attributeOverrides ??= overrides.attributes ?? difference(profile.config.attributes.values, character.attributes) ?? {};
    resourceOverrides ??= overrides.resources ?? difference(profile.config.resources, normalizedResources(character.resources)) ?? [];
    appearanceOverrides ??= result.sheetAppearance;
  }

  character.attributes = objectMerge(profile.config.attributes.values, attributeOverrides || {}) as Record<AbilityKey, number>;
  character.resources = objectMerge(profile.config.resources, resourceOverrides || []) as Resource[];
  const sanitizedCalcOverrides = isObject(calculationOverrides)
    ? structuredClone(calculationOverrides)
    : {};
  // Never let a legacy `presets: null` override wipe out presets added to the system profile.
  if (sanitizedCalcOverrides.presets === null) {
    delete sanitizedCalcOverrides.presets;
  }
  character.calculations = objectMerge(profile.config.calculations, sanitizedCalcOverrides) as CalculationsConfig;
  if (Array.isArray(profile.config.calculations.presets) && profile.config.calculations.presets.length > 0) {
    const basePresets = structuredClone(profile.config.calculations.presets);
    const overridePresets = sanitizedCalcOverrides.presets;
    character.calculations.presets = Array.isArray(overridePresets)
      ? (objectMerge(basePresets, overridePresets) as CalculationsConfig['presets'])
      : basePresets;
  }
  character.skillTables = {
    activeId: profile.id,
    templates: { [profile.id]: mergeRows(profile.config.skills, skillOverrides, profile.id) }
  };
  const systemAppearance = appearanceForSystem(profile);
  const personalAppearance = validateAppearance(appearanceOverrides || createAppearance());
  result.sheetAppearance = {
    version: 1,
    components: objectMerge(systemAppearance.components, personalAppearance.components) as SheetAppearance['components'],
    layouts: objectMerge(systemAppearance.layouts, personalAppearance.layouts) as SheetAppearance['layouts']
  };
  character.systemId = profile.id;
  character.systemTitle = profile.title;
  return result;
}

export function captureSystemOverrides(
  raw: SheetDocumentLike,
  system: SystemProfile | null | undefined
): SheetDocumentLike {
  if (!system) return raw;
  const profile = validateSystemProfile(system);
  const result = structuredClone(raw);
  const character = result.character;
  const overrides = structuredClone(character.systemOverrides || {}) as SystemOverrides & Record<string, unknown>;
  assertSafeTree(overrides);

  const profiles: Record<string, Record<string, unknown>> = {
    ...((overrides.profiles as Record<string, Record<string, unknown>> | undefined) || {})
  };
  for (const [id, skills] of Object.entries(overrides.skillsBySystem || {})) {
    profiles[id] ||= {};
    profiles[id]!.skills ??= structuredClone(skills);
  }
  const rows = character.skillTables?.templates?.[profile.id] || [];
  const skillChanges = skillDifference(profile.config.skills, rows);
  const profileOverrides: Record<string, unknown> = { ...(profiles[profile.id] || {}) };
  profileOverrides.skills = skillChanges;
  const calculationChanges = difference(profile.config.calculations, character.calculations);
  profileOverrides.calculations = calculationChanges || {};
  profileOverrides.attributes = difference(profile.config.attributes.values, character.attributes) || {};
  profileOverrides.resources = difference(profile.config.resources, normalizedResources(character.resources)) || [];
  const appearanceDiff = (difference(appearanceForSystem(profile), result.sheetAppearance) || {}) as {
    components?: SheetAppearance['components'];
    layouts?: { desktop?: SheetAppearance['layouts']['desktop']; mobile?: SheetAppearance['layouts']['mobile'] };
  };
  const appearanceOverride: SheetAppearance = {
    version: 1,
    components: appearanceDiff.components || {},
    layouts: {
      desktop: appearanceDiff.layouts?.desktop || {},
      mobile: appearanceDiff.layouts?.mobile || {}
    }
  };
  profileOverrides.appearance = appearanceOverride;
  profiles[profile.id] = profileOverrides;

  delete overrides.skills;
  delete overrides.skillsBySystem;
  delete overrides.calculations;
  delete overrides.attributes;
  delete overrides.resources;
  overrides.profiles = profiles;
  character.systemOverrides = overrides;
  result.sheetAppearance = structuredClone(appearanceOverride);
  return result;
}

export interface PromoteToSystemOptions {
  includeSkills?: boolean;
  includeCalculations?: boolean;
  includeAppearance?: boolean;
  includeAttributes?: boolean;
  includeResources?: boolean;
}

export interface SystemTemplateBundle {
  format: 'cheets-system-template';
  version: 1;
  title: string;
  config: SystemProfileConfig;
}

const CHARACTER_ONLY_APPEARANCE_RE = /^(?:spell:|record:(?:weapons|armors|powers|spells|journal|buffs):)/;

function sanitizeSkillsFromSheet(character: Character, appearance: SheetAppearance): SkillTemplateRow[] {
  const activeId = character.skillTables?.activeId || character.systemId || 'dnd5e';
  const rawSkills = character.skillTables?.templates?.[activeId] || defaultSkills('dnd5e');
  return rawSkills.map(row => {
    const customLabel = appearance.components[`skill:${row.key}`]?.label?.trim();
    return {
      key: row.key,
      name: customLabel || row.name.trim(),
      ability: row.ability,
      bonus: Number(row.bonus) || 0,
      trainingSteps: normalizeTrainingSteps(row.trainingSteps, activeId)
    };
  });
}

function sanitizeCalculationsFromSheet(
  character: Character,
  validSkillKeys: Set<string>,
  validResourceIds: Set<string>
): CalculationsConfig {
  const source = structuredClone(character.calculations || createCalculations());
  const cleanedRules: CalculationsConfig['rules'] = {};
  for (const [id, rule] of Object.entries(source.rules || {})) {
    if (id.startsWith('spell:')) continue;
    if (id.startsWith('skill:') && !validSkillKeys.has(id.slice(6))) continue;
    if (id.startsWith('resource:') && !validResourceIds.has(id.slice(9))) continue;
    const nextRule = structuredClone(rule);
    delete nextRule.history;
    cleanedRules[id] = nextRule;
  }
  const cleanedRolls: NonNullable<CalculationsConfig['rolls']> = {};
  for (const [id, roll] of Object.entries(source.rolls || {})) {
    if (id.startsWith('spell:')) continue;
    if (id.startsWith('skill:') && !validSkillKeys.has(id.slice(6))) continue;
    cleanedRolls[id] = structuredClone(roll);
  }
  const cleanedPresets = Array.isArray(source.presets)
    ? source.presets.map(preset => {
        const presetRules: CalculationsConfig['rules'] = {};
        for (const [id, rule] of Object.entries(preset.rules || {})) {
          if (id.startsWith('spell:')) continue;
          if (id.startsWith('skill:') && !validSkillKeys.has(id.slice(6))) continue;
          if (id.startsWith('resource:') && !validResourceIds.has(id.slice(9))) continue;
          const nextRule = structuredClone(rule);
          delete nextRule.history;
          presetRules[id] = nextRule;
        }
        return {
          ...structuredClone(preset),
          rules: presetRules
        };
      })
    : undefined;
  return {
    ...createCalculations(),
    ...source,
    rules: cleanedRules,
    rolls: cleanedRolls,
    ...(cleanedPresets && cleanedPresets.length > 0 ? { presets: cleanedPresets } : {}),
    activePresetId: null
  };
}

function sanitizeAppearanceFromSheet(appearance: SheetAppearance, validSkillKeys: Set<string>): SheetAppearance {
  const validated = validateAppearance(appearance);
  const components: SheetAppearance['components'] = {};
  for (const [id, entry] of Object.entries(validated.components)) {
    if (CHARACTER_ONLY_APPEARANCE_RE.test(id)) continue;
    if (id.startsWith('skill:') && !validSkillKeys.has(id.slice(6))) continue;
    components[id] = structuredClone(entry);
  }
  return {
    version: 1,
    components,
    layouts: structuredClone(validated.layouts)
  };
}

function sanitizeResourcesFromSheet(character: Character): Resource[] {
  return (character.resources || DEFAULT_RESOURCES).map(r => {
    const max = Number.isFinite(Number(r.baseMax)) ? Number(r.baseMax) : Number(r.max) || 0;
    const next: Resource = {
      id: r.id,
      name: String(r.name || 'Recurso').trim() || 'Recurso',
      type: r.type,
      current: max,
      max,
      removable: r.removable
    };
    if (r.originalName) next.originalName = r.originalName;
    return next;
  });
}

function sanitizeAttributesFromSheet(
  character: Character,
  appearance: SheetAppearance
): SystemAttributesConfig {
  const values = Object.fromEntries(
    ATTRS.map(key => [key, Number.isFinite(Number(character.attributes[key])) ? Number(character.attributes[key]) : 10])
  ) as Record<AbilityKey, number>;
  const labels: Partial<Record<AbilityKey, string>> = {};
  for (const key of ATTRS) {
    const customLabel = appearance.components[`attribute:${key}`]?.label?.trim();
    if (customLabel) labels[key] = customLabel.slice(0, 120);
  }
  return { values, labels };
}

export function buildSystemConfigFromSheet(
  document: SheetDocumentLike,
  baseConfig?: SystemProfileConfig,
  options: PromoteToSystemOptions = {}
): SystemProfileConfig {
  const {
    includeSkills = true,
    includeCalculations = true,
    includeAppearance = true,
    includeAttributes = true,
    includeResources = true
  } = options;

  const fallback = baseConfig ? structuredClone(baseConfig) : createDefaultSystem('dnd5e').config;
  const character = document.character;
  const appearance = validateAppearance(document.sheetAppearance || createAppearance());

  const skills = includeSkills ? sanitizeSkillsFromSheet(character, appearance) : fallback.skills;
  const validSkillKeys = new Set(skills.map(s => s.key));

  const resources = includeResources ? sanitizeResourcesFromSheet(character) : fallback.resources;
  const validResourceIds = new Set(resources.map(r => r.id));

  const calculations = includeCalculations
    ? sanitizeCalculationsFromSheet(character, validSkillKeys, validResourceIds)
    : (() => {
        const cloned = structuredClone(fallback.calculations);
        for (const key of Object.keys(cloned.rules || {})) {
          if (key.startsWith('skill:') && !validSkillKeys.has(key.slice(6))) delete cloned.rules[key];
          if (key.startsWith('resource:') && !validResourceIds.has(key.slice(9))) delete cloned.rules[key];
        }
        for (const key of Object.keys(cloned.rolls || {})) {
          if (key.startsWith('skill:') && !validSkillKeys.has(key.slice(6))) delete cloned.rolls![key];
        }
        return cloned;
      })();

  const attributes = includeAttributes
    ? sanitizeAttributesFromSheet(character, appearance)
    : fallback.attributes;

  const nextAppearance = includeAppearance
    ? sanitizeAppearanceFromSheet(appearance, validSkillKeys)
    : fallback.appearance;

  const validated = validateSystemProfile({
    id: character.systemId || 'custom_system',
    title: character.systemTitle || 'Sistema personalizado',
    revision: 1,
    config: {
      skills,
      calculations,
      appearance: nextAppearance,
      attributes,
      resources
    }
  });
  return validated.config;
}

export function exportSystemTemplateBundle(
  profile: Pick<SystemProfile, 'title' | 'config'>
): SystemTemplateBundle {
  const validated = validateSystemProfile({
    id: 'template_export',
    title: profile.title || 'Sistema personalizado',
    revision: 1,
    config: profile.config
  });
  return {
    format: 'cheets-system-template',
    version: 1,
    title: validated.title,
    config: validated.config
  };
}

export function parseSystemTemplateBundle(raw: unknown): {
  title: string;
  config: SystemProfileConfig;
} {
  assertSafeTree(raw);
  if (!isObject(raw)) {
    throw new Error('Arquivo de template de sistema inválido.');
  }
  const candidateConfig = raw.config;
  const candidateTitle = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Sistema importado';
  const validated = validateSystemProfile({
    id: typeof raw.id === 'string' && idPattern.test(raw.id) ? raw.id : 'imported_system',
    title: candidateTitle,
    revision: 1,
    config: candidateConfig
  });
  return {
    title: validated.title,
    config: validated.config
  };
}

export function systemDefaultsFromCharacter(
  character: Character,
  appearance: SheetAppearance = createAppearance()
): SystemProfile {
  const activeId = character.skillTables?.activeId || 'dnd5e';
  const config = buildSystemConfigFromSheet({
    formatVersion: 1,
    character,
    sheetAppearance: appearance
  });
  return validateSystemProfile({
    id: character.systemId || activeId,
    title: character.systemTitle || 'Novo sistema',
    revision: 1,
    config
  });
}

export function legacySystemOverrides(character: Character): {
  skillsBySystem: Record<string, SkillOverrideRow[]>;
  calculations: Record<string, unknown>;
} {
  const tables = character.skillTables?.templates || {};
  const skillsBySystem: Record<string, SkillOverrideRow[]> = {};
  for (const id of ['dnd5e', 'tormenta20'] as const) {
    const rows = tables[id];
    if (!Array.isArray(rows)) continue;
    const base = createDefaultSystem(id).config.skills;
    const current = new Map(rows.map(row => [row.key, row]));
    const defaults = new Map(base.map(row => [row.key, row]));
    const changes: SkillOverrideRow[] = rows.filter(
      row => !defaults.has(row.key) || JSON.stringify(row) !== JSON.stringify(defaults.get(row.key))
    );
    for (const row of base) {
      if (!current.has(row.key)) changes.push({ key: row.key, removed: true });
    }
    if (changes.length) skillsBySystem[id] = changes;
  }
  const standard = createCalculations();
  const original = character.calculations || standard;
  const calculations: Record<string, unknown> = {};
  if (Object.keys(original.rules || {}).length) calculations.rules = structuredClone(original.rules);
  if (Object.keys(original.rolls || {}).length) calculations.rolls = structuredClone(original.rolls);
  if (
    original.attributeModifier &&
    JSON.stringify(original.attributeModifier) !== JSON.stringify(standard.attributeModifier)
  ) {
    calculations.attributeModifier = structuredClone(original.attributeModifier);
  }
  if (original.leveling) {
    calculations.leveling = structuredClone(original.leveling);
  }
  if (Array.isArray(original.presets) && original.presets.length > 0) {
    calculations.presets = structuredClone(original.presets);
  }
  if (original.criticalRule) {
    calculations.criticalRule = structuredClone(original.criticalRule);
  }
  if ((original.characteristics || []).length) calculations.characteristics = structuredClone(original.characteristics);
  if (JSON.stringify(original.spellcasting) !== JSON.stringify(standard.spellcasting)) {
    calculations.spellcasting = structuredClone(original.spellcasting);
  }
  return { skillsBySystem, calculations };
}
