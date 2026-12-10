import type { MigrateDocumentFn, SheetDocument } from '@cheets/core';
import { SHEET_KEY, LEGACY_KEY, BACKUP_KEY, type StorageBackend } from './sheetRepository.js';

export interface LocalSheetCandidate {
  key: string;
  document: SheetDocument;
  title: string;
  source: string;
  bytes: number;
}

export async function importKey(raw: string): Promise<string> {
  const bytes = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return `browser:${Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

export async function localCandidates(
  storage: StorageBackend,
  migrate: MigrateDocumentFn
): Promise<LocalSheetCandidate[]> {
  const result: LocalSheetCandidate[] = [];
  const seen = new Set<string>();
  const sources: ReadonlyArray<readonly [string, string]> = [
    ['Ficha atual', SHEET_KEY],
    ['Ficha legada', LEGACY_KEY],
    ['Backup local', BACKUP_KEY]
  ];
  for (const [source, key] of sources) {
    const raw = storage.getItem(key);
    if (!raw) continue;
    try {
      const document = migrate(JSON.parse(raw), { allowRuntimeErrors: true });
      const id = await importKey(raw);
      if (seen.has(id)) continue;
      seen.add(id);
      result.push({
        key: id,
        document,
        title: document.character.info.name || 'Sem título',
        source,
        bytes: new TextEncoder().encode(raw).length
      });
    } catch {
      /* An invalid original is retained for the existing recovery flow. */
    }
  }
  return result;
}
