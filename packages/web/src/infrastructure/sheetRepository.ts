import type { Result, SheetLoadResult, SheetRepository } from '@cheets/core';

export const SHEET_KEY = 'hunterscodex:sheet:v1';
export const LEGACY_KEY = 'hunterscodex:character:v1';
export const BACKUP_KEY = 'hunterscodex:sheet:backup';

export interface StorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export function createSheetRepository(getBackend: () => StorageBackend): SheetRepository {
  const write = (key: string, value: string): Result<void> => {
    try {
      getBackend().setItem(key, value);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
    }
  };
  return {
    load(): SheetLoadResult {
      let raw: string | null = null;
      try {
        let source = SHEET_KEY;
        raw = getBackend().getItem(source);
        if (raw === null) {
          source = LEGACY_KEY;
          raw = getBackend().getItem(source);
        }
        return {
          ok: true,
          empty: raw === null,
          raw,
          value: raw === null ? null : (JSON.parse(raw) as unknown),
          source
        };
      } catch (error) {
        return { ok: false, raw, error: error instanceof Error ? error : new Error(String(error)) };
      }
    },
    save(document: unknown): Result<void> {
      return write(SHEET_KEY, JSON.stringify(document));
    },
    backup(raw: string): Result<void> {
      return write(BACKUP_KEY, raw);
    }
  };
}

export function createMemoryBackend(): StorageBackend {
  const values = new Map<string, string>();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, String(value));
    },
    removeItem: key => {
      values.delete(key);
    }
  };
}
