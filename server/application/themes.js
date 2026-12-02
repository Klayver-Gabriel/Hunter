import { randomBytes } from 'node:crypto';
import { AppError } from '../domain/errors.js';
import { MAX_CUSTOM_THEMES, sanitizeThemeForShare, validateTheme } from '../../src/domain/themeSchema.js';

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/;
const SHARE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const newShareToken = () => randomBytes(18).toString('base64url');
const missing = () => new AppError(404, 'not_found', 'Tema não encontrado.');

export function createThemes({ repository, newToken = newShareToken }) {
  return {
    async list(owner) {
      return repository.list(owner);
    },

    async save(owner, rawTheme) {
      let theme;
      try {
        theme = validateTheme(rawTheme, { strict: true });
      } catch (error) {
        throw new AppError(400, 'invalid_theme', error.message);
      }
      if (theme.origin === 'builtin') theme.origin = 'custom';
      const current = await repository.list(owner);
      const exists = current.themes.some(item => item.id === theme.id);
      if (!exists && current.themes.length >= MAX_CUSTOM_THEMES) {
        throw new AppError(400, 'theme_limit', `Limite de ${MAX_CUSTOM_THEMES} temas personalizados atingido.`);
      }
      return repository.save(owner, theme);
    },

    async remove(owner, id) {
      if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw missing();
      if (!await repository.remove(owner, id)) throw missing();
      return { ok: true };
    },

    async savePreferences(owner, input) {
      const defaultThemeId = typeof input?.defaultThemeId === 'string' && ID_PATTERN.test(input.defaultThemeId)
        ? input.defaultThemeId
        : null;
      if (!defaultThemeId) throw new AppError(400, 'invalid_theme_preferences', 'Tema padrão inválido.');
      const rawMap = input?.sheetThemes;
      const sheetThemes = {};
      if (rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap)) {
        for (const [sheetId, themeId] of Object.entries(rawMap)) {
          if (ID_PATTERN.test(sheetId) && typeof themeId === 'string' && ID_PATTERN.test(themeId)) {
            sheetThemes[sheetId] = themeId;
          }
        }
      }
      return repository.savePreferences(owner, { defaultThemeId, sheetThemes });
    },

    async share(owner, input) {
      let clean;
      try {
        clean = sanitizeThemeForShare(input?.theme || input, {
          name: input?.title ?? input?.name,
          description: input?.description
        });
      } catch (error) {
        throw new AppError(400, 'invalid_theme', error.message);
      }
      const shareId = newToken();
      return repository.share(owner, {
        shareId,
        themeId: typeof input?.themeId === 'string' && ID_PATTERN.test(input.themeId) ? input.themeId : clean.id,
        title: clean.name,
        description: clean.description,
        theme: clean
      });
    },

    async listShared(owner) {
      return repository.listShared(owner);
    },

    async revokeShare(owner, shareId) {
      if (typeof shareId !== 'string' || !SHARE_PATTERN.test(shareId)) throw missing();
      if (!await repository.revokeShare(owner, shareId)) throw missing();
      return { ok: true };
    },

    async getShared(shareId) {
      if (typeof shareId !== 'string' || !SHARE_PATTERN.test(shareId)) throw missing();
      const entry = await repository.getShared(shareId);
      if (!entry) throw missing();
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
        throw missing();
      }
    }
  };
}
