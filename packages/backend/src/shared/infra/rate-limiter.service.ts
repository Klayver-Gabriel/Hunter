import { Inject, Injectable } from '@nestjs/common';
import type pg from 'pg';
import { PG_POOL, type RateLimiterPort, type RateLimitResult } from '../domain/ports.js';

@Injectable()
export class PostgresRateLimiter implements RateLimiterPort {
  constructor(@Inject(PG_POOL) private readonly db: pg.Pool) {}

  async consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const row = (
      await this.db.query(
        `INSERT INTO hunter_rate_limits (key,count,expires_at) VALUES ($1,1,now()+$2*interval '1 second')
      ON CONFLICT (key) DO UPDATE SET count=CASE WHEN hunter_rate_limits.expires_at<=now() THEN 1 ELSE hunter_rate_limits.count+1 END,
      expires_at=CASE WHEN hunter_rate_limits.expires_at<=now() THEN EXCLUDED.expires_at ELSE hunter_rate_limits.expires_at END
      RETURNING count, GREATEST(1,ceil(extract(epoch FROM expires_at-now()))) AS retry`,
        [key, windowSeconds]
      )
    ).rows[0] as { count: number; retry: string | number };
    return { allowed: Number(row.count) <= limit, retryAfter: Number(row.retry) };
  }
}
