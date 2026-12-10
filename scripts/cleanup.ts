import { createPool } from '@cheets/backend';

if (!process.env.DATABASE_URL) throw new Error('Configure DATABASE_URL no ambiente privado.');
const db = createPool(process.env.DATABASE_URL);
try {
  for (const table of ['hunter_sessions', 'hunter_auth_flows', 'hunter_rate_limits']) {
    await db.query(`DELETE FROM ${table} WHERE expires_at < now()`);
  }
  console.log('Registros operacionais expirados removidos.');
} finally {
  await db.end();
}
