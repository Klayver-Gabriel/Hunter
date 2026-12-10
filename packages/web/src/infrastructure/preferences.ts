import type { RecordViewMode, RecordViewName, Result } from '@cheets/core';
import type { StorageBackend } from './sheetRepository.js';

export const PREFERENCES_KEY = 'hunterscodex:preferences:v1';
const RECORD_LISTS: readonly RecordViewName[] = ['powers', 'spells', 'journal'];
const VIEW_MODES: readonly RecordViewMode[] = ['grid', 'list'];

export interface StoredPreferences {
  theme: 'light' | 'dark' | null;
  recordViews: Record<RecordViewName, RecordViewMode>;
  navCollapsed: boolean;
}

export interface BrowserPreferences {
  load(): { ok: boolean; value: StoredPreferences; error?: Error };
  save(theme: 'light' | 'dark'): Result<void>;
  saveRecordView(name: RecordViewName, mode: RecordViewMode): Result<void>;
  saveNavigationCollapsed(collapsed: boolean): Result<void>;
}

const defaultRecordViews = (): Record<RecordViewName, RecordViewMode> => ({
  powers: 'grid',
  spells: 'grid',
  journal: 'grid'
});

export function createPreferences(getBackend: () => StorageBackend): BrowserPreferences {
  return {
    load() {
      try {
        const value = JSON.parse(getBackend().getItem(PREFERENCES_KEY) || '{}') as Partial<StoredPreferences>;
        const recordViews = Object.fromEntries(
          RECORD_LISTS.map(name => [
            name,
            VIEW_MODES.includes(value?.recordViews?.[name] as RecordViewMode)
              ? (value.recordViews![name] as RecordViewMode)
              : 'grid'
          ])
        ) as Record<RecordViewName, RecordViewMode>;
        return {
          ok: true,
          value: {
            theme: value?.theme === 'light' || value?.theme === 'dark' ? value.theme : null,
            recordViews,
            navCollapsed: value?.navCollapsed === true
          }
        };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error : new Error(String(error)),
          value: { theme: null, recordViews: defaultRecordViews(), navCollapsed: false }
        };
      }
    },
    save(theme) {
      if (theme !== 'light' && theme !== 'dark') return { ok: false, error: new Error('Tema inválido.') };
      try {
        const current = this.load().value;
        getBackend().setItem(PREFERENCES_KEY, JSON.stringify({ ...current, theme }));
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
      }
    },
    saveRecordView(name, mode) {
      if (!RECORD_LISTS.includes(name) || !VIEW_MODES.includes(mode)) {
        return { ok: false, error: new Error('Visualização de registro inválida.') };
      }
      const current = this.load();
      if (!current.ok) return { ok: false, error: current.error || new Error('Preferências indisponíveis.') };
      try {
        const recordViews = { ...current.value.recordViews, [name]: mode };
        getBackend().setItem(PREFERENCES_KEY, JSON.stringify({ ...current.value, recordViews }));
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
      }
    },
    saveNavigationCollapsed(collapsed) {
      if (typeof collapsed !== 'boolean') {
        return { ok: false, error: new Error('Preferência de navegação inválida.') };
      }
      const current = this.load();
      if (!current.ok) return { ok: false, error: current.error || new Error('Preferências indisponíveis.') };
      try {
        getBackend().setItem(PREFERENCES_KEY, JSON.stringify({ ...current.value, navCollapsed: collapsed }));
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
      }
    }
  };
}
