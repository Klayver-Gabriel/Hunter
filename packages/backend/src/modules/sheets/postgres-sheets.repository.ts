import { Inject, Injectable, Optional } from '@nestjs/common';
import type pg from 'pg';
import {
  EVENT_BUS_PORT,
  PG_POOL,
  type CreateSheetRepoInput,
  type EventBusPort,
  type SharedSheetSummaryRecord,
  type SheetRecord,
  type SheetRepositoryPort,
  type SheetSummaryRecord,
  type UpdateSheetRepoInput
} from '../../shared/domain/ports.js';

const METADATA =
  'id, title, schema_version AS "schemaVersion", revision, system_id AS "systemId", created_at AS "createdAt", updated_at AS "updatedAt"';
const FULL = `${METADATA}, document, fingerprint`;

@Injectable()
export class PostgresSheetsRepository implements SheetRepositoryPort {
  constructor(
    @Inject(PG_POOL) private readonly db: pg.Pool,
    @Optional() @Inject(EVENT_BUS_PORT) private readonly events?: EventBusPort
  ) {}

  async list(owner: string): Promise<SheetSummaryRecord[]> {
    const result = await this.db.query(
      `SELECT ${METADATA}, (COALESCE(document->'character'->'info'->>'photo','') <> '') AS "hasPortrait"
       FROM hunter_sheets WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1000`,
      [owner]
    );
    return result.rows as SheetSummaryRecord[];
  }

  async listShared(userId: string): Promise<SharedSheetSummaryRecord[]> {
    const result = await this.db.query(
      `SELECT DISTINCT ON (s.id)
         s.id, s.title, s.schema_version AS "schemaVersion", s.revision,
         s.system_id AS "systemId", s.created_at AS "createdAt", s.updated_at AS "updatedAt",
         (COALESCE(s.document->'character'->'info'->>'photo','') <> '') AS "hasPortrait",
         u.name AS "ownerName",
         sh.campaign_id AS "campaignId",
         c.title AS "campaignTitle",
         sh.permission,
         (sh.permission='edit') AS "canEdit"
       FROM hunter_sheet_shares sh
       JOIN hunter_sheets s ON s.id=sh.sheet_id AND s.deleted_at IS NULL
       JOIN hunter_users u ON u.id=s.owner_id
       JOIN hunter_campaigns c ON c.id=sh.campaign_id
       WHERE sh.target_user_id=$1
         AND (c.owner_id=$1 OR EXISTS (
           SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1
         ))
         AND (c.owner_id=s.owner_id OR EXISTS (
           SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=s.owner_id
         ))
       ORDER BY s.id, (sh.permission='edit') DESC, s.updated_at DESC`,
      [userId]
    );
    return result.rows as SharedSheetSummaryRecord[];
  }

  async get(owner: string, id: string): Promise<SheetRecord | undefined> {
    const result = await this.db.query(
      `SELECT s.id,s.title,s.schema_version AS "schemaVersion",s.revision,
        s.system_id AS "systemId",s.created_at AS "createdAt",s.updated_at AS "updatedAt",s.document,s.fingerprint,
        s.owner_id AS "ownerId",u.name AS "ownerName",
        CASE WHEN profile.id IS NULL THEN NULL ELSE jsonb_build_object('id',profile.id,'title',profile.title,
          'revision',profile.revision,'config',profile.config,'updatedAt',profile.updated_at) END AS "systemProfile",
        (s.owner_id=$1 OR EXISTS (
          SELECT 1 FROM hunter_campaign_characters cc JOIN hunter_campaigns c ON c.id=cc.campaign_id
          WHERE cc.sheet_id=s.id AND c.owner_id=$1
        ) OR EXISTS (
          SELECT 1 FROM hunter_sheet_shares sh JOIN hunter_campaigns c ON c.id=sh.campaign_id
          WHERE sh.sheet_id=s.id AND sh.target_user_id=$1 AND sh.permission='edit'
            AND (c.owner_id=$1 OR EXISTS (SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1))
            AND (c.owner_id=s.owner_id OR EXISTS (SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=s.owner_id))
        )) AS "canEdit"
        FROM hunter_sheets s JOIN hunter_users u ON u.id=s.owner_id
        LEFT JOIN hunter_systems profile ON profile.owner_id=s.owner_id AND profile.id=s.system_id AND profile.deleted_at IS NULL
        WHERE s.id=$2 AND s.deleted_at IS NULL AND (
          s.owner_id=$1
          OR EXISTS (
            SELECT 1 FROM hunter_campaign_characters cc JOIN hunter_campaigns c ON c.id=cc.campaign_id
            WHERE cc.sheet_id=s.id AND (c.owner_id=$1 OR EXISTS (
              SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1))
          )
          OR EXISTS (
            SELECT 1 FROM hunter_sheet_shares sh JOIN hunter_campaigns c ON c.id=sh.campaign_id
            WHERE sh.sheet_id=s.id AND sh.target_user_id=$1
              AND (c.owner_id=$1 OR EXISTS (SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1))
              AND (c.owner_id=s.owner_id OR EXISTS (SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=s.owner_id))
          )
        )`,
      [owner, id]
    );
    return result.rows[0] as SheetRecord | undefined;
  }

  async portrait(owner: string, id: string): Promise<string | null> {
    const row = (
      await this.db.query(
        `SELECT s.document->'character'->'info'->>'photo' AS photo FROM hunter_sheets s
         WHERE s.id=$2 AND s.deleted_at IS NULL AND (
           s.owner_id=$1
           OR EXISTS (
             SELECT 1 FROM hunter_campaign_characters cc JOIN hunter_campaigns c ON c.id=cc.campaign_id
             WHERE cc.sheet_id=s.id AND (c.owner_id=$1 OR EXISTS (
               SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1))
           )
           OR EXISTS (
             SELECT 1 FROM hunter_sheet_shares sh JOIN hunter_campaigns c ON c.id=sh.campaign_id
             WHERE sh.sheet_id=s.id AND sh.target_user_id=$1
               AND (c.owner_id=$1 OR EXISTS (SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1))
               AND (c.owner_id=s.owner_id OR EXISTS (SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=s.owner_id))
           )
         )`,
        [owner, id]
      )
    ).rows[0] as { photo?: string } | undefined;
    return row?.photo || null;
  }

  async create(owner: string, value: CreateSheetRepoInput): Promise<SheetRecord | undefined> {
    const result = await this.db.query(
      `INSERT INTO hunter_sheets (id,owner_id,title,schema_version,document,fingerprint,creation_key,creation_fingerprint,system_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (owner_id,creation_key) DO UPDATE SET creation_key=EXCLUDED.creation_key
       WHERE hunter_sheets.creation_fingerprint=EXCLUDED.creation_fingerprint AND hunter_sheets.deleted_at IS NULL RETURNING ${FULL}`,
      [
        value.id,
        owner,
        value.title,
        value.schemaVersion,
        value.document,
        value.fingerprint,
        value.key,
        value.creationFingerprint,
        value.systemId
      ]
    );
    return result.rows[0] as SheetRecord | undefined;
  }

  async update(owner: string, id: string, value: UpdateSheetRepoInput): Promise<SheetRecord | undefined> {
    const result = await this.db.query(
      `UPDATE hunter_sheets SET title=$5, schema_version=$6, document=$7, fingerprint=$8, system_id=$9,
        revision=CASE WHEN fingerprint=$8 THEN revision ELSE revision+1 END,
        updated_at=CASE WHEN fingerprint=$8 THEN updated_at ELSE now() END, last_mutation=$4, last_base_revision=$3
        WHERE id=$2 AND deleted_at IS NULL AND (
          owner_id=$1
          OR EXISTS (
            SELECT 1 FROM hunter_campaign_characters cc JOIN hunter_campaigns c ON c.id=cc.campaign_id
            WHERE cc.sheet_id=hunter_sheets.id AND c.owner_id=$1
          )
          OR EXISTS (
            SELECT 1 FROM hunter_sheet_shares sh JOIN hunter_campaigns c ON c.id=sh.campaign_id
            WHERE sh.sheet_id=hunter_sheets.id AND sh.target_user_id=$1 AND sh.permission='edit'
              AND (c.owner_id=$1 OR EXISTS (SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1))
              AND (c.owner_id=hunter_sheets.owner_id OR EXISTS (SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=hunter_sheets.owner_id))
          )
        ) AND
        ((revision=$3 AND (last_mutation IS DISTINCT FROM $4 OR fingerprint=$8)) OR
         (last_mutation=$4 AND last_base_revision=$3 AND fingerprint=$8)) RETURNING ${FULL}`,
      [
        owner,
        id,
        value.revision,
        value.mutation,
        value.title,
        value.schemaVersion,
        value.document,
        value.fingerprint,
        value.systemId
      ]
    );
    const row = result.rows[0] as { revision: number } | undefined;
    if (!row) return undefined;
    if (this.events) await this.events.publishSheet(id, row.revision).catch(() => {});
    return this.get(owner, id);
  }

  async sharedSystemExists(owner: string, sheetId: string, systemId: string): Promise<boolean> {
    const result = await this.db.query(
      `SELECT 1 FROM hunter_sheets s JOIN hunter_systems g
        ON g.owner_id=s.owner_id AND g.id=$3 AND g.deleted_at IS NULL
        WHERE s.id=$2 AND s.deleted_at IS NULL AND (
          EXISTS (
            SELECT 1 FROM hunter_campaign_characters cc JOIN hunter_campaigns c ON c.id=cc.campaign_id
            WHERE cc.sheet_id=s.id AND c.owner_id=$1
          )
          OR EXISTS (
            SELECT 1 FROM hunter_sheet_shares sh JOIN hunter_campaigns c ON c.id=sh.campaign_id
            WHERE sh.sheet_id=s.id AND sh.target_user_id=$1 AND sh.permission='edit'
              AND (c.owner_id=$1 OR EXISTS (SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1))
              AND (c.owner_id=s.owner_id OR EXISTS (SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=s.owner_id))
          )
        )`,
      [owner, sheetId, systemId]
    );
    return Boolean(result.rowCount);
  }

  async remove(owner: string, id: string, revision: number, mutation: string): Promise<boolean> {
    const result = await this.db.query(
      `UPDATE hunter_sheets SET deleted_at=COALESCE(deleted_at,now()),
        updated_at=CASE WHEN deleted_at IS NULL THEN now() ELSE updated_at END,
        revision=CASE WHEN deleted_at IS NULL THEN revision+1 ELSE revision END, last_mutation=$4, last_base_revision=$3
        WHERE owner_id=$1 AND id=$2 AND ((revision=$3 AND deleted_at IS NULL) OR
        (deleted_at IS NOT NULL AND last_mutation=$4 AND last_base_revision=$3)) RETURNING id,revision`,
      [owner, id, revision, mutation]
    );
    if (result.rowCount && this.events) {
      const row = result.rows[0] as { revision: number };
      await this.events.publishSheet(id, row.revision, 'sheet.deleted').catch(() => {});
    }
    return result.rowCount === 1;
  }
}
