import { uid } from '../domain/character.js';
import { THEME_SCHEMA_VERSION, sanitizeThemeForShare, validateTheme } from '../domain/themeSchema.js';

export const THEME_EXPORT_FORMAT = 'cheets-theme';
const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export function buildThemeExportPayload(theme, { name, description, author } = {}) {
  const clean = sanitizeThemeForShare(theme, { name, description, author });
  return {
    format: THEME_EXPORT_FORMAT,
    schemaVersion: THEME_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    theme: {
      schemaVersion: clean.schemaVersion,
      name: clean.name,
      description: clean.description,
      author: clean.author,
      baseTheme: clean.baseTheme,
      identity: clean.identity,
      components: clean.components,
      decorations: clean.decorations,
      layout: clean.layout
    }
  };
}

export function exportThemeJSON(theme, meta = {}) {
  const payload = buildThemeExportPayload(theme, meta);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const slug = payload.theme.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tema';
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `cheets-tema-${slug}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return payload;
}

export function parseImportedTheme(rawInput) {
  let data = rawInput;
  if (typeof rawInput === 'string') {
    if (rawInput.length > 600_000) throw Error('Arquivo de tema excede o limite permitido.');
    try { data = JSON.parse(rawInput); }
    catch { throw Error('Arquivo JSON de tema inválido.'); }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw Error('Estrutura de tema inválida.');
  }
  if (Object.hasOwn(data, 'format') && data.format !== THEME_EXPORT_FORMAT) {
    throw Error('Este arquivo não é um tema válido do Cheets.');
  }
  const candidate = data.theme && typeof data.theme === 'object' ? data.theme : data;
  const now = new Date().toISOString();
  return validateTheme({
    ...candidate,
    id: uid('theme'),
    origin: 'imported',
    createdAt: now,
    updatedAt: now
  }, { strict: true });
}

export async function readThemeFile(file) {
  if (!file) throw Error('Nenhum arquivo selecionado.');
  if (file.size > 600_000) throw Error('Arquivo de tema excede 600 KB.');
  const text = await file.text();
  return parseImportedTheme(text);
}

export function extractShareToken(rawInput, currentOrigin = '') {
  const value = String(rawInput ?? '').trim();
  if (!value) throw Error('Informe o link ou código de compartilhamento do tema.');
  if (SHARE_TOKEN_PATTERN.test(value)) return value;

  let parsed;
  try { parsed = new URL(value); }
  catch { throw Error('Link de tema inválido.'); }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw Error('Protocolo do link não permitido.');
  }
  if (currentOrigin && parsed.origin !== currentOrigin) {
    throw Error('O link deve pertencer a esta instância do Cheets.');
  }
  const token = parsed.searchParams.get('themeShare') || '';
  if (!SHARE_TOKEN_PATTERN.test(token)) {
    throw Error('Link sem identificador de tema válido.');
  }
  return token;
}

export function buildShareLink(token, origin = location.origin) {
  if (!SHARE_TOKEN_PATTERN.test(String(token || ''))) throw Error('Código de compartilhamento inválido.');
  const url = new URL(origin);
  url.searchParams.set('themeShare', token);
  return url.toString();
}
