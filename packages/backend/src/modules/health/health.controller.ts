import { Controller, Get, Inject } from '@nestjs/common';
import type pg from 'pg';
import { PG_POOL } from '../../shared/domain/ports.js';

@Controller('healthz')
export class HealthController {
  constructor(@Inject(PG_POOL) private readonly db: pg.Pool) {}

  @Get()
  async check(): Promise<{ ok: true }> {
    await this.db.query('SELECT 1');
    return { ok: true };
  }
}
