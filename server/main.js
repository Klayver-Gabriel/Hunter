import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { readConfig } from './config.js';
import { createPool, createPostgresAuth, createPostgresSheets, createPostgresSystems, createPostgresCampaigns, createPostgresThemes, createPostgresLimiter } from './infrastructure/postgres.js';
import { createPostgresEvents } from './infrastructure/events.js';
import { createGoogleIdentity } from './infrastructure/google.js';
import { hash, normalizeDocument, fingerprint } from './infrastructure/documents.js';
import { createSheets } from './application/sheets.js';
import { createSystems } from './application/systems.js';
import { createCampaigns } from './application/campaigns.js';
import { createThemes } from './application/themes.js';
import { createHandler } from './http/handler.js';

const config = readConfig(), db = createPool(config.databaseUrl);
await db.query('SELECT 1');
const identity = await createGoogleIdentity(config);
const events = createPostgresEvents(db); await events.start();
const sheetRepository = createPostgresSheets(db, { publishSheet: events.publishSheet }), systemRepository = createPostgresSystems(db);
const campaignRepository = createPostgresCampaigns(db);
const themeRepository = createPostgresThemes(db);
const systems = createSystems({ repository: systemRepository, newId: randomUUID });
const campaigns = createCampaigns({ repository: campaignRepository, newId: randomUUID, hash });
const themes = createThemes({ repository: themeRepository });
const handler = createHandler({ config, identity, auth: createPostgresAuth(db), limiter: createPostgresLimiter(db),
  sheets: createSheets({ repository: sheetRepository, normalize: normalizeDocument, fingerprint, newId: randomUUID,
    systemExists: async (owner, id) => Boolean(await systemRepository.get(owner, id)) }),
  systems, campaigns, themes, events,
  hash, health: () => db.query('SELECT 1') });
const server = http.createServer(handler);
server.requestTimeout = 15000; server.headersTimeout = 10000; server.timeout = 20000; server.keepAliveTimeout = 5000;
server.listen(config.port, config.host, () => console.log(`Hunter pronto em ${config.publicUrl}`));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => events.close().then(() => db.end()).then(() => process.exit(0))));
