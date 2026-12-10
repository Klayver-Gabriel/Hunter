import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_CUSTOM_THEMES,
  sanitizeThemeForShare,
  validateTheme,
  type ThemeDefinition
} from '@cheets/core';
import { AppError } from '../../shared/domain/errors.js';
import { THEME_REPOSITORY_PORT, type ThemeRepositoryPort } from '../../shared/domain/ports.js';

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/;
const SHARE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const missingTheme = (): AppError => new AppError(404, 'not_found', 'Tema não encontrado.');

@Injectable()
export class ThemesService {
  constructor(
    @Inject(THEME_REPOSITORY_PORT) private readonly repository: ThemeRepositoryPort
  ) {}

  list(owner: string): Promise<{
    themes: ThemeDefinition[];
    defaultThemeId: string;
    sheetThemes: Record<string, string>;
  }> {
    return this.repository.list(owner);
  }

  async save(owner: string, rawTheme: unknown): Promise<ThemeDefinition> {
    let theme: ThemeDefinition;
    try {
      theme = validateTheme(rawTheme, { strict: true });
    } catch (error) {
      throw new AppError(400, 'invalid_theme', error instanceof Error ? error.message : 'Tema inválido.');
    }
    if (theme.origin === 'builtin') theme.origin = 'custom';
    const current = await this.repository.list(owner);
    const exists = current.themes.some(item => item.id === theme.id);
    if (!exists && current.themes.length >= MAX_CUSTOM_THEMES) {
      throw new AppError(400, 'theme_limit', `Limite de ${MAX_CUSTOM_THEMES} temas personalizados atingido.`);
    }
    return this.repository.save(owner, theme);
  }

  async remove(owner: string, id: string): Promise<{ ok: true }> {
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw missingTheme();
    if (!(await this.repository.remove(owner, id))) throw missingTheme();
    return { ok: true };
  }

  async savePreferences(
    owner: string,
    input: Record<string, unknown>
  ): Promise<{ defaultThemeId: string; sheetThemes: Record<string, string> }> {
    const defaultThemeId =
      typeof input?.defaultThemeId === 'string' && ID_PATTERN.test(input.defaultThemeId)
        ? input.defaultThemeId
        : null;
    if (!defaultThemeId) throw new AppError(400, 'invalid_theme_preferences', 'Tema padrão inválido.');
    const rawMap = input?.sheetThemes;
    const sheetThemes: Record<string, string> = {};
    if (rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap)) {
      for (const [sheetId, themeId] of Object.entries(rawMap)) {
        if (ID_PATTERN.test(sheetId) && typeof themeId === 'string' && ID_PATTERN.test(themeId)) {
          sheetThemes[sheetId] = themeId;
        }
      }
    }
    return this.repository.savePreferences(owner, { defaultThemeId, sheetThemes });
  }

  async share(owner: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    let clean: ThemeDefinition;
    try {
      clean = sanitizeThemeForShare(input?.theme || input, {
        name: typeof input?.title === 'string' ? input.title : typeof input?.name === 'string' ? input.name : undefined,
        description: typeof input?.description === 'string' ? input.description : undefined
      });
    } catch (error) {
      throw new AppError(400, 'invalid_theme', error instanceof Error ? error.message : 'Tema inválido.');
    }
    const shareId = randomBytes(18).toString('base64url');
    return this.repository.share(owner, {
      shareId,
      themeId: typeof input?.themeId === 'string' && ID_PATTERN.test(input.themeId) ? input.themeId : clean.id,
      title: clean.name,
      description: clean.description,
      theme: clean
    });
  }

  listShared(owner: string): Promise<Record<string, unknown>[]> {
    return this.repository.listShared(owner);
  }

  async revokeShare(owner: string, shareId: string): Promise<{ ok: true }> {
    if (typeof shareId !== 'string' || !SHARE_PATTERN.test(shareId)) throw missingTheme();
    if (!(await this.repository.revokeShare(owner, shareId))) throw missingTheme();
    return { ok: true };
  }

  async getShared(shareId: string): Promise<{
    shareId: string;
    title: string;
    description: string;
    author: string;
    createdAt: string;
    theme: ThemeDefinition;
  }> {
    if (typeof shareId !== 'string' || !SHARE_PATTERN.test(shareId)) throw missingTheme();
    const entry = await this.repository.getShared(shareId);
    if (!entry) throw missingTheme();
    try {
      const theme = validateTheme(entry.theme, { strict: false });
      return {
        shareId: entry.shareId,
        title: entry.title || theme.name,
        description: entry.description || theme.description,
        author: entry.authorName || theme.author || 'Comunidade',
        createdAt: entry.createdAt,
        theme
      };
    } catch {
      throw missingTheme();
    }
  }
}
