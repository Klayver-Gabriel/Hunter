import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { createDefaultSystems } from '@cheets/core';
import { configureRuntimeRole, PostgresSystemsRepository } from '@cheets/backend';

if (!process.env.DATABASE_URL || !process.env.RUNTIME_DATABASE_PASSWORD) {
  throw new Error('Configure DATABASE_URL e RUNTIME_DATABASE_PASSWORD.');
}
const db = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
  statement_timeout: 30000
});
try {
  await db.connect();
  await db.query('SELECT pg_advisory_lock(184923117)');
  for (const migration of ['001_remote.sql', '002_systems.sql', '003_campaigns.sql', '004_themes.sql', '005_sheet_sharing.sql']) {
    const sql = await readFile(
      new URL(`../packages/backend/migrations/${migration}`, import.meta.url),
      'utf8'
    );
    await db.query(sql);
  }
  const systems = new PostgresSystemsRepository(db as unknown as pg.Pool);
  const users = await db.query('SELECT id FROM hunter_users');
  for (const user of users.rows as Array<{ id: string }>) {
    await systems.seed(user.id, createDefaultSystems());
  }
  await configureRuntimeRole(db, process.env.RUNTIME_DATABASE_PASSWORD);
  console.log('Migração concluída. Usuário de execução configurado.');
} catch (error) {
  const err = error as { code?: string };
  console.error('Falha na migração Docker.', { code: err?.code || 'migration_failed' });
  process.exitCode = 1;
} finally {
  await db.end();
}
