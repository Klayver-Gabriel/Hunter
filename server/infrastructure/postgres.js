import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { createDefaultSystems } from '../../src/domain/gameSystems.js';

export function createPool(connectionString) {
  // Production connections use sslmode=verify-full and the provider's CA.
  return new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 5000, statement_timeout: 10000, query_timeout: 12000 });
}
const metadata = 'id, title, schema_version AS "schemaVersion", revision, system_id AS "systemId", created_at AS "createdAt", updated_at AS "updatedAt"';
const full = `${metadata}, document, fingerprint`;
export function createPostgresSheets(db, { publishSheet } = {}) {
  return {
    async list(owner) { return (await db.query(`SELECT ${metadata}, (COALESCE(document->'character'->'info'->>'photo','') <> '') AS "hasPortrait"
      FROM hunter_sheets WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1000`, [owner])).rows; },
    async get(owner, id) { return (await db.query(`SELECT s.id,s.title,s.schema_version AS "schemaVersion",s.revision,
      s.system_id AS "systemId",s.created_at AS "createdAt",s.updated_at AS "updatedAt",s.document,s.fingerprint,
      s.owner_id AS "ownerId",u.name AS "ownerName",
      CASE WHEN profile.id IS NULL THEN NULL ELSE jsonb_build_object('id',profile.id,'title',profile.title,
        'revision',profile.revision,'config',profile.config,'updatedAt',profile.updated_at) END AS "systemProfile",
      (s.owner_id=$1 OR EXISTS (SELECT 1 FROM hunter_campaign_characters cc JOIN hunter_campaigns c ON c.id=cc.campaign_id
        WHERE cc.sheet_id=s.id AND c.owner_id=$1)) AS "canEdit"
      FROM hunter_sheets s JOIN hunter_users u ON u.id=s.owner_id
      LEFT JOIN hunter_systems profile ON profile.owner_id=s.owner_id AND profile.id=s.system_id AND profile.deleted_at IS NULL
      WHERE s.id=$2 AND s.deleted_at IS NULL AND (s.owner_id=$1 OR EXISTS (
        SELECT 1 FROM hunter_campaign_characters cc JOIN hunter_campaigns c ON c.id=cc.campaign_id
        WHERE cc.sheet_id=s.id AND (c.owner_id=$1 OR EXISTS (
          SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1))
      ))`, [owner, id])).rows[0]; },
    async portrait(owner, id) {
      const row = (await db.query(`SELECT s.document->'character'->'info'->>'photo' AS photo FROM hunter_sheets s
        WHERE s.id=$2 AND s.deleted_at IS NULL AND (s.owner_id=$1 OR EXISTS (
          SELECT 1 FROM hunter_campaign_characters cc JOIN hunter_campaigns c ON c.id=cc.campaign_id
          WHERE cc.sheet_id=s.id AND (c.owner_id=$1 OR EXISTS (
            SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1))
        ))`, [owner, id])).rows[0];
      return row?.photo || null;
    },
    async create(owner, value) {
      const result = await db.query(`INSERT INTO hunter_sheets (id,owner_id,title,schema_version,document,fingerprint,creation_key,creation_fingerprint,system_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (owner_id,creation_key) DO UPDATE SET creation_key=EXCLUDED.creation_key
        WHERE hunter_sheets.creation_fingerprint=EXCLUDED.creation_fingerprint AND hunter_sheets.deleted_at IS NULL RETURNING ${full}`,
      [value.id, owner, value.title, value.schemaVersion, value.document, value.fingerprint, value.key, value.creationFingerprint, value.systemId]);
      return result.rows[0];
    },
    async update(owner, id, value) {
      const result = await db.query(`UPDATE hunter_sheets SET title=$5, schema_version=$6, document=$7, fingerprint=$8, system_id=$9,
        revision=CASE WHEN fingerprint=$8 THEN revision ELSE revision+1 END,
        updated_at=CASE WHEN fingerprint=$8 THEN updated_at ELSE now() END, last_mutation=$4, last_base_revision=$3
        WHERE id=$2 AND deleted_at IS NULL AND (owner_id=$1 OR EXISTS (
          SELECT 1 FROM hunter_campaign_characters cc JOIN hunter_campaigns c ON c.id=cc.campaign_id
          WHERE cc.sheet_id=hunter_sheets.id AND c.owner_id=$1
        )) AND
        ((revision=$3 AND (last_mutation IS DISTINCT FROM $4 OR fingerprint=$8)) OR
         (last_mutation=$4 AND last_base_revision=$3 AND fingerprint=$8)) RETURNING ${full}`,
      [owner, id, value.revision, value.mutation, value.title, value.schemaVersion, value.document, value.fingerprint, value.systemId]);
      const row = result.rows[0];
      if (!row) return undefined;
      if (publishSheet) await Promise.resolve(publishSheet(id, row.revision)).catch(() => {});
      return this.get(owner, id);
    },
    async sharedSystemExists(owner, sheetId, systemId) {
      return Boolean((await db.query(`SELECT 1 FROM hunter_sheets s JOIN hunter_systems g
        ON g.owner_id=s.owner_id AND g.id=$3 AND g.deleted_at IS NULL
        WHERE s.id=$2 AND s.deleted_at IS NULL AND EXISTS (
          SELECT 1 FROM hunter_campaign_characters cc JOIN hunter_campaigns c ON c.id=cc.campaign_id
          WHERE cc.sheet_id=s.id AND c.owner_id=$1
        )`, [owner, sheetId, systemId])).rowCount);
    },
    async remove(owner, id, revision, mutation) {
      const result = await db.query(`UPDATE hunter_sheets SET deleted_at=COALESCE(deleted_at,now()),
        updated_at=CASE WHEN deleted_at IS NULL THEN now() ELSE updated_at END,
        revision=CASE WHEN deleted_at IS NULL THEN revision+1 ELSE revision END, last_mutation=$4, last_base_revision=$3
        WHERE owner_id=$1 AND id=$2 AND ((revision=$3 AND deleted_at IS NULL) OR
        (deleted_at IS NOT NULL AND last_mutation=$4 AND last_base_revision=$3)) RETURNING id,revision`, [owner, id, revision, mutation]);
      if (result.rowCount && publishSheet) await Promise.resolve(publishSheet(id, result.rows[0].revision, 'sheet.deleted')).catch(() => {});
      return result.rowCount === 1;
    }
  };
}

export function createPostgresCampaigns(db) {
  async function transaction(run) {
    const client = await db.connect();
    try { await client.query('BEGIN'); const result = await run(client); await client.query('COMMIT'); return result; }
    catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
    finally { client.release(); }
  }
  async function notifyUser(client, userId, type, id) {
    await client.query('SELECT pg_notify($1, $2)', ['hunter_events', JSON.stringify({ userId, type, id })]);
  }
  async function campaignAudience(client, campaignId) {
    const { rows } = await client.query(`SELECT owner_id AS id FROM hunter_campaigns WHERE id=$1
      UNION SELECT user_id AS id FROM hunter_campaign_members WHERE campaign_id=$1`, [campaignId]);
    return rows.map(row => row.id);
  }
  async function notifyCampaign(client, campaignId, type, id = campaignId, audience) {
    const users = audience || await campaignAudience(client, campaignId);
    for (const userId of users) await notifyUser(client, userId, type, id);
  }
  return {
    async list(userId) {
      const { rows: campaigns } = await db.query(`SELECT c.id,c.title,c.owner_id AS "ownerId",
          CASE WHEN c.owner_id=$1 THEN 'master' ELSE 'member' END AS role,
          1+(SELECT count(*) FROM hunter_campaign_members m WHERE m.campaign_id=c.id) AS "memberCount"
        FROM hunter_campaigns c WHERE c.owner_id=$1 OR EXISTS (
          SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1
        ) ORDER BY c.updated_at DESC,c.id`, [userId]);
      const { rows: links } = await db.query(`SELECT cc.campaign_id AS "campaignId",cc.sheet_id AS "sheetId"
        FROM hunter_campaign_characters cc JOIN hunter_sheets s ON s.id=cc.sheet_id AND s.deleted_at IS NULL
        WHERE s.owner_id=$1 AND (EXISTS (SELECT 1 FROM hunter_campaigns c WHERE c.id=cc.campaign_id AND c.owner_id=$1)
          OR EXISTS (SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=cc.campaign_id AND m.user_id=$1))`, [userId]);
      const { rows: requests } = await db.query(`SELECT r.id,r.campaign_id AS "campaignId",c.title,r.status
        FROM hunter_campaign_join_requests r JOIN hunter_campaigns c ON c.id=r.campaign_id
        WHERE r.user_id=$1 AND r.status='pending' ORDER BY r.updated_at DESC`, [userId]);
      return { campaigns, links, requests };
    },
    async get(userId, campaignId) {
      const campaign = (await db.query(`SELECT c.id,c.title,c.owner_id AS "ownerId",
          CASE WHEN c.owner_id=$1 THEN 'master' ELSE 'member' END AS role,
          1+(SELECT count(*) FROM hunter_campaign_members m WHERE m.campaign_id=c.id) AS "memberCount"
        FROM hunter_campaigns c WHERE c.id=$2 AND (c.owner_id=$1 OR EXISTS (
          SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$1))`, [userId, campaignId])).rows[0];
      if (!campaign) return null;
      const { rows: members } = await db.query(`SELECT u.id,u.name,CASE WHEN u.id=$2 THEN 'master' ELSE 'member' END AS role
        FROM hunter_users u WHERE u.id=$2 OR u.id IN (SELECT user_id FROM hunter_campaign_members WHERE campaign_id=$1)
        ORDER BY role,u.name`, [campaignId, campaign.ownerId]);
      const { rows: characters } = await db.query(`SELECT s.id,s.title,s.system_id AS "systemId",g.title AS "systemTitle",s.owner_id AS "ownerId",
          u.name AS "ownerName",(COALESCE(s.document->'character'->'info'->>'photo','') <> '') AS "hasPortrait",
          (s.owner_id=$2 OR $3=$2) AS "canEdit"
        FROM hunter_campaign_characters cc JOIN hunter_sheets s ON s.id=cc.sheet_id AND s.deleted_at IS NULL
        JOIN hunter_users u ON u.id=s.owner_id
        LEFT JOIN hunter_systems g ON g.owner_id=s.owner_id AND g.id=s.system_id AND g.deleted_at IS NULL
        WHERE cc.campaign_id=$1 ORDER BY s.title,s.id`, [campaignId, campaign.ownerId, userId]);
      let joinRequests = [];
      if (campaign.role === 'master') {
        joinRequests = (await db.query(`SELECT r.id,r.user_id AS "userId",u.name,r.created_at AS "createdAt"
          FROM hunter_campaign_join_requests r JOIN hunter_users u ON u.id=r.user_id
          WHERE r.campaign_id=$1 AND r.status='pending' ORDER BY r.created_at`, [campaignId])).rows;
      }
      return { ...campaign, members, characters, joinRequests };
    },
    async create(ownerId, value) {
      return transaction(async client => {
        const { rows } = await client.query(`INSERT INTO hunter_campaigns(id,owner_id,title,invite_hash)
          VALUES($1,$2,$3,$4) RETURNING id,title,owner_id AS "ownerId"`, [value.id, ownerId, value.title, value.inviteHash]);
        await notifyUser(client, ownerId, 'campaign.changed', value.id);
        return { ...rows[0], role: 'master', memberCount: 1 };
      });
    },
    async rotateInvite(ownerId, campaignId, inviteHash) {
      return transaction(async client => {
        const result = await client.query(`UPDATE hunter_campaigns SET invite_hash=$3,updated_at=now()
          WHERE id=$1 AND owner_id=$2 RETURNING id`, [campaignId, ownerId, inviteHash]);
        if (!result.rowCount) return null;
        await notifyCampaign(client, campaignId, 'campaign.changed');
        return { ok: true };
      });
    },
    async requestJoin(userId, inviteHash, requestId) {
      return transaction(async client => {
        const campaign = (await client.query('SELECT id,owner_id FROM hunter_campaigns WHERE invite_hash=$1 FOR UPDATE', [inviteHash])).rows[0];
        if (!campaign) return null;
        if (campaign.owner_id === userId || (await client.query('SELECT 1 FROM hunter_campaign_members WHERE campaign_id=$1 AND user_id=$2', [campaign.id, userId])).rowCount) {
          return { campaignId: campaign.id, status: 'member' };
        }
        const existing = (await client.query('SELECT id,status FROM hunter_campaign_join_requests WHERE campaign_id=$1 AND user_id=$2 FOR UPDATE', [campaign.id, userId])).rows[0];
        if (existing?.status === 'approved') return { campaignId: campaign.id, status: 'member' };
        if (existing?.status === 'pending') return { campaignId: campaign.id, status: 'pending' };
        if (existing) await client.query(`UPDATE hunter_campaign_join_requests SET status='pending',updated_at=now() WHERE id=$1`, [existing.id]);
        else await client.query(`INSERT INTO hunter_campaign_join_requests(id,campaign_id,user_id,status) VALUES($1,$2,$3,'pending')`, [requestId, campaign.id, userId]);
        await notifyUser(client, campaign.owner_id, 'campaign.changed', campaign.id);
        return { campaignId: campaign.id, status: 'pending' };
      });
    },
    async decideRequest(ownerId, campaignId, requestId, decision) {
      return transaction(async client => {
        const campaign = (await client.query('SELECT owner_id FROM hunter_campaigns WHERE id=$1 FOR UPDATE', [campaignId])).rows[0];
        if (!campaign || campaign.owner_id !== ownerId) return null;
        const request = (await client.query(`SELECT user_id,status FROM hunter_campaign_join_requests
          WHERE id=$1 AND campaign_id=$2 FOR UPDATE`, [requestId, campaignId])).rows[0];
        if (!request) return null;
        if (request.status !== 'pending') return 'stale';
        const status = decision === 'approve' ? 'approved' : 'rejected';
        await client.query('UPDATE hunter_campaign_join_requests SET status=$2,updated_at=now() WHERE id=$1', [requestId, status]);
        if (decision === 'approve') await client.query('INSERT INTO hunter_campaign_members(campaign_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [campaignId, request.user_id]);
        await notifyCampaign(client, campaignId, 'campaign.changed');
        await notifyUser(client, request.user_id, 'campaign.changed', campaignId);
        return { status };
      });
    },
    async linkCharacter(userId, campaignId, sheetId) {
      return transaction(async client => {
        const result = await client.query(`INSERT INTO hunter_campaign_characters(campaign_id,sheet_id,linked_by)
          SELECT $1,s.id,$2 FROM hunter_sheets s WHERE s.id=$3 AND s.owner_id=$2 AND s.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM hunter_campaigns c WHERE c.id=$1 AND (c.owner_id=$2 OR EXISTS (
            SELECT 1 FROM hunter_campaign_members m WHERE m.campaign_id=c.id AND m.user_id=$2)))
          ON CONFLICT (campaign_id,sheet_id) DO NOTHING RETURNING sheet_id`, [campaignId, userId, sheetId]);
        if (result.rowCount) await notifyCampaign(client, campaignId, 'campaign.changed');
        return result.rowCount > 0 || Boolean((await client.query(`SELECT 1 FROM hunter_campaign_characters cc
          JOIN hunter_sheets s ON s.id=cc.sheet_id WHERE cc.campaign_id=$1 AND s.id=$2 AND s.owner_id=$3 AND s.deleted_at IS NULL`, [campaignId, sheetId, userId])).rowCount);
      });
    },
    async unlinkCharacter(userId, campaignId, sheetId) {
      return transaction(async client => {
        const result = await client.query(`DELETE FROM hunter_campaign_characters cc USING hunter_campaigns c,hunter_sheets s
          WHERE cc.campaign_id=$1 AND cc.sheet_id=$2 AND c.id=cc.campaign_id AND s.id=cc.sheet_id
          AND (s.owner_id=$3 OR c.owner_id=$3) RETURNING cc.sheet_id`, [campaignId, sheetId, userId]);
        if (result.rowCount) await notifyCampaign(client, campaignId, 'campaign.changed');
        return result.rowCount > 0;
      });
    },
    async removeMember(ownerId, campaignId, userId) {
      return transaction(async client => {
        const campaign = (await client.query('SELECT owner_id FROM hunter_campaigns WHERE id=$1 FOR UPDATE', [campaignId])).rows[0];
        if (!campaign || campaign.owner_id !== ownerId || userId === ownerId) return false;
        const audience = await campaignAudience(client, campaignId);
        const result = await client.query('DELETE FROM hunter_campaign_members WHERE campaign_id=$1 AND user_id=$2 RETURNING user_id', [campaignId, userId]);
        if (!result.rowCount) return false;
        await client.query(`DELETE FROM hunter_campaign_characters cc USING hunter_sheets s
          WHERE cc.campaign_id=$1 AND cc.sheet_id=s.id AND s.owner_id=$2`, [campaignId, userId]);
        await notifyCampaign(client, campaignId, 'campaign.changed', campaignId, audience);
        return true;
      });
    },
    async leave(userId, campaignId) {
      return transaction(async client => {
        const campaign = (await client.query('SELECT owner_id FROM hunter_campaigns WHERE id=$1 FOR UPDATE', [campaignId])).rows[0];
        if (!campaign || campaign.owner_id === userId) return false;
        const audience = await campaignAudience(client, campaignId);
        const result = await client.query('DELETE FROM hunter_campaign_members WHERE campaign_id=$1 AND user_id=$2 RETURNING user_id', [campaignId, userId]);
        if (!result.rowCount) return false;
        await client.query(`DELETE FROM hunter_campaign_characters cc USING hunter_sheets s
          WHERE cc.campaign_id=$1 AND cc.sheet_id=s.id AND s.owner_id=$2`, [campaignId, userId]);
        await notifyCampaign(client, campaignId, 'campaign.changed', campaignId, audience);
        return true;
      });
    },
    async remove(ownerId, campaignId) {
      return transaction(async client => {
        const audience = await campaignAudience(client, campaignId);
        if (!audience.includes(ownerId)) return false;
        const result = await client.query('DELETE FROM hunter_campaigns WHERE id=$1 AND owner_id=$2 RETURNING id', [campaignId, ownerId]);
        if (!result.rowCount) return false;
        for (const userId of audience) await notifyUser(client, userId, 'campaign.deleted', campaignId);
        return true;
      });
    }
  };
}
export function createPostgresSystems(db) {
  return {
    async seed(owner, profiles) {
      for (const profile of profiles) await db.query(`INSERT INTO hunter_systems (owner_id,id,title,revision,config)
        VALUES ($1,$2,$3,1,$4) ON CONFLICT (owner_id,id) DO NOTHING`, [owner, profile.id, profile.title, profile.config]);
      await db.query(`UPDATE hunter_sheets s SET system_id=CASE
        WHEN EXISTS (SELECT 1 FROM hunter_systems g WHERE g.owner_id=s.owner_id AND g.id=COALESCE(s.document->'character'->>'systemId',s.document->'character'->'skillTables'->>'activeId','dnd5e'))
          THEN COALESCE(s.document->'character'->>'systemId',s.document->'character'->'skillTables'->>'activeId','dnd5e')
        WHEN s.document->'character'->'skillTables'->>'activeId'='tormenta20' THEN 'tormenta20' ELSE 'dnd5e' END
        WHERE s.owner_id=$1 AND s.system_id IS NULL AND s.deleted_at IS NULL`, [owner]);
    },
    async list(owner) { return (await db.query(`SELECT id,title,revision,config,updated_at AS "updatedAt" FROM hunter_systems
      WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at,id`, [owner])).rows; },
    async get(owner, id) { return (await db.query(`SELECT id,title,revision,config,updated_at AS "updatedAt" FROM hunter_systems
      WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL`, [owner,id])).rows[0]; },
    async create(owner, profile) {
      const result = await db.query(`INSERT INTO hunter_systems (owner_id,id,title,revision,config) VALUES ($1,$2,$3,1,$4)
        ON CONFLICT (owner_id,id) DO NOTHING RETURNING id,title,revision,config,updated_at AS "updatedAt"`, [owner,profile.id,profile.title,profile.config]);
      return result.rows[0];
    },
    async update(owner, id, revision, profile) {
      const result = await db.query(`UPDATE hunter_systems SET title=$4,config=$5,revision=revision+1,updated_at=now()
        WHERE owner_id=$1 AND id=$2 AND revision=$3 AND deleted_at IS NULL RETURNING id,title,revision,config,updated_at AS "updatedAt"`,
      [owner,id,revision,profile.title,profile.config]);
      return result.rows[0];
    },
    async remove(owner, id, revision) {
      const result = await db.query(`UPDATE hunter_systems g SET deleted_at=now(),updated_at=now()
        WHERE g.owner_id=$1 AND g.id=$2 AND g.revision=$3 AND g.deleted_at IS NULL AND NOT EXISTS (
          SELECT 1 FROM hunter_sheets s WHERE s.owner_id=$1 AND s.deleted_at IS NULL AND
          COALESCE(s.system_id,s.document->'character'->>'systemId',s.document->'character'->'skillTables'->>'activeId','dnd5e')=$2
        ) RETURNING g.id`, [owner,id,revision]);
      if (result.rowCount) return true;
      const used = await db.query(`SELECT 1 FROM hunter_sheets WHERE owner_id=$1 AND deleted_at IS NULL AND
        COALESCE(system_id,document->'character'->>'systemId',document->'character'->'skillTables'->>'activeId','dnd5e')=$2 LIMIT 1`, [owner,id]);
      if (used.rowCount) return 'used';
      return false;
    }
  };
}
export function createPostgresAuth(db) {
  return {
    async putFlow(token, data) { await db.query("INSERT INTO hunter_auth_flows VALUES ($1,$2,now()+interval '10 minutes')", [token, data]); },
    async takeFlow(token) { return (await db.query('DELETE FROM hunter_auth_flows WHERE token_hash=$1 RETURNING data, expires_at > now() AS valid', [token])).rows.find(row => row.valid)?.data; },
    async createSession(token, csrf, identity, ttl) {
      // Provider identity is keyed by issuer and subject.
      const user = (await db.query(`INSERT INTO hunter_users (id,issuer,subject,name) VALUES ($1,$2,$3,$4)
        ON CONFLICT (issuer,subject) DO UPDATE SET name=EXCLUDED.name RETURNING id,name`, [randomUUID(), identity.issuer, identity.subject, identity.name])).rows[0];
      for (const profile of createDefaultSystems()) await db.query(`INSERT INTO hunter_systems (owner_id,id,title,revision,config)
        VALUES ($1,$2,$3,1,$4) ON CONFLICT (owner_id,id) DO NOTHING`, [user.id,profile.id,profile.title,profile.config]);
      await db.query("INSERT INTO hunter_sessions VALUES ($1,$2,$3,now()+$4*interval '1 second')", [token, user.id, csrf, ttl]);
      return user;
    },
    async getSession(token) {
      return (await db.query(`SELECT u.id,u.name,s.csrf FROM hunter_sessions s JOIN hunter_users u ON u.id=s.user_id
        WHERE token_hash=$1 AND expires_at>now()`, [token])).rows[0];
    },
    async revokeSession(token) { await db.query('DELETE FROM hunter_sessions WHERE token_hash=$1', [token]); }
  };
}
export function createPostgresLimiter(db) {
  return { async consume(key, limit, seconds) {
    const row = (await db.query(`INSERT INTO hunter_rate_limits (key,count,expires_at) VALUES ($1,1,now()+$2*interval '1 second')
      ON CONFLICT (key) DO UPDATE SET count=CASE WHEN hunter_rate_limits.expires_at<=now() THEN 1 ELSE hunter_rate_limits.count+1 END,
      expires_at=CASE WHEN hunter_rate_limits.expires_at<=now() THEN EXCLUDED.expires_at ELSE hunter_rate_limits.expires_at END
      RETURNING count, GREATEST(1,ceil(extract(epoch FROM expires_at-now()))) AS retry`, [key, seconds])).rows[0];
    return { allowed: row.count <= limit, retryAfter: Number(row.retry) };
  } };
}

export function createPostgresThemes(db) {
  return {
    async list(owner) {
      const { rows: themeRows } = await db.query(
        `SELECT theme FROM hunter_themes WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY updated_at DESC, id`,
        [owner]
      );
      const prefRow = (await db.query(
        `SELECT default_theme_id AS "defaultThemeId", sheet_themes AS "sheetThemes" FROM hunter_theme_preferences WHERE owner_id=$1`,
        [owner]
      )).rows[0];
      return {
        themes: themeRows.map(r => r.theme),
        defaultThemeId: prefRow?.defaultThemeId || 'preset_codex',
        sheetThemes: prefRow?.sheetThemes || {}
      };
    },
    async save(owner, theme) {
      const { rows } = await db.query(
        `INSERT INTO hunter_themes (owner_id, id, title, theme) VALUES ($1, $2, $3, $4)
         ON CONFLICT (owner_id, id) DO UPDATE SET title=EXCLUDED.title, theme=EXCLUDED.theme, deleted_at=NULL, updated_at=now()
         RETURNING theme`,
        [owner, theme.id, theme.name, theme]
      );
      return rows[0].theme;
    },
    async remove(owner, id) {
      const result = await db.query(
        `UPDATE hunter_themes SET deleted_at=now(), updated_at=now() WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL`,
        [owner, id]
      );
      return result.rowCount === 1;
    },
    async savePreferences(owner, { defaultThemeId, sheetThemes }) {
      const { rows } = await db.query(
        `INSERT INTO hunter_theme_preferences (owner_id, default_theme_id, sheet_themes)
         VALUES ($1, $2, $3)
         ON CONFLICT (owner_id) DO UPDATE SET default_theme_id=EXCLUDED.default_theme_id, sheet_themes=EXCLUDED.sheet_themes, updated_at=now()
         RETURNING default_theme_id AS "defaultThemeId", sheet_themes AS "sheetThemes"`,
        [owner, defaultThemeId, sheetThemes]
      );
      return rows[0];
    },
    async share(owner, entry) {
      const { rows } = await db.query(
        `INSERT INTO hunter_shared_themes (share_id, owner_id, theme_id, title, description, theme)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING share_id AS "shareId", theme_id AS "themeId", title, description, created_at AS "createdAt"`,
        [entry.shareId, owner, entry.themeId, entry.title, entry.description || '', entry.theme]
      );
      return rows[0];
    },
    async listShared(owner) {
      const { rows } = await db.query(
        `SELECT share_id AS "shareId", theme_id AS "themeId", title, description, created_at AS "createdAt"
         FROM hunter_shared_themes WHERE owner_id=$1 AND revoked_at IS NULL ORDER BY created_at DESC`,
        [owner]
      );
      return rows;
    },
    async revokeShare(owner, shareId) {
      const result = await db.query(
        `UPDATE hunter_shared_themes SET revoked_at=now(), updated_at=now()
         WHERE owner_id=$1 AND share_id=$2 AND revoked_at IS NULL`,
        [owner, shareId]
      );
      return result.rowCount === 1;
    },
    async getShared(shareId) {
      const { rows } = await db.query(
        `SELECT s.share_id AS "shareId", s.title, s.description, s.theme, s.created_at AS "createdAt", u.name AS "authorName"
         FROM hunter_shared_themes s JOIN hunter_users u ON u.id=s.owner_id
         WHERE s.share_id=$1 AND s.revoked_at IS NULL`,
        [shareId]
      );
      return rows[0] || null;
    }
  };
}
