import { migrateCharacter } from './characterMigration.js';
import { recordFor, recordNameKey } from '../character/componentCatalog.js';
import { validateAppearance } from '../appearance/sheetAppearance.js';
import type { AssertCalculationsOptions } from '../calculations/characterCalculator.js';
import type { SheetDocumentLike } from '../calculations/calculableComponents.js';

export type SheetDocument = SheetDocumentLike;

export function migrateDocument(raw: unknown, options: AssertCalculationsOptions = {}): SheetDocument {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Documento de ficha inválido.');
  }
  const obj = raw as Record<string, unknown>;
  if ('formatVersion' in obj && obj.formatVersion !== 1) {
    throw new Error('Versão de documento incompatível.');
  }
  const enveloped = obj.formatVersion === 1;
  const rawChar = enveloped ? (obj.character as Record<string, unknown>) : obj;
  const character = migrateCharacter(rawChar, options);
  const sheetAppearance = validateAppearance(enveloped ? obj.sheetAppearance : null);
  if (enveloped && rawChar?.schemaVersion === 4) {
    for (const skill of character.skillTables.templates.tormenta20 || []) {
      const previousId = `skill:tormenta20:${skill.key.slice(4)}`;
      const id = `skill:${skill.key}`;
      if (!sheetAppearance.components[previousId]) continue;
      sheetAppearance.components[id] ||= sheetAppearance.components[previousId];
      delete sheetAppearance.components[previousId];
    }
  }
  // A record has a single authoritative name; migrate old visual overrides into its data.
  for (const [id, component] of Object.entries(sheetAppearance.components)) {
    const record = recordFor(character, id);
    if (record && component.label) {
      const key = recordNameKey(record, id);
      record.originalName ||= String(record[key] ?? '');
      record[key] = component.label;
      delete component.label;
      if (!Object.keys(component).length) delete sheetAppearance.components[id];
    }
  }
  return { formatVersion: 1, character, sheetAppearance };
}
