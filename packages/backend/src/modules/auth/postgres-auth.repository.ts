import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { createDefaultSystems } from '@cheets/core';
import type pg from 'pg';
import {
  PG_POOL,
  type AuthenticatedIdentity,
  type AuthRepositoryPort,
  type IdentityFlow,
  type SessionUser
} from '../../shared/domain/ports.js';

@Injectable()
export class PostgresAuthRepository implements AuthRepositoryPort {
  constructor(@Inject(PG_POOL) private readonly db: pg.Pool) {}

  async putFlow(tokenHash: string, data: IdentityFlow): Promise<void> {
    await this.db.query("INSERT INTO hunter_auth_flows VALUES ($1,$2,now()+interval '10 minutes')", [
      tokenHash,
      data
    ]);
  }

  async takeFlow(tokenHash: string): Promise<IdentityFlow | undefined> {
    const result = await this.db.query(
      'DELETE FROM hunter_auth_flows WHERE token_hash=$1 RETURNING data, expires_at > now() AS valid',
      [tokenHash]
    );
    const row = (result.rows as Array<{ data: IdentityFlow; valid: boolean }>).find(r => r.valid);
    return row?.data;
  }

  async createSession(
    tokenHash: string,
    csrf: string,
    identity: AuthenticatedIdentity,
    ttlSeconds: number
  ): Promise<{ id: string; name: string }> {
    const user = (
      await this.db.query(
        `INSERT INTO hunter_users (id,issuer,subject,name) VALUES ($1,$2,$3,$4)
         ON CONFLICT (issuer,subject) DO UPDATE SET name=EXCLUDED.name RETURNING id,name`,
        [randomUUID(), identity.issuer, identity.subject, identity.name]
      )
    ).rows[0] as { id: string; name: string };
    for (const profile of createDefaultSystems()) {
      await this.db.query(
        `INSERT INTO hunter_systems (owner_id,id,title,revision,config)
         VALUES ($1,$2,$3,1,$4) ON CONFLICT (owner_id,id) DO NOTHING`,
        [user.id, profile.id, profile.title, profile.config]
      );
    }
    await this.db.query("INSERT INTO hunter_sessions VALUES ($1,$2,$3,now()+$4*interval '1 second')", [
      tokenHash,
      user.id,
      csrf,
      ttlSeconds
    ]);
    return user;
  }

  async getSession(tokenHash: string): Promise<SessionUser | undefined> {
    const result = await this.db.query(
      `SELECT u.id,u.name,s.csrf FROM hunter_sessions s JOIN hunter_users u ON u.id=s.user_id
       WHERE token_hash=$1 AND expires_at>now()`,
      [tokenHash]
    );
    return result.rows[0] as SessionUser | undefined;
  }

  async revokeSession(tokenHash: string): Promise<void> {
    await this.db.query('DELETE FROM hunter_sessions WHERE token_hash=$1', [tokenHash]);
  }
}
