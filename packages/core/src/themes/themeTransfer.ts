import { uid } from '../character/character.js';
import {
  THEME_SCHEMA_VERSION,
  sanitizeThemeForShare,
  validateTheme,
  type ThemeDefinition
} from './themeSchema.js';

export const THEME_EXPORT_FORMAT = 'cheets-theme';
const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export interface ThemeExportPayload {
  format: typeof THEME_EXPORT_FORMAT;
  schemaVersion: typeof THEME_SCHEMA_VERSION;
  exportedAt: string;
  theme: Pick<
    ThemeDefinition,
    | 'schemaVersion'
    | 'name'
    | 'description'
    | 'author'
    | 'baseTheme'
    | 'identity'
    | 'components'
    | 'decorations'
    | 'layout'
  >;
}

export function buildThemeExportPayload(
  theme: unknown,
  { name, description, author }: { name?: string; description?: string; author?: string } = {}
): ThemeExportPayload {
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

export function parseImportedTheme(rawInput: unknown): ThemeDefinition {
  let data: unknown = rawInput;
  if (typeof rawInput === 'string') {
    if (rawInput.length > 600_000) throw new Error('Arquivo de tema excede o limite permitido.');
    try {
      data = JSON.parse(rawInput);
    } catch {
      throw new Error('Arquivo JSON de tema inválido.');
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Estrutura de tema inválida.');
  }
  const obj = data as Record<string, unknown>;
  if (Object.hasOwn(obj, 'format') && obj.format !== THEME_EXPORT_FORMAT) {
    throw new Error('Este arquivo não é um tema válido do Cheets.');
  }
  const candidate = obj.theme && typeof obj.theme === 'object' ? (obj.theme as Record<string, unknown>) : obj;
  const now = new Date().toISOString();
  return validateTheme(
    {
      ...candidate,
      id: uid('theme'),
      origin: 'imported',
      createdAt: now,
      updatedAt: now
    },
    { strict: true }
  );
}

export function extractShareToken(rawInput: unknown, currentOrigin = ''): string {
  const value = String(rawInput ?? '').trim();
  if (!value) throw new Error('Informe o link ou código de compartilhamento do tema.');
  if (SHARE_TOKEN_PATTERN.test(value)) return value;

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('Link de tema inválido.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Protocolo do link não permitido.');
  }
  if (currentOrigin && parsed.origin !== currentOrigin) {
    throw new Error('O link deve pertencer a esta instância do Cheets.');
  }
  const token = parsed.searchParams.get('themeShare') || '';
  if (!SHARE_TOKEN_PATTERN.test(token)) {
    throw new Error('Link sem identificador de tema válido.');
  }
  return token;
}

export function buildShareLink(token: string, origin: string): string {
  if (!SHARE_TOKEN_PATTERN.test(String(token || ''))) {
    throw new Error('Código de compartilhamento inválido.');
  }
  const url = new URL(origin);
  url.searchParams.set('themeShare', token);
  return url.toString();
}
