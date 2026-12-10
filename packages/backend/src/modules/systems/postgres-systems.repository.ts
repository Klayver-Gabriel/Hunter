import { Inject, Injectable } from '@nestjs/common';
import type { SystemProfile } from '@cheets/core';
import type pg from 'pg';
import { PG_POOL, type SystemRepositoryPort } from '../../shared/domain/ports.js';

@Injectable()
export class PostgresSystemsRepository implements SystemRepositoryPort {
  constructor(@Inject(PG_POOL) private readonly db: pg.Pool) {}

  async seed(owner: string, profiles: SystemProfile[]): Promise<void> {
    for (const profile of profiles) {
      await this.db.query(
        `INSERT INTO hunter_systems (owner_id,id,title,revision,config)
         VALUES ($1,$2,$3,1,$4) ON CONFLICT (owner_id,id) DO NOTHING`,
        [owner, profile.id, profile.title, profile.config]
      );
    }
    await this.db.query(
      `UPDATE hunter_sheets s SET system_id=CASE
        WHEN EXISTS (SELECT 1 FROM hunter_systems g WHERE g.owner_id=s.owner_id AND g.id=COALESCE(s.document->'character'->>'systemId',s.document->'character'->'skillTables'->>'activeId','dnd5e'))
          THEN COALESCE(s.document->'character'->>'systemId',s.document->'character'->'skillTables'->>'activeId','dnd5e')
        WHEN s.document->'character'->'skillTables'->>'activeId'='tormenta20' THEN 'tormenta20' ELSE 'dnd5e' END
        WHERE s.owner_id=$1 AND s.system_id IS NULL AND s.deleted_at IS NULL`,
      [owner]
    );
  }

  async list(owner: string): Promise<Array<SystemProfile & { updatedAt?: string }>> {
    const result = await this.db.query(
      `SELECT id,title,revision,config,updated_at AS "updatedAt" FROM hunter_systems
       WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at,id`,
      [owner]
    );
    return result.rows as Array<SystemProfile & { updatedAt?: string }>;
  }

  async get(owner: string, id: string): Promise<(SystemProfile & { updatedAt?: string }) | undefined> {
    const result = await this.db.query(
      `SELECT id,title,revision,config,updated_at AS "updatedAt" FROM hunter_systems
       WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL`,
      [owner, id]
    );
    return result.rows[0] as (SystemProfile & { updatedAt?: string }) | undefined;
  }

  async create(owner: string, profile: SystemProfile): Promise<(SystemProfile & { updatedAt?: string }) | undefined> {
    const result = await this.db.query(
      `INSERT INTO hunter_systems (owner_id,id,title,revision,config) VALUES ($1,$2,$3,1,$4)
       ON CONFLICT (owner_id,id) DO NOTHING RETURNING id,title,revision,config,updated_at AS "updatedAt"`,
      [owner, profile.id, profile.title, profile.config]
    );
    return result.rows[0] as (SystemProfile & { updatedAt?: string }) | undefined;
  }

  async update(
    owner: string,
    id: string,
    revision: number,
    profile: SystemProfile
  ): Promise<(SystemProfile & { updatedAt?: string }) | undefined> {
    const result = await this.db.query(
      `UPDATE hunter_systems SET title=$4,config=$5,revision=revision+1,updated_at=now()
       WHERE owner_id=$1 AND id=$2 AND revision=$3 AND deleted_at IS NULL RETURNING id,title,revision,config,updated_at AS "updatedAt"`,
      [owner, id, revision, profile.title, profile.config]
    );
    return result.rows[0] as (SystemProfile & { updatedAt?: string }) | undefined;
  }

  async remove(owner: string, id: string, revision: number): Promise<boolean | 'used'> {
    const result = await this.db.query(
      `UPDATE hunter_systems g SET deleted_at=now(),updated_at=now()
       WHERE g.owner_id=$1 AND g.id=$2 AND g.revision=$3 AND g.deleted_at IS NULL AND NOT EXISTS (
         SELECT 1 FROM hunter_sheets s WHERE s.owner_id=$1 AND s.deleted_at IS NULL AND
         COALESCE(s.system_id,s.document->'character'->>'systemId',s.document->'character'->'skillTables'->>'activeId','dnd5e')=$2
       ) RETURNING g.id`,
      [owner, id, revision]
    );
    if (result.rowCount) return true;
    const used = await this.db.query(
      `SELECT 1 FROM hunter_sheets WHERE owner_id=$1 AND deleted_at IS NULL AND
       COALESCE(system_id,document->'character'->>'systemId',document->'character'->'skillTables'->>'activeId','dnd5e')=$2 LIMIT 1`,
      [owner, id]
    );
    if (used.rowCount) return 'used';
    return false;
  }
}
