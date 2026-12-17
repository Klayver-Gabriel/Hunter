import { Inject, Injectable, Optional } from '@nestjs/common';
import type pg from 'pg';
import {
  EVENT_BUS_PORT,
  PG_POOL,
  type EventBusPort,
  type ShareableCampaignOption,
  type SharedSheetLinkLookupResult,
  type SheetCampaignShareRecord,
  type SheetShareLinkRecord,
  type SheetSharePermission,
  type SheetShareRepositoryPort,
  type SheetSharesOverview,
  type UpdateSheetRepoInput
} from '../../shared/domain/ports.js';

const MAX_ACTIVE_LINKS_PER_SHEET = 20;

@Injectable()
export class PostgresSheetSharesRepository implements SheetShareRepositoryPort {
  constructor(
    @Inject(PG_POOL) private readonly db: pg.Pool,
    @Optional() @Inject(EVENT_BUS_PORT) private readonly events?: EventBusPort
  ) {}

  async getOverview(ownerId: string, sheetId: string): Promise<SheetSharesOverview | null> {
    const owned = await this.db.query(
      'SELECT id FROM hunter_sheets WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL',
      [sheetId, ownerId]
    );
    if (!owned.rowCount) return null;

    const sharesResult = await this.db.query(
      `SELECT sh.id, sh.sheet_id AS "sheetId", sh.campaign_id AS "campaignId",
         c.title AS "campaignTitle", sh.target_user_id AS "targetUserId",
         u.name AS "targetUserName", sh.permission,
         sh.created_at AS "createdAt", sh.updated_at AS "updatedAt"
       FROM hunter_sheet_shares sh
       JOIN hunter_campaigns c ON c.id=sh.campaign_id
       JOIN hunter_users u ON u.id=sh.target_user_id
       WHERE sh.sheet_id=$1
         AND (c.owner_id=sh.target_user_id OR EXISTS (
           SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=sh.target_user_id
         ))
         AND (c.owner_id=$2 OR EXISTS (
           SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$2
         ))
       ORDER BY c.title ASC, u.name ASC`,
      [sheetId, ownerId]
    );

    const linksResult = await this.db.query(
      `SELECT id, sheet_id AS "sheetId", permission, label,
         expires_at AS "expiresAt", revoked_at AS "revokedAt",
         created_at AS "createdAt", updated_at AS "updatedAt"
       FROM hunter_sheet_share_links
       WHERE sheet_id=$1 AND revoked_at IS NULL
       ORDER BY created_at DESC`,
      [sheetId]
    );

    const campaignsResult = await this.db.query(
      `SELECT c.id, c.title
       FROM hunter_campaigns c
       WHERE c.owner_id=$1 OR EXISTS (
         SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1
       )
       ORDER BY c.updated_at DESC`,
      [ownerId]
    );

    const campaignRows = campaignsResult.rows as Array<{ id: string; title: string }>;
    const campaigns: ShareableCampaignOption[] = [];
    for (const campaign of campaignRows) {
      const membersResult = await this.db.query(
        `SELECT u.id, u.name, 'master' AS role
         FROM hunter_campaigns c JOIN hunter_users u ON u.id=c.owner_id
         WHERE c.id=$1 AND u.id <> $2
         UNION ALL
         SELECT u.id, u.name, 'member' AS role
         FROM hunter_campaign_members m JOIN hunter_users u ON u.id=m.user_id
         WHERE m.campaign_id=$1 AND u.id <> $2
         ORDER BY role ASC, name ASC`,
        [campaign.id, ownerId]
      );
      campaigns.push({
        id: campaign.id,
        title: campaign.title,
        members: membersResult.rows as Array<{ id: string; name: string; role: 'master' | 'member' }>
      });
    }

    return {
      sheetId,
      campaignShares: sharesResult.rows as SheetCampaignShareRecord[],
      links: linksResult.rows as SheetShareLinkRecord[],
      campaigns
    };
  }

  async upsertCampaignShare(
    ownerId: string,
    input: {
      id: string;
      sheetId: string;
      campaignId: string;
      targetUserId: string;
      permission: SheetSharePermission;
    }
  ): Promise<SheetCampaignShareRecord | null> {
    if (input.targetUserId === ownerId) return null;
    const result = await this.db.query(
      `INSERT INTO hunter_sheet_shares (id, sheet_id, campaign_id, target_user_id, granted_by, permission)
       SELECT $1, s.id, c.id, $4, $2, $5
       FROM hunter_sheets s
       JOIN hunter_campaigns c ON c.id=$3
       WHERE s.id=$6 AND s.owner_id=$2 AND s.deleted_at IS NULL
         AND (c.owner_id=$2 OR EXISTS (
           SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$2
         ))
         AND (c.owner_id=$4 OR EXISTS (
           SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$4
         ))
       ON CONFLICT (sheet_id, campaign_id, target_user_id)
       DO UPDATE SET permission=EXCLUDED.permission, granted_by=EXCLUDED.granted_by, updated_at=now()
       RETURNING id, sheet_id AS "sheetId", campaign_id AS "campaignId", target_user_id AS "targetUserId",
         permission, created_at AS "createdAt", updated_at AS "updatedAt"`,
      [input.id, ownerId, input.campaignId, input.targetUserId, input.permission, input.sheetId]
    );
    const row = result.rows[0] as Omit<SheetCampaignShareRecord, 'campaignTitle' | 'targetUserName'> | undefined;
    if (!row) return null;

    const meta = (
      await this.db.query(
        `SELECT c.title AS "campaignTitle", u.name AS "targetUserName"
         FROM hunter_campaigns c, hunter_users u
         WHERE c.id=$1 AND u.id=$2`,
        [row.campaignId, row.targetUserId]
      )
    ).rows[0] as { campaignTitle: string; targetUserName: string } | undefined;

    if (this.events?.publishUser) {
      await this.events.publishUser(row.targetUserId, 'sheet.updated', row.sheetId).catch(() => {});
    }

    return {
      ...row,
      campaignTitle: meta?.campaignTitle || '',
      targetUserName: meta?.targetUserName || ''
    };
  }

  async revokeCampaignShare(
    ownerId: string,
    sheetId: string,
    shareId: string
  ): Promise<{ targetUserId: string } | null> {
    const result = await this.db.query(
      `DELETE FROM hunter_sheet_shares sh
       USING hunter_sheets s
       WHERE sh.id=$1 AND sh.sheet_id=$2 AND s.id=sh.sheet_id AND s.owner_id=$3 AND s.deleted_at IS NULL
       RETURNING sh.target_user_id AS "targetUserId"`,
      [shareId, sheetId, ownerId]
    );
    const row = result.rows[0] as { targetUserId: string } | undefined;
    if (!row) return null;
    if (this.events?.publishUser) {
      await this.events.publishUser(row.targetUserId, 'sheet.updated', sheetId).catch(() => {});
    }
    return row;
  }

  async createLink(
    ownerId: string,
    input: {
      id: string;
      sheetId: string;
      tokenHash: string;
      permission: SheetSharePermission;
      label: string;
      expiresAt: string | null;
    }
  ): Promise<SheetShareLinkRecord | 'limit' | null> {
    const owned = await this.db.query(
      'SELECT id FROM hunter_sheets WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL',
      [input.sheetId, ownerId]
    );
    if (!owned.rowCount) return null;

    const countResult = await this.db.query(
      'SELECT COUNT(*)::int AS total FROM hunter_sheet_share_links WHERE sheet_id=$1 AND revoked_at IS NULL',
      [input.sheetId]
    );
    const total = (countResult.rows[0] as { total: number } | undefined)?.total ?? 0;
    if (total >= MAX_ACTIVE_LINKS_PER_SHEET) return 'limit';

    const result = await this.db.query(
      `INSERT INTO hunter_sheet_share_links (id, sheet_id, created_by, token_hash, permission, label, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, sheet_id AS "sheetId", permission, label,
         expires_at AS "expiresAt", revoked_at AS "revokedAt",
         created_at AS "createdAt", updated_at AS "updatedAt"`,
      [input.id, input.sheetId, ownerId, input.tokenHash, input.permission, input.label, input.expiresAt]
    );
    return (result.rows[0] as SheetShareLinkRecord | undefined) || null;
  }

  async updateLink(
    ownerId: string,
    sheetId: string,
    linkId: string,
    patch: { permission?: SheetSharePermission; label?: string }
  ): Promise<SheetShareLinkRecord | null> {
    const result = await this.db.query(
      `UPDATE hunter_sheet_share_links l
       SET permission=COALESCE($4, l.permission),
           label=COALESCE($5, l.label),
           updated_at=now()
       FROM hunter_sheets s
       WHERE l.id=$1 AND l.sheet_id=$2 AND l.revoked_at IS NULL
         AND s.id=l.sheet_id AND s.owner_id=$3 AND s.deleted_at IS NULL
       RETURNING l.id, l.sheet_id AS "sheetId", l.permission, l.label,
         l.expires_at AS "expiresAt", l.revoked_at AS "revokedAt",
         l.created_at AS "createdAt", l.updated_at AS "updatedAt"`,
      [linkId, sheetId, ownerId, patch.permission ?? null, patch.label ?? null]
    );
    return (result.rows[0] as SheetShareLinkRecord | undefined) || null;
  }

  async revokeLink(ownerId: string, sheetId: string, linkId: string): Promise<boolean> {
    const result = await this.db.query(
      `UPDATE hunter_sheet_share_links l
       SET revoked_at=now(), updated_at=now()
       FROM hunter_sheets s
       WHERE l.id=$1 AND l.sheet_id=$2 AND l.revoked_at IS NULL
         AND s.id=l.sheet_id AND s.owner_id=$3 AND s.deleted_at IS NULL
       RETURNING l.id`,
      [linkId, sheetId, ownerId]
    );
    return Boolean(result.rowCount);
  }

  async resolveLink(tokenHash: string): Promise<SharedSheetLinkLookupResult> {
    const result = await this.db.query(
      `SELECT l.permission, l.label, l.expires_at AS "expiresAt", l.revoked_at AS "revokedAt",
         s.id, s.title, s.schema_version AS "schemaVersion", s.revision,
         s.system_id AS "systemId", s.created_at AS "createdAt", s.updated_at AS "updatedAt",
         s.document, s.fingerprint, s.deleted_at AS "sheetDeletedAt",
         CASE WHEN profile.id IS NULL THEN NULL ELSE jsonb_build_object(
           'id', profile.id, 'title', profile.title, 'revision', profile.revision,
           'config', profile.config, 'updatedAt', profile.updated_at
         ) END AS "systemProfile"
       FROM hunter_sheet_share_links l
       JOIN hunter_sheets s ON s.id=l.sheet_id
       LEFT JOIN hunter_systems profile
         ON profile.owner_id=s.owner_id AND profile.id=s.system_id AND profile.deleted_at IS NULL
       WHERE l.token_hash=$1`,
      [tokenHash]
    );
    const row = result.rows[0] as
      | {
          permission: SheetSharePermission;
          label: string;
          expiresAt: string | null;
          revokedAt: string | null;
          sheetDeletedAt: string | null;
          id: string;
          title: string;
          schemaVersion: number;
          revision: number;
          systemId: string;
          createdAt: string;
          updatedAt: string;
          document: unknown;
          fingerprint: string;
          systemProfile: unknown;
        }
      | undefined;

    if (!row) return { status: 'not_found' };
    if (row.revokedAt || row.sheetDeletedAt) return { status: 'revoked' };
    if (row.expiresAt && new Date(row.expiresAt).getTime() <= Date.now()) {
      return { status: 'expired' };
    }

    return {
      status: 'active',
      permission: row.permission,
      label: row.label,
      expiresAt: row.expiresAt,
      sheet: {
        id: row.id,
        title: row.title,
        schemaVersion: row.schemaVersion,
        revision: row.revision,
        systemId: row.systemId,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        document: row.document as Extract<SharedSheetLinkLookupResult, { status: 'active' }>['sheet']['document'],
        fingerprint: row.fingerprint,
        systemProfile: (row.systemProfile || null) as Extract<
          SharedSheetLinkLookupResult,
          { status: 'active' }
        >['sheet']['systemProfile'],
        canEdit: row.permission === 'edit',
        accessMode: 'link'
      }
    };
  }

  async resolveLinkPortrait(
    tokenHash: string
  ): Promise<
    | { status: 'active'; permission: SheetSharePermission; photo: string | null }
    | { status: 'not_found' | 'revoked' | 'expired' }
  > {
    const result = await this.db.query(
      `SELECT l.permission, l.expires_at AS "expiresAt", l.revoked_at AS "revokedAt",
         s.deleted_at AS "sheetDeletedAt", s.document->'character'->'info'->>'photo' AS photo
       FROM hunter_sheet_share_links l
       JOIN hunter_sheets s ON s.id=l.sheet_id
       WHERE l.token_hash=$1`,
      [tokenHash]
    );
    const row = result.rows[0] as
      | {
          permission: SheetSharePermission;
          expiresAt: string | null;
          revokedAt: string | null;
          sheetDeletedAt: string | null;
          photo?: string | null;
        }
      | undefined;
    if (!row) return { status: 'not_found' };
    if (row.revokedAt || row.sheetDeletedAt) return { status: 'revoked' };
    if (row.expiresAt && new Date(row.expiresAt).getTime() <= Date.now()) {
      return { status: 'expired' };
    }
    return { status: 'active', permission: row.permission, photo: row.photo || null };
  }

  async updateByLink(
    tokenHash: string,
    input: UpdateSheetRepoInput
  ): Promise<
    | { status: 'updated'; sheet: Extract<SharedSheetLinkLookupResult, { status: 'active' }>['sheet'] }
    | { status: 'conflict' | 'forbidden' | 'not_found' | 'revoked' | 'expired' | 'invalid_system' }
  > {
    const lookup = await this.resolveLink(tokenHash);
    if (lookup.status !== 'active') return { status: lookup.status };
    if (lookup.permission !== 'edit') return { status: 'forbidden' };

    const validSystem = await this.db.query(
      `SELECT 1 FROM hunter_sheets s
       JOIN hunter_systems g ON g.owner_id=s.owner_id AND g.id=$2 AND g.deleted_at IS NULL
       WHERE s.id=$1 AND s.deleted_at IS NULL`,
      [lookup.sheet.id, input.systemId]
    );
    if (!validSystem.rowCount) return { status: 'invalid_system' };

    const updated = await this.db.query(
      `UPDATE hunter_sheets s
       SET title=$4, schema_version=$5, document=$6, fingerprint=$7, system_id=$8,
         revision=CASE WHEN fingerprint=$7 THEN revision ELSE revision+1 END,
         updated_at=CASE WHEN fingerprint=$7 THEN updated_at ELSE now() END,
         last_mutation=$3, last_base_revision=$2
       FROM hunter_sheet_share_links l
       WHERE l.token_hash=$1
         AND l.sheet_id=s.id
         AND l.permission='edit'
         AND l.revoked_at IS NULL
         AND (l.expires_at IS NULL OR l.expires_at > now())
         AND s.deleted_at IS NULL
         AND ((s.revision=$2 AND (s.last_mutation IS DISTINCT FROM $3 OR s.fingerprint=$7)) OR
              (s.last_mutation=$3 AND s.last_base_revision=$2 AND s.fingerprint=$7))
       RETURNING s.id, s.revision`,
      [
        tokenHash,
        input.revision,
        input.mutation,
        input.title,
        input.schemaVersion,
        input.document,
        input.fingerprint,
        input.systemId
      ]
    );
    const row = updated.rows[0] as { id: string; revision: number } | undefined;
    if (!row) {
      const recheck = await this.resolveLink(tokenHash);
      if (recheck.status !== 'active') return { status: recheck.status };
      if (recheck.permission !== 'edit') return { status: 'forbidden' };
      return { status: 'conflict' };
    }
    if (this.events) {
      await this.events.publishSheet(row.id, row.revision).catch(() => {});
    }
    const refreshed = await this.resolveLink(tokenHash);
    if (refreshed.status !== 'active') return { status: refreshed.status };
    return { status: 'updated', sheet: refreshed.sheet };
  }
}
