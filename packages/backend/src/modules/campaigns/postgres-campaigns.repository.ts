import { Inject, Injectable } from '@nestjs/common';
import type pg from 'pg';
import { PG_POOL, type CampaignRepositoryPort } from '../../shared/domain/ports.js';

@Injectable()
export class PostgresCampaignsRepository implements CampaignRepositoryPort {
  constructor(@Inject(PG_POOL) private readonly db: pg.Pool) {}

  private async transaction<T>(run: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const result = await run(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  private async notifyUser(client: pg.PoolClient, userId: string, type: string, id: string): Promise<void> {
    await client.query('SELECT pg_notify($1, $2)', ['hunter_events', JSON.stringify({ userId, type, id })]);
  }

  private async campaignAudience(client: pg.PoolClient, campaignId: string): Promise<string[]> {
    const { rows } = await client.query(
      `SELECT owner_id AS id FROM hunter_campaigns WHERE id=$1
       UNION SELECT user_id AS id FROM hunter_campaign_members WHERE campaign_id=$1`,
      [campaignId]
    );
    return (rows as Array<{ id: string }>).map(row => row.id);
  }

  private async notifyCampaign(
    client: pg.PoolClient,
    campaignId: string,
    type: string,
    id = campaignId,
    audience?: string[]
  ): Promise<void> {
    const users = audience || (await this.campaignAudience(client, campaignId));
    for (const userId of users) await this.notifyUser(client, userId, type, id);
  }

  async list(userId: string): Promise<{ campaigns: unknown[]; links: unknown[]; requests: unknown[] }> {
    const { rows: campaigns } = await this.db.query(
      `SELECT c.id,c.title,c.owner_id AS "ownerId",
          CASE WHEN c.owner_id=$1 THEN 'master' ELSE 'member' END AS role,
          1+(SELECT count(*) FROM hunter_campaign_members m WHERE m.campaign_id=c.id) AS "memberCount"
        FROM hunter_campaigns c WHERE c.owner_id=$1 OR EXISTS (
          SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1
        ) ORDER BY c.updated_at DESC,c.id`,
      [userId]
    );
    const { rows: links } = await this.db.query(
      `SELECT cc.campaign_id AS "campaignId",cc.sheet_id AS "sheetId"
        FROM hunter_campaign_characters cc JOIN hunter_sheets s ON s.id=cc.sheet_id AND s.deleted_at IS NULL
        WHERE s.owner_id=$1 AND (EXISTS (SELECT 1 FROM hunter_campaigns c WHERE c.id=cc.campaign_id AND c.owner_id=$1)
          OR EXISTS (SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=cc.campaign_id AND m.user_id=$1))`,
      [userId]
    );
    const { rows: requests } = await this.db.query(
      `SELECT r.id,r.campaign_id AS "campaignId",c.title,r.status
        FROM hunter_campaign_join_requests r JOIN hunter_campaigns c ON c.id=r.campaign_id
        WHERE r.user_id=$1 AND r.status='pending' ORDER BY r.updated_at DESC`,
      [userId]
    );
    return { campaigns, links, requests };
  }

  async get(userId: string, campaignId: string): Promise<Record<string, unknown> | null> {
    const campaign = (
      await this.db.query(
        `SELECT c.id,c.title,c.owner_id AS "ownerId",
          CASE WHEN c.owner_id=$1 THEN 'master' ELSE 'member' END AS role,
          1+(SELECT count(*) FROM hunter_campaign_members m WHERE m.campaign_id=c.id) AS "memberCount"
        FROM hunter_campaigns c WHERE c.id=$2 AND (c.owner_id=$1 OR EXISTS (
          SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1))`,
        [userId, campaignId]
      )
    ).rows[0] as Record<string, unknown> | undefined;
    if (!campaign) return null;

    const { rows: members } = await this.db.query(
      `SELECT u.id,u.name,CASE WHEN u.id=$2 THEN 'master' ELSE 'member' END AS role
        FROM hunter_users u WHERE u.id=$2 OR u.id IN (SELECT user_id FROM hunter_campaign_members WHERE campaign_id=$1)
        ORDER BY role,u.name`,
      [campaignId, campaign.ownerId]
    );
    const { rows: characters } = await this.db.query(
      `SELECT s.id,s.title,s.system_id AS "systemId",g.title AS "systemTitle",s.owner_id AS "ownerId",
          u.name AS "ownerName",(COALESCE(s.document->'character'->'info'->>'photo','') <> '') AS "hasPortrait",
          (s.owner_id=$2 OR $3=$2) AS "canEdit"
        FROM hunter_campaign_characters cc JOIN hunter_sheets s ON s.id=cc.sheet_id AND s.deleted_at IS NULL
        JOIN hunter_users u ON u.id=s.owner_id
        LEFT JOIN hunter_systems g ON g.owner_id=s.owner_id AND g.id=s.system_id AND g.deleted_at IS NULL
        WHERE cc.campaign_id=$1 ORDER BY s.title,s.id`,
      [campaignId, campaign.ownerId, userId]
    );
    let joinRequests: unknown[] = [];
    if (campaign.role === 'master') {
      joinRequests = (
        await this.db.query(
          `SELECT r.id,r.user_id AS "userId",u.name,r.created_at AS "createdAt"
           FROM hunter_campaign_join_requests r JOIN hunter_users u ON u.id=r.user_id
           WHERE r.campaign_id=$1 AND r.status='pending' ORDER BY r.created_at`,
          [campaignId]
        )
      ).rows;
    }
    return { ...campaign, members, characters, joinRequests };
  }

  async create(
    ownerId: string,
    value: { id: string; title: string; inviteHash: string }
  ): Promise<Record<string, unknown>> {
    return this.transaction(async client => {
      const { rows } = await client.query(
        `INSERT INTO hunter_campaigns(id,owner_id,title,invite_hash)
         VALUES($1,$2,$3,$4) RETURNING id,title,owner_id AS "ownerId"`,
        [value.id, ownerId, value.title, value.inviteHash]
      );
      await this.notifyUser(client, ownerId, 'campaign.changed', value.id);
      return { ...(rows[0] as Record<string, unknown>), role: 'master', memberCount: 1 };
    });
  }

  async rotateInvite(ownerId: string, campaignId: string, inviteHash: string): Promise<{ ok: true } | null> {
    return this.transaction(async client => {
      const result = await client.query(
        `UPDATE hunter_campaigns SET invite_hash=$3,updated_at=now()
         WHERE id=$1 AND owner_id=$2 RETURNING id`,
        [campaignId, ownerId, inviteHash]
      );
      if (!result.rowCount) return null;
      await this.notifyCampaign(client, campaignId, 'campaign.changed');
      return { ok: true as const };
    });
  }

  async requestJoin(
    userId: string,
    inviteHash: string,
    requestId: string
  ): Promise<{ campaignId: string; status: string } | null> {
    return this.transaction(async client => {
      const campaign = (
        await client.query('SELECT id,owner_id FROM hunter_campaigns WHERE invite_hash=$1 FOR UPDATE', [
          inviteHash
        ])
      ).rows[0] as { id: string; owner_id: string } | undefined;
      if (!campaign) return null;
      if (
        campaign.owner_id === userId ||
        (
          await client.query(
            'SELECT 1 FROM hunter_campaign_members WHERE campaign_id=$1 AND user_id=$2',
            [campaign.id, userId]
          )
        ).rowCount
      ) {
        return { campaignId: campaign.id, status: 'member' };
      }
      const existing = (
        await client.query(
          'SELECT id,status FROM hunter_campaign_join_requests WHERE campaign_id=$1 AND user_id=$2 FOR UPDATE',
          [campaign.id, userId]
        )
      ).rows[0] as { id: string; status: string } | undefined;
      if (existing?.status === 'approved') return { campaignId: campaign.id, status: 'member' };
      if (existing?.status === 'pending') return { campaignId: campaign.id, status: 'pending' };
      if (existing) {
        await client.query(
          "UPDATE hunter_campaign_join_requests SET status='pending',updated_at=now() WHERE id=$1",
          [existing.id]
        );
      } else {
        await client.query(
          "INSERT INTO hunter_campaign_join_requests(id,campaign_id,user_id,status) VALUES($1,$2,$3,'pending')",
          [requestId, campaign.id, userId]
        );
      }
      await this.notifyUser(client, campaign.owner_id, 'campaign.changed', campaign.id);
      return { campaignId: campaign.id, status: 'pending' };
    });
  }

  async decideRequest(
    ownerId: string,
    campaignId: string,
    requestId: string,
    decision: 'approve' | 'reject'
  ): Promise<{ status: string } | 'stale' | null> {
    return this.transaction(async client => {
      const campaign = (
        await client.query('SELECT owner_id FROM hunter_campaigns WHERE id=$1 FOR UPDATE', [campaignId])
      ).rows[0] as { owner_id: string } | undefined;
      if (!campaign || campaign.owner_id !== ownerId) return null;
      const request = (
        await client.query(
          `SELECT user_id,status FROM hunter_campaign_join_requests
           WHERE id=$1 AND campaign_id=$2 FOR UPDATE`,
          [requestId, campaignId]
        )
      ).rows[0] as { user_id: string; status: string } | undefined;
      if (!request) return null;
      if (request.status !== 'pending') return 'stale';
      const status = decision === 'approve' ? 'approved' : 'rejected';
      await client.query(
        'UPDATE hunter_campaign_join_requests SET status=$2,updated_at=now() WHERE id=$1',
        [requestId, status]
      );
      if (decision === 'approve') {
        await client.query(
          'INSERT INTO hunter_campaign_members(campaign_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
          [campaignId, request.user_id]
        );
      }
      await this.notifyCampaign(client, campaignId, 'campaign.changed');
      await this.notifyUser(client, request.user_id, 'campaign.changed', campaignId);
      return { status };
    });
  }

  async linkCharacter(userId: string, campaignId: string, sheetId: string): Promise<boolean> {
    return this.transaction(async client => {
      const result = await client.query(
        `INSERT INTO hunter_campaign_characters(campaign_id,sheet_id,linked_by)
          SELECT $1,s.id,$2 FROM hunter_sheets s WHERE s.id=$3 AND s.owner_id=$2 AND s.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM hunter_campaigns c WHERE c.id=$1 AND (c.owner_id=$2 OR EXISTS (
            SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$2)))
          ON CONFLICT (campaign_id,sheet_id) DO NOTHING RETURNING sheet_id`,
        [campaignId, userId, sheetId]
      );
      if (result.rowCount) await this.notifyCampaign(client, campaignId, 'campaign.changed');
      return (
        Boolean(result.rowCount) ||
        Boolean(
          (
            await client.query(
              `SELECT 1 FROM hunter_campaign_characters cc
               JOIN hunter_sheets s ON s.id=cc.sheet_id WHERE cc.campaign_id=$1 AND s.id=$2 AND s.owner_id=$3 AND s.deleted_at IS NULL`,
              [campaignId, sheetId, userId]
            )
          ).rowCount
        )
      );
    });
  }

  async unlinkCharacter(userId: string, campaignId: string, sheetId: string): Promise<boolean> {
    return this.transaction(async client => {
      const result = await client.query(
        `DELETE FROM hunter_campaign_characters cc USING hunter_campaigns c,hunter_sheets s
          WHERE cc.campaign_id=$1 AND cc.sheet_id=$2 AND c.id=cc.campaign_id AND s.id=cc.sheet_id
          AND (s.owner_id=$3 OR c.owner_id=$3) RETURNING cc.sheet_id`,
        [campaignId, sheetId, userId]
      );
      if (result.rowCount) {
        await client.query(
          'DELETE FROM hunter_sheet_shares WHERE campaign_id=$1 AND sheet_id=$2',
          [campaignId, sheetId]
        );
        await this.notifyCampaign(client, campaignId, 'campaign.changed');
      }
      return Boolean(result.rowCount);
    });
  }

  async removeMember(ownerId: string, campaignId: string, userId: string): Promise<boolean> {
    return this.transaction(async client => {
      const campaign = (
        await client.query('SELECT owner_id FROM hunter_campaigns WHERE id=$1 FOR UPDATE', [campaignId])
      ).rows[0] as { owner_id: string } | undefined;
      if (!campaign || campaign.owner_id !== ownerId || userId === ownerId) return false;
      const audience = await this.campaignAudience(client, campaignId);
      const result = await client.query(
        'DELETE FROM hunter_campaign_members WHERE campaign_id=$1 AND user_id=$2 RETURNING user_id',
        [campaignId, userId]
      );
      if (!result.rowCount) return false;
      await client.query(
        `DELETE FROM hunter_campaign_characters cc USING hunter_sheets s
         WHERE cc.campaign_id=$1 AND cc.sheet_id=s.id AND s.owner_id=$2`,
        [campaignId, userId]
      );
      await client.query(
        `DELETE FROM hunter_sheet_shares sh
         WHERE sh.campaign_id=$1 AND (
           sh.target_user_id=$2 OR EXISTS (
             SELECT 1 FROM hunter_sheets s WHERE s.id=sh.sheet_id AND s.owner_id=$2
           )
         )`,
        [campaignId, userId]
      );
      await this.notifyCampaign(client, campaignId, 'campaign.changed', campaignId, audience);
      return true;
    });
  }

  async leave(userId: string, campaignId: string): Promise<boolean> {
    return this.transaction(async client => {
      const campaign = (
        await client.query('SELECT owner_id FROM hunter_campaigns WHERE id=$1 FOR UPDATE', [campaignId])
      ).rows[0] as { owner_id: string } | undefined;
      if (!campaign || campaign.owner_id === userId) return false;
      const audience = await this.campaignAudience(client, campaignId);
      const result = await client.query(
        'DELETE FROM hunter_campaign_members WHERE campaign_id=$1 AND user_id=$2 RETURNING user_id',
        [campaignId, userId]
      );
      if (!result.rowCount) return false;
      await client.query(
        `DELETE FROM hunter_campaign_characters cc USING hunter_sheets s
         WHERE cc.campaign_id=$1 AND cc.sheet_id=s.id AND s.owner_id=$2`,
        [campaignId, userId]
      );
      await client.query(
        `DELETE FROM hunter_sheet_shares sh
         WHERE sh.campaign_id=$1 AND (
           sh.target_user_id=$2 OR EXISTS (
             SELECT 1 FROM hunter_sheets s WHERE s.id=sh.sheet_id AND s.owner_id=$2
           )
         )`,
        [campaignId, userId]
      );
      await this.notifyCampaign(client, campaignId, 'campaign.changed', campaignId, audience);
      return true;
    });
  }

  async remove(ownerId: string, campaignId: string): Promise<boolean> {
    return this.transaction(async client => {
      const audience = await this.campaignAudience(client, campaignId);
      if (!audience.includes(ownerId)) return false;
      const result = await client.query(
        'DELETE FROM hunter_campaigns WHERE id=$1 AND owner_id=$2 RETURNING id',
        [campaignId, ownerId]
      );
      if (!result.rowCount) return false;
      for (const userId of audience) await this.notifyUser(client, userId, 'campaign.deleted', campaignId);
      return true;
    });
  }
}
