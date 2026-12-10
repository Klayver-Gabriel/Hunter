import { createAppearance, validateAppearance, validId, type SheetAppearance } from '../appearance/sheetAppearance.js';
import type { Character } from '../character/character.js';
import type { SkillTemplateRow } from '../character/skillTemplates.js';
import { applyCommand, type SheetCommandPayload } from './commands.js';
import { level } from '../calculations/common.js';
import { calculateCharacter } from '../calculations/characterCalculator.js';
import { createCalculations, createTemporal } from '../calculations/calculations.js';
import { componentCatalog, recordFor, recordNameKey } from '../character/componentCatalog.js';
import { initializeSkillTables } from '../character/skillTemplates.js';
import { currentResourceId } from '../calculations/calculationTargets.js';
import { applyComponentConfiguration, type ComponentConfigurationPatch } from './componentConfiguration.js';
import {
  captureSystemOverrides,
  resolveSystemDocument,
  validateSystemProfile,
  type SystemProfile
} from '../systems/gameSystems.js';
import type { SheetDocument } from '../migrations/documentMigration.js';

export function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function synchronize(c: Character): Character {
  initializeSkillTables(c);
  c.calculations ||= createCalculations();
  c.temporal ||= createTemporal();
  for (const resource of c.resources) resource.baseMax ??= resource.max;
  const result = calculateCharacter(c);
  for (const resource of c.resources) {
    const value = result.values[`resource:${resource.id}`];
    if (value != null) {
      resource.max = value;
      resource.current = result.values[currentResourceId(`resource:${resource.id}`)] ?? resource.current;
    }
  }
  for (const [id, history] of Object.entries(result.histories)) {
    const rule = c.calculations.rules[id];
    if (rule) rule.history = history;
  }
  c.dnd.vitality.hitDiceRemaining = Math.min(level(c), Math.max(0, Number(c.dnd.vitality.hitDiceRemaining) || 0));
  return c;
}

export type StoreListener = (state: Character, scope: string) => void;

export interface ComponentCustomizationChange {
  id: string;
  label?: string | null;
  hidden?: boolean;
}

export interface SheetStore {
  getState(): Character;
  getDocument(): SheetDocument;
  getPersistentDocument(): SheetDocument;
  setSystemProfiles(profiles: SystemProfile[] | null | undefined): SystemProfile[];
  getSystemProfiles(): SystemProfile[];
  selectSystem(id: string): boolean;
  replaceDocument(next: SheetDocument): boolean;
  subscribe(listener: StoreListener): () => void;
  configureComponent(patch: ComponentConfigurationPatch): boolean;
  customizeComponents(changes: ComponentCustomizationChange[]): boolean;
  renameComponent(id: string, label: string | null): boolean;
  setComponentHidden(id: string, hidden: boolean): boolean;
  dispatch(type: string, payload?: SheetCommandPayload): boolean;
}

export function createStore(initial: SheetDocument | Character): SheetStore {
  const systemProfiles = new Map<string, SystemProfile>();

  function withSystem(document: SheetDocument): SheetDocument {
    const profile = document.character.systemId ? systemProfiles.get(document.character.systemId) : undefined;
    return profile ? resolveSystemDocument(document, profile) : document;
  }

  function documentSnapshot(): SheetDocument {
    const document: SheetDocument = { formatVersion: 1, character: state, sheetAppearance: appearance };
    const profile = state.systemId ? systemProfiles.get(state.systemId) : undefined;
    const snapshot = profile ? captureSystemOverrides(document, profile) : structuredClone(document);
    delete snapshot.character.systemTitle;
    delete snapshot.character.systemTitles;
    return snapshot;
  }

  function withSystemTitles(document: SheetDocument): SheetDocument {
    const result = structuredClone(document);
    if (!result.character.systemId) return result;
    result.character.systemTitles = Object.fromEntries(
      [...systemProfiles.values()].map(profile => [profile.id, profile.title])
    );
    result.character.systemTitle = systemProfiles.get(result.character.systemId)?.title || result.character.systemId;
    return result;
  }

  const baseDoc: SheetDocument =
    'character' in initial && initial.character
      ? (initial as SheetDocument)
      : { formatVersion: 1, character: initial as Character, sheetAppearance: createAppearance() };

  const prepared = withSystemTitles(withSystem(baseDoc));
  let state: Character = freeze(synchronize(structuredClone(prepared.character)));
  let appearance: SheetAppearance = freeze(validateAppearance(prepared.sheetAppearance || createAppearance()));
  const listeners = new Set<StoreListener>();

  function publish(next: Character, scope: string, nextAppearance: SheetAppearance = appearance): void {
    state = freeze(synchronize(next));
    appearance = freeze(nextAppearance);
    for (const listener of listeners) listener(state, scope);
  }

  function updateComponent(id: string, key: 'label' | 'hidden', value: string | boolean | null, scope: string): boolean {
    if (!validId(id)) throw new Error('Componente inválido.');
    const next = structuredClone(appearance);
    const component = next.components[id] || {};
    if (value === null) delete component[key];
    else (component as Record<string, unknown>)[key] = value;
    if (Object.keys(component).length) next.components[id] = component;
    else delete next.components[id];
    const validated = validateAppearance(next);
    if (JSON.stringify(validated) === JSON.stringify(appearance)) return false;
    appearance = freeze(validated);
    for (const listener of listeners) listener(state, scope);
    return true;
  }

  return {
    getState: () => state,
    getDocument: () => ({ formatVersion: 1, character: state, sheetAppearance: appearance }),
    getPersistentDocument: documentSnapshot,
    setSystemProfiles(profiles) {
      const snapshot = documentSnapshot();
      systemProfiles.clear();
      for (const value of profiles || []) {
        const profile = validateSystemProfile(value);
        systemProfiles.set(profile.id, profile);
      }
      const next = withSystemTitles(withSystem(snapshot));
      state = freeze(synchronize(structuredClone(next.character)));
      appearance = freeze(validateAppearance(next.sheetAppearance));
      for (const listener of listeners) listener(state, 'systemProfiles');
      return [...systemProfiles.values()];
    },
    getSystemProfiles: () => [...systemProfiles.values()],
    selectSystem(id) {
      const profile = systemProfiles.get(id);
      if (!profile) throw new Error('Sistema indisponível nesta conta.');
      if (id === state.systemId) return true;
      const snapshot = documentSnapshot();
      snapshot.character.systemId = id;
      snapshot.sheetAppearance = createAppearance();
      const next = withSystemTitles(resolveSystemDocument(snapshot, profile, { allowLegacy: false }));
      state = freeze(synchronize(structuredClone(next.character)));
      appearance = freeze(validateAppearance(next.sheetAppearance));
      for (const listener of listeners) listener(state, 'selectSystem');
      return true;
    },
    replaceDocument(next) {
      const resolved = withSystemTitles(withSystem(next));
      const nextAppearance = freeze(validateAppearance(resolved.sheetAppearance));
      const nextState = freeze(synchronize(structuredClone(resolved.character)));
      appearance = nextAppearance;
      state = nextState;
      for (const listener of listeners) listener(state, 'replace');
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    configureComponent(patch) {
      const document: SheetDocument = {
        formatVersion: 1,
        character: structuredClone(state),
        sheetAppearance: structuredClone(appearance)
      };
      applyComponentConfiguration(document, patch);
      document.character.meta.updatedAt = new Date().toISOString();
      publish(document.character, 'configureComponent', validateAppearance(document.sheetAppearance));
      return true;
    },
    customizeComponents(changes) {
      const next = structuredClone(appearance);
      const draft = structuredClone(state);
      const catalog = componentCatalog(state, appearance);
      for (const change of changes) {
        const entry = catalog.find(e => e.id === change.id);
        if (!entry) throw new Error('Componente inexistente.');
        const component = (next.components[change.id] ||= {});
        if (Object.hasOwn(change, 'label')) {
          if (
            change.label !== null &&
            (typeof change.label !== 'string' || !change.label.trim() || change.label.length > 120)
          ) {
            throw new Error('Nome deve conter de 1 a 120 caracteres.');
          }
          const record = recordFor(draft, change.id);
          if (record) {
            const key = recordNameKey(record, change.id);
            record.originalName ||= String(record[key] ?? '');
            record[key] = change.label === null ? record.originalName : change.label.trim();
            delete component.label;
          } else if (change.label === null) {
            delete component.label;
          } else {
            component.label = change.label.trim();
          }
        }
        if (Object.hasOwn(change, 'hidden')) {
          if (typeof change.hidden !== 'boolean') throw new Error('Visibilidade inválida.');
          if (change.hidden) component.hidden = true;
          else delete component.hidden;
        }
        if (!Object.keys(component).length) delete next.components[change.id];
      }
      const validated = freeze(validateAppearance(next));
      const nextState = freeze(synchronize(draft));
      appearance = validated;
      state = nextState;
      for (const listener of listeners) listener(state, 'customizeComponents');
      return true;
    },
    renameComponent(id, label) {
      if (recordFor(state, id)) return this.customizeComponents([{ id, label }]);
      if (!validId(id)) throw new Error('Componente inválido.');
      if (label !== null && (typeof label !== 'string' || !label.trim() || label.length > 120)) {
        throw new Error('Nome deve conter de 1 a 120 caracteres.');
      }
      return updateComponent(id, 'label', label, 'renameComponent');
    },
    setComponentHidden(id, hidden) {
      if (typeof hidden !== 'boolean') throw new Error('Visibilidade inválida.');
      return updateComponent(id, 'hidden', hidden ? true : null, 'setComponentHidden');
    },
    dispatch(type, payload = {}) {
      const draft = structuredClone(state);
      applyCommand(draft, type, payload);
      let nextAppearance = appearance;
      if (type === 'saveSkillTemplate') {
        // The template editor starts with displayed names; commit them as table data.
        nextAppearance = structuredClone(appearance);
        const templateId = String(payload.id ?? '');
        const incomingSkills = (payload.skills as SkillTemplateRow[]) || [];
        for (const skill of state.skillTables.templates[templateId] || []) {
          if (!incomingSkills.some(row => row.key === skill.key)) {
            delete nextAppearance.components[`skill:${skill.key}`];
          }
        }
        for (const skill of incomingSkills) {
          const id = `skill:${skill.key}`;
          const component = nextAppearance.components[id];
          if (!component) continue;
          delete component.label;
          if (!Object.keys(component).length) delete nextAppearance.components[id];
        }
      }
      draft.meta.updatedAt = new Date().toISOString();
      publish(draft, type, nextAppearance);
      return true;
    }
  };
}
