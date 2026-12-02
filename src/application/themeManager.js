import { uid } from '../domain/character.js';
import { THEME_PRESETS, findPreset } from '../domain/themePresets.js';
import { MAX_CUSTOM_THEMES, createDefaultTheme, validateTheme } from '../domain/themeSchema.js';

function syncResult(ok, error = null) {
  if (ok) return { ok: true, error: null, warning: '' };
  const message = error?.message || 'Falha ao sincronizar com a nuvem.';
  return {
    ok: false,
    error,
    warning: `Tema aplicado localmente, mas não foi possível sincronizar com a nuvem: ${message}`
  };
}

export function createThemeManager({ storage, remoteApi = null, authorName = 'Você' } = {}) {
  let state = storage.load().value;
  let currentSheetId = 'local';
  let previewTheme = null;
  let remoteEnabled = Boolean(remoteApi);
  const listeners = new Set();
  let queue = Promise.resolve();

  function runExclusive(task) {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  }

  function allThemes() {
    return [...THEME_PRESETS, ...state.customThemes];
  }

  function findById(id) {
    return findPreset(id) || state.customThemes.find(t => t.id === id) || null;
  }

  function resolveActiveThemeId(sheetId = currentSheetId) {
    const assigned = sheetId && state.sheetThemes[sheetId];
    if (assigned && findById(assigned)) return assigned;
    if (state.defaultThemeId && findById(state.defaultThemeId)) return state.defaultThemeId;
    return THEME_PRESETS[0].id;
  }

  function getActiveTheme() {
    if (previewTheme) return previewTheme;
    return structuredClone(findById(resolveActiveThemeId()) || createDefaultTheme());
  }

  function notify(reason = 'change') {
    const active = getActiveTheme();
    for (const listener of listeners) listener(active, reason);
  }

  function persistLocal() {
    const result = storage.save(state);
    return result;
  }

  async function syncRemoteTheme(theme) {
    if (!remoteEnabled || !remoteApi) return syncResult(true);
    try {
      await remoteApi.saveTheme(theme);
      return syncResult(true);
    } catch (error) {
      console.warn('[themes] Falha ao sincronizar tema remoto.', { id: theme?.id, error });
      return syncResult(false, error);
    }
  }

  async function syncRemotePreferences() {
    if (!remoteEnabled || !remoteApi) return syncResult(true);
    try {
      await remoteApi.saveThemePreferences({
        defaultThemeId: state.defaultThemeId,
        sheetThemes: state.sheetThemes
      });
      return syncResult(true);
    } catch (error) {
      console.warn('[themes] Falha ao sincronizar preferências de tema.', error);
      return syncResult(false, error);
    }
  }

  async function syncRemoteDelete(themeId) {
    if (!remoteEnabled || !remoteApi) return syncResult(true);
    try {
      await remoteApi.deleteTheme(themeId);
      return syncResult(true);
    } catch (error) {
      console.warn('[themes] Falha ao excluir tema remoto.', { id: themeId, error });
      return syncResult(false, error);
    }
  }

  function combineSync(...results) {
    const failed = results.filter(result => result && !result.ok);
    if (!failed.length) return syncResult(true);
    const message = failed.map(result => result.error?.message || 'Falha ao sincronizar.').join(' ');
    return { ok: false, error: failed[0].error, warning: `Tema aplicado localmente, mas não foi possível sincronizar com a nuvem: ${message}` };
  }

  function commitLocal(reason) {
    const result = persistLocal();
    if (!result.ok) throw result.error || Error('Não foi possível salvar o tema localmente.');
    notify(reason);
  }

  function ensureValidReferences() {
    if (!findById(state.defaultThemeId)) state.defaultThemeId = THEME_PRESETS[0].id;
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
      remoteApi = api;
      remoteEnabled = Boolean(api);
      if (nextAuthor) authorName = nextAuthor;
    },

    async hydrateRemote() {
      if (!remoteEnabled || !remoteApi) return;
      return runExclusive(async () => {
        if (!remoteEnabled || !remoteApi) return;
        const data = await remoteApi.listThemes();
        const nextCustom = [];
        const seen = new Set();
        for (const raw of (data.themes || []).slice(0, MAX_CUSTOM_THEMES)) {
          try {
            const valid = validateTheme(raw, { strict: false });
            if (valid.origin === 'builtin') valid.origin = 'custom';
            if (!seen.has(valid.id)) { seen.add(valid.id); nextCustom.push(valid); }
          } catch { /* Skip invalid theme entry */ }
        }
        state = {
          version: 1,
          defaultThemeId: data.defaultThemeId || state.defaultThemeId || THEME_PRESETS[0].id,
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
        if (!findById(themeId)) throw Error('Tema não encontrado.');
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
          if (!findById(themeId)) throw Error('Tema não encontrado.');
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

        const candidate = validateTheme({
          ...rawTheme,
          id: isBuiltin || !rawTheme?.id ? uid('theme') : rawTheme.id,
          origin: existing?.origin === 'imported' ? 'imported' : 'custom',
          author: existing?.author || rawTheme.author || authorName,
          createdAt: existing?.createdAt || now,
          updatedAt: now
        }, { strict: true });

        if (!existing && state.customThemes.length >= MAX_CUSTOM_THEMES) {
          throw Error(`Limite de ${MAX_CUSTOM_THEMES} temas personalizados atingido.`);
        }

        if (existing) {
          state.customThemes = state.customThemes.map(t => t.id === candidate.id ? candidate : t);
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
        if (!source) throw Error('Tema de origem não encontrado.');
        const copyName = (newName || `${source.name} (cópia)`).slice(0, 80);
        const now = new Date().toISOString();
        const candidate = validateTheme({
          ...structuredClone(source),
          id: uid('theme'),
          name: copyName,
          origin: 'custom',
          author: authorName,
          createdAt: now,
          updatedAt: now
        }, { strict: true });
        if (state.customThemes.length >= MAX_CUSTOM_THEMES) {
          throw Error(`Limite de ${MAX_CUSTOM_THEMES} temas personalizados atingido.`);
        }
        state.customThemes = [...state.customThemes, candidate];
        commitLocal('save');
        return { theme: structuredClone(candidate), sync: await syncRemoteTheme(candidate) };
      });
    },

    async renameTheme(themeId, newName) {
      return runExclusive(async () => {
        const existing = state.customThemes.find(t => t.id === themeId);
        if (!existing) throw Error('Apenas temas personalizados ou importados podem ser renomeados.');
        const updated = validateTheme({
          ...existing,
          name: newName,
          updatedAt: new Date().toISOString()
        }, { strict: true });
        state.customThemes = state.customThemes.map(t => t.id === themeId ? updated : t);
        commitLocal('rename');
        return { theme: structuredClone(updated), sync: await syncRemoteTheme(updated) };
      });
    },

    async deleteTheme(themeId) {
      return runExclusive(async () => {
        if (findPreset(themeId)) throw Error('Temas padrão do sistema não podem ser excluídos.');
        const exists = state.customThemes.some(t => t.id === themeId);
        if (!exists) throw Error('Tema não encontrado.');
        state.customThemes = state.customThemes.filter(t => t.id !== themeId);
        ensureValidReferences();
        commitLocal('delete');
        const deleteSync = await syncRemoteDelete(themeId);
        const prefsSync = await syncRemotePreferences();
        return { ok: true, sync: combineSync(deleteSync, prefsSync) };
      });
    },

    async importTheme(themeObj) {
      return runExclusive(async () => {
        const valid = validateTheme({
          ...themeObj,
          id: uid('theme'),
          origin: 'imported',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }, { strict: true });
        if (state.customThemes.length >= MAX_CUSTOM_THEMES) {
          throw Error(`Limite de ${MAX_CUSTOM_THEMES} temas personalizados atingido.`);
        }
        state.customThemes = [...state.customThemes, valid];
        commitLocal('import');
        return { theme: structuredClone(valid), sync: await syncRemoteTheme(valid) };
      });
    },

    async shareTheme(theme, meta = {}) {
      if (!remoteEnabled || !remoteApi) {
        throw Error('O compartilhamento por link requer login com sua conta. Use Exportar JSON no modo local.');
      }
      const clean = validateTheme({
        ...theme,
        name: meta.name ?? theme.name,
        description: meta.description ?? theme.description
      }, { strict: true });
      return remoteApi.shareTheme({
        themeId: clean.id,
        title: clean.name,
        description: clean.description,
        theme: clean
      });
    },

    async listSharedThemes() {
      if (!remoteEnabled || !remoteApi) return [];
      return remoteApi.listSharedThemes();
    },

    async revokeShare(shareId) {
      if (!remoteEnabled || !remoteApi) throw Error('Disponível apenas com conta conectada.');
      return remoteApi.revokeSharedTheme(shareId);
    }
  };
}
