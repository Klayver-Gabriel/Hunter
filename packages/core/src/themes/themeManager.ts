import { uid } from '../character/character.js';
import { THEME_PRESETS, findPreset } from './themePresets.js';
import { MAX_CUSTOM_THEMES, createDefaultTheme, validateTheme, type ThemeDefinition } from './themeSchema.js';

export interface ThemeStorageState {
  version: 1;
  defaultThemeId: string;
  sheetThemes: Record<string, string>;
  customThemes: ThemeDefinition[];
}

export interface ThemeStoragePort {
  load(): { ok: boolean; value: ThemeStorageState; error?: Error };
  save(state: ThemeStorageState): { ok: boolean; error?: Error };
}

export interface SharedThemeRecord {
  shareId: string;
  themeId: string | null;
  title: string;
  description: string;
  author: string;
  createdAt: string;
  revokedAt?: string | null;
  theme?: ThemeDefinition;
}

export interface RemoteThemeApiPort {
  listThemes(): Promise<{
    themes?: unknown[];
    defaultThemeId?: string | null;
    sheetThemes?: Record<string, string>;
  }>;
  saveTheme(theme: ThemeDefinition): Promise<unknown>;
  deleteTheme(themeId: string): Promise<unknown>;
  saveThemePreferences(prefs: { defaultThemeId: string; sheetThemes: Record<string, string> }): Promise<unknown>;
  shareTheme(input: {
    themeId: string;
    title: string;
    description: string;
    theme: ThemeDefinition;
  }): Promise<SharedThemeRecord>;
  listSharedThemes(): Promise<SharedThemeRecord[]>;
  revokeSharedTheme(shareId: string): Promise<unknown>;
}

export interface ThemeSyncResult {
  ok: boolean;
  error: unknown;
  warning: string;
}

export type ThemeListener = (active: ThemeDefinition, reason: string) => void;

export interface ThemeManager {
  subscribe(listener: ThemeListener): () => void;
  listPresets(): ThemeDefinition[];
  listCustom(): ThemeDefinition[];
  listAll(): ThemeDefinition[];
  getDefaultThemeId(): string;
  getSheetThemeId(sheetId?: string): string | null;
  getActiveThemeId(sheetId?: string): string;
  getActiveTheme(): ThemeDefinition;
  isRemoteEnabled(): boolean;
  isPreviewing(): boolean;
  setCurrentSheet(sheetId: string | null | undefined): void;
  setRemote(api: RemoteThemeApiPort | null, nextAuthor?: string): void;
  hydrateRemote(): Promise<void>;
  startPreview(theme: unknown): void;
  stopPreview(): void;
  setDefaultTheme(themeId: string): Promise<ThemeSyncResult>;
  applyToSheet(themeId: string | null, sheetId?: string): Promise<ThemeSyncResult>;
  saveTheme(
    rawTheme: Partial<ThemeDefinition>,
    options?: { applyToCurrentSheet?: boolean }
  ): Promise<{ theme: ThemeDefinition; sync: ThemeSyncResult }>;
  duplicateTheme(themeId: string, newName?: string): Promise<{ theme: ThemeDefinition; sync: ThemeSyncResult }>;
  renameTheme(themeId: string, newName: string): Promise<{ theme: ThemeDefinition; sync: ThemeSyncResult }>;
  deleteTheme(themeId: string): Promise<{ ok: true; sync: ThemeSyncResult }>;
  importTheme(themeObj: unknown): Promise<{ theme: ThemeDefinition; sync: ThemeSyncResult }>;
  shareTheme(
    theme: ThemeDefinition,
    meta?: { name?: string; description?: string }
  ): Promise<SharedThemeRecord>;
  listSharedThemes(): Promise<SharedThemeRecord[]>;
  revokeShare(shareId: string): Promise<unknown>;
}

function syncResult(ok: boolean, error: unknown = null): ThemeSyncResult {
  if (ok) return { ok: true, error: null, warning: '' };
  const message = (error as { message?: string } | null)?.message || 'Falha ao sincronizar com a nuvem.';
  return {
    ok: false,
    error,
    warning: `Tema aplicado localmente, mas não foi possível sincronizar com a nuvem: ${message}`
  };
}

export function createThemeManager({
  storage,
  remoteApi = null,
  authorName = 'Você'
}: {
  storage: ThemeStoragePort;
  remoteApi?: RemoteThemeApiPort | null;
  authorName?: string;
}): ThemeManager {
  let state: ThemeStorageState = storage.load().value;
  let currentSheetId = 'local';
  let previewTheme: ThemeDefinition | null = null;
  let currentRemoteApi: RemoteThemeApiPort | null = remoteApi;
  let remoteEnabled = Boolean(remoteApi);
  let currentAuthor = authorName;
  const listeners = new Set<ThemeListener>();
  let queue: Promise<unknown> = Promise.resolve();

  function runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  }

  function allThemes(): ThemeDefinition[] {
    return [...THEME_PRESETS, ...state.customThemes];
  }

  function findById(id: string | null | undefined): ThemeDefinition | null {
    if (!id) return null;
    return findPreset(id) || state.customThemes.find(t => t.id === id) || null;
  }

  function resolveActiveThemeId(sheetId = currentSheetId): string {
    const assigned = sheetId ? state.sheetThemes[sheetId] : undefined;
    if (assigned && findById(assigned)) return assigned;
    if (state.defaultThemeId && findById(state.defaultThemeId)) return state.defaultThemeId;
    return THEME_PRESETS[0]!.id;
  }

  function getActiveTheme(): ThemeDefinition {
    if (previewTheme) return previewTheme;
    return structuredClone(findById(resolveActiveThemeId()) || createDefaultTheme());
  }

  function notify(reason = 'change'): void {
    const active = getActiveTheme();
    for (const listener of listeners) listener(active, reason);
  }

  function persistLocal(): { ok: boolean; error?: Error } {
    return storage.save(state);
  }

  async function syncRemoteTheme(theme: ThemeDefinition): Promise<ThemeSyncResult> {
    if (!remoteEnabled || !currentRemoteApi) return syncResult(true);
    try {
      await currentRemoteApi.saveTheme(theme);
      return syncResult(true);
    } catch (error) {
      return syncResult(false, error);
    }
  }

  async function syncRemotePreferences(): Promise<ThemeSyncResult> {
    if (!remoteEnabled || !currentRemoteApi) return syncResult(true);
    try {
      await currentRemoteApi.saveThemePreferences({
        defaultThemeId: state.defaultThemeId,
        sheetThemes: state.sheetThemes
      });
      return syncResult(true);
    } catch (error) {
      return syncResult(false, error);
    }
  }

  async function syncRemoteDelete(themeId: string): Promise<ThemeSyncResult> {
    if (!remoteEnabled || !currentRemoteApi) return syncResult(true);
    try {
      await currentRemoteApi.deleteTheme(themeId);
      return syncResult(true);
    } catch (error) {
      return syncResult(false, error);
    }
  }

  function combineSync(...results: ThemeSyncResult[]): ThemeSyncResult {
    const failed = results.filter(result => result && !result.ok);
    if (!failed.length) return syncResult(true);
    const message = failed
      .map(result => (result.error as { message?: string } | null)?.message || 'Falha ao sincronizar.')
      .join(' ');
    return {
      ok: false,
      error: failed[0]!.error,
      warning: `Tema aplicado localmente, mas não foi possível sincronizar com a nuvem: ${message}`
    };
  }

  function commitLocal(reason: string): void {
    const result = persistLocal();
    if (!result.ok) throw result.error || new Error('Não foi possível salvar o tema localmente.');
    notify(reason);
  }

  function ensureValidReferences(): void {
    if (!findById(state.defaultThemeId)) state.defaultThemeId = THEME_PRESETS[0]!.id;
    for (const [sheetId, themeId] of Object.entries(state.sheetThemes)) {
      if (!findById(themeId)) delete state.sheetThemes[sheetId];
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    listPresets: () => THEME_PRESETS.map(item => structuredClone(item)),
    listCustom: () => state.customThemes.map(item => structuredClone(item)),
    listAll: () => allThemes().map(item => structuredClone(item)),
    getDefaultThemeId: () => state.defaultThemeId,
    getSheetThemeId: (sheetId = currentSheetId) => state.sheetThemes[sheetId] || null,
    getActiveThemeId: (sheetId = currentSheetId) => resolveActiveThemeId(sheetId),
    getActiveTheme,
    isRemoteEnabled: () => remoteEnabled,
    isPreviewing: () => Boolean(previewTheme),

    setCurrentSheet(sheetId) {
      currentSheetId = sheetId || 'local';
      if (!previewTheme) notify('sheet');
    },

    setRemote(api, nextAuthor) {
      currentRemoteApi = api;
      remoteEnabled = Boolean(api);
      if (nextAuthor) currentAuthor = nextAuthor;
    },

    async hydrateRemote() {
      if (!remoteEnabled || !currentRemoteApi) return;
      await runExclusive(async () => {
        if (!remoteEnabled || !currentRemoteApi) return;
        const data = await currentRemoteApi.listThemes();
        const nextCustom: ThemeDefinition[] = [];
        const seen = new Set<string>();
        for (const raw of (data.themes || []).slice(0, MAX_CUSTOM_THEMES)) {
          try {
            const valid = validateTheme(raw, { strict: false });
            if (valid.origin === 'builtin') valid.origin = 'custom';
            if (!seen.has(valid.id)) {
              seen.add(valid.id);
              nextCustom.push(valid);
            }
          } catch {
            /* Skip invalid theme entry */
          }
        }
        state = {
          version: 1,
          defaultThemeId: data.defaultThemeId || state.defaultThemeId || THEME_PRESETS[0]!.id,
          sheetThemes: { ...state.sheetThemes, ...(data.sheetThemes || {}) },
          customThemes: nextCustom
        };
        ensureValidReferences();
        commitLocal('hydrate');
      });
    },

    startPreview(theme) {
      previewTheme = validateTheme(theme, { strict: false });
      notify('preview');
    },

    stopPreview() {
      if (!previewTheme) return;
      previewTheme = null;
      notify('preview-end');
    },

    async setDefaultTheme(themeId) {
      return runExclusive(async () => {
        if (!findById(themeId)) throw new Error('Tema não encontrado.');
        state.defaultThemeId = themeId;
        commitLocal('default');
        return syncRemotePreferences();
      });
    },

    async applyToSheet(themeId, sheetId = currentSheetId) {
      return runExclusive(async () => {
        if (themeId === null) {
          delete state.sheetThemes[sheetId];
        } else {
          if (!findById(themeId)) throw new Error('Tema não encontrado.');
          state.sheetThemes[sheetId] = themeId;
        }
        commitLocal('apply');
        return syncRemotePreferences();
      });
    },

    async saveTheme(rawTheme, { applyToCurrentSheet = true } = {}) {
      return runExclusive(async () => {
        const now = new Date().toISOString();
        const existing = rawTheme?.id ? state.customThemes.find(t => t.id === rawTheme.id) : null;
        const isBuiltin = Boolean(rawTheme?.id && findPreset(rawTheme.id));

        const candidate = validateTheme(
          {
            ...rawTheme,
            id: isBuiltin || !rawTheme?.id ? uid('theme') : rawTheme.id,
            origin: existing?.origin === 'imported' ? 'imported' : 'custom',
            author: existing?.author || rawTheme.author || currentAuthor,
            createdAt: existing?.createdAt || now,
            updatedAt: now
          },
          { strict: true }
        );

        if (!existing && state.customThemes.length >= MAX_CUSTOM_THEMES) {
          throw new Error(`Limite de ${MAX_CUSTOM_THEMES} temas personalizados atingido.`);
        }

        if (existing) {
          state.customThemes = state.customThemes.map(t => (t.id === candidate.id ? candidate : t));
        } else {
          state.customThemes = [...state.customThemes, candidate];
        }

        if (applyToCurrentSheet && currentSheetId) {
          state.sheetThemes[currentSheetId] = candidate.id;
        }
        previewTheme = null;
        commitLocal('save');

        const themeSync = await syncRemoteTheme(candidate);
        const prefsSync = applyToCurrentSheet ? await syncRemotePreferences() : syncResult(true);
        return { theme: structuredClone(candidate), sync: combineSync(themeSync, prefsSync) };
      });
    },

    async duplicateTheme(themeId, newName) {
      return runExclusive(async () => {
        const source = findById(themeId);
        if (!source) throw new Error('Tema de origem não encontrado.');
        const copyName = (newName || `${source.name} (cópia)`).slice(0, 80);
        const now = new Date().toISOString();
        const candidate = validateTheme(
          {
            ...structuredClone(source),
            id: uid('theme'),
            name: copyName,
            origin: 'custom',
            author: currentAuthor,
            createdAt: now,
            updatedAt: now
          },
          { strict: true }
        );
        if (state.customThemes.length >= MAX_CUSTOM_THEMES) {
          throw new Error(`Limite de ${MAX_CUSTOM_THEMES} temas personalizados atingido.`);
        }
        state.customThemes = [...state.customThemes, candidate];
        commitLocal('save');
        return { theme: structuredClone(candidate), sync: await syncRemoteTheme(candidate) };
      });
    },

    async renameTheme(themeId, newName) {
      return runExclusive(async () => {
        const existing = state.customThemes.find(t => t.id === themeId);
        if (!existing) throw new Error('Apenas temas personalizados ou importados podem ser renomeados.');
        const updated = validateTheme(
          {
            ...existing,
            name: newName,
            updatedAt: new Date().toISOString()
          },
          { strict: true }
        );
        state.customThemes = state.customThemes.map(t => (t.id === themeId ? updated : t));
        commitLocal('rename');
        return { theme: structuredClone(updated), sync: await syncRemoteTheme(updated) };
      });
    },

    async deleteTheme(themeId) {
      return runExclusive(async () => {
        if (findPreset(themeId)) throw new Error('Temas padrão do sistema não podem ser excluídos.');
        const exists = state.customThemes.some(t => t.id === themeId);
        if (!exists) throw new Error('Tema não encontrado.');
        state.customThemes = state.customThemes.filter(t => t.id !== themeId);
        ensureValidReferences();
        commitLocal('delete');
        const deleteSync = await syncRemoteDelete(themeId);
        const prefsSync = await syncRemotePreferences();
        return { ok: true as const, sync: combineSync(deleteSync, prefsSync) };
      });
    },

    async importTheme(themeObj) {
      return runExclusive(async () => {
        const valid = validateTheme(
          {
            ...(themeObj as Record<string, unknown>),
            id: uid('theme'),
            origin: 'imported',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          },
          { strict: true }
        );
        if (state.customThemes.length >= MAX_CUSTOM_THEMES) {
          throw new Error(`Limite de ${MAX_CUSTOM_THEMES} temas personalizados atingido.`);
        }
        state.customThemes = [...state.customThemes, valid];
        commitLocal('import');
        return { theme: structuredClone(valid), sync: await syncRemoteTheme(valid) };
      });
    },

    async shareTheme(theme, meta = {}) {
      if (!remoteEnabled || !currentRemoteApi) {
        throw new Error('O compartilhamento por link requer login com sua conta. Use Exportar JSON no modo local.');
      }
      const clean = validateTheme(
        {
          ...theme,
          name: meta.name ?? theme.name,
          description: meta.description ?? theme.description
        },
        { strict: true }
      );
      return currentRemoteApi.shareTheme({
        themeId: clean.id,
        title: clean.name,
        description: clean.description,
        theme: clean
      });
    },

    async listSharedThemes() {
      if (!remoteEnabled || !currentRemoteApi) return [];
      return currentRemoteApi.listSharedThemes();
    },

    async revokeShare(shareId) {
      if (!remoteEnabled || !currentRemoteApi) throw new Error('Disponível apenas com conta conectada.');
      return currentRemoteApi.revokeSharedTheme(shareId);
    }
  };
}
