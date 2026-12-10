export type Result<T = void> =
  | { ok: true; value?: T }
  | { ok: false; error: Error };

export type SheetLoadResult =
  | { ok: true; empty: boolean; raw: string | null; value: unknown | null; source: string }
  | { ok: false; raw: string | null; error: Error };

export interface SheetRepository {
  load(): SheetLoadResult;
  save(document: unknown): Result<void>;
  backup(raw: string): Result<void>;
}

export type RecordViewMode = 'grid' | 'list';
export type RecordViewName = 'powers' | 'spells' | 'journal';

export interface UserPreferences {
  theme: 'light' | 'dark' | null;
  recordViews: Record<RecordViewName, RecordViewMode>;
}

export interface PreferencesRepository {
  load(): Result<UserPreferences>;
  save(theme: 'light' | 'dark'): Result<void>;
  saveRecordView(name: RecordViewName, mode: RecordViewMode): Result<void>;
}
