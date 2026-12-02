import { MAX_CUSTOM_THEMES, validateTheme } from '../domain/themeSchema.js';

export const THEME_STORAGE_KEY = 'cheets:themes:v1';

const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function createDefaultThemeState() {
  return {
    version: 1,
    defaultThemeId: 'preset_codex',
    sheetThemes: {},
    customThemes: []
  };
}

export function normalizeThemeState(raw) {
  if (!isObject(raw)) return createDefaultThemeState();
  const customThemes = [];
  const seenIds = new Set();
  if (Array.isArray(raw.customThemes)) {
    for (const item of raw.customThemes.slice(0, MAX_CUSTOM_THEMES)) {
      try {
        const theme = validateTheme(item, { strict: false });
        if (theme.origin === 'builtin') theme.origin = 'custom';
        if (seenIds.has(theme.id)) continue;
        seenIds.add(theme.id);
        customThemes.push(theme);
      } catch {
        // Ignore corrupted individual entries so healthy themes remain usable.
      }
    }
  }
  const sheetThemes = {};
  if (isObject(raw.sheetThemes)) {
    for (const [sheetId, themeId] of Object.entries(raw.sheetThemes)) {
      if (typeof sheetId === 'string' && typeof themeId === 'string'
        && /^[a-zA-Z0-9_-]{1,100}$/.test(sheetId) && /^[a-zA-Z0-9_-]{1,100}$/.test(themeId)) {
        sheetThemes[sheetId] = themeId;
      }
    }
  }
  const defaultThemeId = typeof raw.defaultThemeId === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(raw.defaultThemeId)
    ? raw.defaultThemeId
    : 'preset_codex';
  return { version: 1, defaultThemeId, sheetThemes, customThemes };
}

export function createThemeStorage(getBackend = () => localStorage) {
  return {
    load() {
      try {
        const raw = getBackend().getItem(THEME_STORAGE_KEY);
        if (!raw) return { ok: true, value: createDefaultThemeState() };
        return { ok: true, value: normalizeThemeState(JSON.parse(raw)) };
      } catch (error) {
        return { ok: false, error, value: createDefaultThemeState() };
      }
    },
    save(state) {
      try {
        const normalized = normalizeThemeState(state);
        getBackend().setItem(THEME_STORAGE_KEY, JSON.stringify(normalized));
        return { ok: true, value: normalized };
      } catch (error) {
        return { ok: false, error };
      }
    }
  };
}
