import { Inject, Injectable } from '@nestjs/common';
import type { ThemeDefinition } from '@cheets/core';
import type pg from 'pg';
import { PG_POOL, type ThemeRepositoryPort } from '../../shared/domain/ports.js';

@Injectable()
export class PostgresThemesRepository implements ThemeRepositoryPort {
  constructor(@Inject(PG_POOL) private readonly db: pg.Pool) {}

  async list(owner: string): Promise<{
    themes: ThemeDefinition[];
    defaultThemeId: string;
    sheetThemes: Record<string, string>;
  }> {
    const { rows: themeRows } = await this.db.query(
      'SELECT theme FROM hunter_themes WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY updated_at DESC, id',
      [owner]
    );
    const prefRow = (
      await this.db.query(
        'SELECT default_theme_id AS "defaultThemeId", sheet_themes AS "sheetThemes" FROM hunter_theme_preferences WHERE owner_id=$1',
        [owner]
      )
    ).rows[0] as { defaultThemeId?: string; sheetThemes?: Record<string, string> } | undefined;

    return {
      themes: (themeRows as Array<{ theme: ThemeDefinition }>).map(r => r.theme),
      defaultThemeId: prefRow?.defaultThemeId || 'preset_codex',
      sheetThemes: prefRow?.sheetThemes || {}
    };
  }

  async save(owner: string, theme: ThemeDefinition): Promise<ThemeDefinition> {
    const { rows } = await this.db.query(
      `INSERT INTO hunter_themes (owner_id, id, title, theme) VALUES ($1, $2, $3, $4)
       ON CONFLICT (owner_id, id) DO UPDATE SET title=EXCLUDED.title, theme=EXCLUDED.theme, deleted_at=NULL, updated_at=now()
       RETURNING theme`,
      [owner, theme.id, theme.name, theme]
    );
    return (rows[0] as { theme: ThemeDefinition }).theme;
  }

  async remove(owner: string, id: string): Promise<boolean> {
    const result = await this.db.query(
      'UPDATE hunter_themes SET deleted_at=now(), updated_at=now() WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL',
      [owner, id]
    );
    return result.rowCount === 1;
  }

  async savePreferences(
    owner: string,
    { defaultThemeId, sheetThemes }: { defaultThemeId: string; sheetThemes: Record<string, string> }
  ): Promise<{ defaultThemeId: string; sheetThemes: Record<string, string> }> {
    const { rows } = await this.db.query(
      `INSERT INTO hunter_theme_preferences (owner_id, default_theme_id, sheet_themes)
       VALUES ($1, $2, $3)
       ON CONFLICT (owner_id) DO UPDATE SET default_theme_id=EXCLUDED.default_theme_id, sheet_themes=EXCLUDED.sheet_themes, updated_at=now()
       RETURNING default_theme_id AS "defaultThemeId", sheet_themes AS "sheetThemes"`,
      [owner, defaultThemeId, sheetThemes]
    );
    return rows[0] as { defaultThemeId: string; sheetThemes: Record<string, string> };
  }

  async share(
    owner: string,
    entry: {
      shareId: string;
      themeId: string;
      title: string;
      description: string;
      theme: ThemeDefinition;
    }
  ): Promise<Record<string, unknown>> {
    const { rows } = await this.db.query(
      `INSERT INTO hunter_shared_themes (share_id, owner_id, theme_id, title, description, theme)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING share_id AS "shareId", theme_id AS "themeId", title, description, created_at AS "createdAt"`,
      [entry.shareId, owner, entry.themeId, entry.title, entry.description || '', entry.theme]
    );
    return rows[0] as Record<string, unknown>;
  }

  async listShared(owner: string): Promise<Record<string, unknown>[]> {
    const { rows } = await this.db.query(
      `SELECT share_id AS "shareId", theme_id AS "themeId", title, description, created_at AS "createdAt"
       FROM hunter_shared_themes WHERE owner_id=$1 AND revoked_at IS NULL ORDER BY created_at DESC`,
      [owner]
    );
    return rows as Record<string, unknown>[];
  }

  async revokeShare(owner: string, shareId: string): Promise<boolean> {
    const result = await this.db.query(
      `UPDATE hunter_shared_themes SET revoked_at=now(), updated_at=now()
       WHERE owner_id=$1 AND share_id=$2 AND revoked_at IS NULL`,
      [owner, shareId]
    );
    return result.rowCount === 1;
  }

  async getShared(shareId: string): Promise<{
    shareId: string;
    title: string;
    description: string;
    theme: ThemeDefinition;
    createdAt: string;
    authorName?: string;
  } | null> {
    const { rows } = await this.db.query(
      `SELECT s.share_id AS "shareId", s.title, s.description, s.theme, s.created_at AS "createdAt", u.name AS "authorName"
       FROM hunter_shared_themes s JOIN hunter_users u ON u.id=s.owner_id
       WHERE s.share_id=$1 AND s.revoked_at IS NULL`,
      [shareId]
    );
    return (rows[0] as {
      shareId: string;
      title: string;
      description: string;
      theme: ThemeDefinition;
      createdAt: string;
      authorName?: string;
    }) || null;
  }
}
