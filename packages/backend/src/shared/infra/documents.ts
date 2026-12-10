import { createHash } from 'node:crypto';
import { createStore, migrateDocument, type SheetDocument } from '@cheets/core';

export const hash = (value: string): string => createHash('sha256').update(value).digest('hex');

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map(key => [key, canonical((value as Record<string, unknown>)[key])])
    );
  }
  return value;
}

export const fingerprint = (value: unknown): string => hash(JSON.stringify(canonical(value)));

export function normalizeDocument(raw: unknown): SheetDocument {
  let count = 0;
  function visit(value: unknown, depth = 0): void {
    if (depth > 30 || ++count > 50000) throw new Error('Documento complexo demais.');
    if (value && typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) {
        if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('Chave inválida.');
        visit(item, depth + 1);
      }
    }
  }
  visit(raw);
  const document = migrateDocument(raw, { allowRuntimeErrors: true });
  for (const value of Object.values(document.character.info)) {
    if (!['string', 'number', 'boolean'].includes(typeof value) && value !== null) {
      throw new Error('Identidade inválida.');
    }
  }
  return createStore(document).getDocument();
}
