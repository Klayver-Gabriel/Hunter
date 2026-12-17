import { readFile } from 'node:fs/promises';
import { createDefaultSystems } from '@cheets/core';
import { createPool, PostgresSystemsRepository } from '@cheets/backend';

if (!process.env.DATABASE_URL) throw new Error('Configure DATABASE_URL no ambiente privado.');
const db = createPool(process.env.DATABASE_URL);
try {
  for (const migration of ['001_remote.sql', '002_systems.sql', '003_campaigns.sql', '004_themes.sql', '005_sheet_sharing.sql']) {
    const sql = await readFile(
      new URL(`../packages/backend/migrations/${migration}`, import.meta.url),
      'utf8'
    );
    await db.query(sql);
  }
  const systems = new PostgresSystemsRepository(db);
  const users = await db.query('SELECT id FROM hunter_users');
  for (const user of users.rows as Array<{ id: string }>) {
    await systems.seed(user.id, createDefaultSystems());
  }
  console.log('Migração aditiva concluída.');
} finally {
  await db.end();
}
