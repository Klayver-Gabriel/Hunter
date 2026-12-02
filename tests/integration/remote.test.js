import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { createPool, createPostgresAuth, createPostgresSheets, createPostgresSystems, createPostgresCampaigns, createPostgresThemes, createPostgresLimiter } from '../../server/infrastructure/postgres.js';
import { createPostgresEvents } from '../../server/infrastructure/events.js';
import { hash, fingerprint, normalizeDocument } from '../../server/infrastructure/documents.js';
import { createSheets } from '../../server/application/sheets.js';
import { createSystems } from '../../server/application/systems.js';
import { createCampaigns } from '../../server/application/campaigns.js';
import { createThemes } from '../../server/application/themes.js';
import { createDefaultTheme } from '../../src/domain/themeSchema.js';
import { createDefaultSystems } from '../../src/domain/gameSystems.js';
import { createHandler } from '../../server/http/handler.js';
import { emptyDocument } from '../../src/application/remoteSession.js';

// TEST_DATABASE_URL identifies the local database used for disposable test schemas.
const url = process.env.TEST_DATABASE_URL;
if (!url) {
  test('remote persistence integration requires TEST_DATABASE_URL', { skip: true }, () => {});
} else {
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) || !new URL(url).pathname.endsWith('_test')) throw Error('TEST_DATABASE_URL deve apontar para banco local com nome terminado em _test.');
const db = createPool(url), schema = `hunter_test_${randomUUID().replaceAll('-', '')}`;
let auth, sheets, systems, campaigns, themes, events, systemRepository, limiter, server, origin, userA, userB, sessionA, sessionB, isolated;
const csrf = 'test-csrf', name = () => randomBytes(32).toString('base64url');
before(async () => {
  await db.query(`CREATE SCHEMA ${schema}`);
  await db.end();
  const pg = await import('pg');
  isolated = new pg.default.Pool({ connectionString: url, max: 10, options: `-c search_path=${schema}` });
  assert.equal((await isolated.query('SELECT current_schema() AS schema')).rows[0].schema, schema);
  await isolated.query(await readFile(new URL('../../server/migrations/001_remote.sql', import.meta.url), 'utf8'));
  await isolated.query(await readFile(new URL('../../server/migrations/002_systems.sql', import.meta.url), 'utf8'));
  await isolated.query(await readFile(new URL('../../server/migrations/003_campaigns.sql', import.meta.url), 'utf8'));
  await isolated.query(await readFile(new URL('../../server/migrations/004_themes.sql', import.meta.url), 'utf8'));
  auth = createPostgresAuth(isolated); limiter = createPostgresLimiter(isolated);
  systemRepository = createPostgresSystems(isolated);
  campaigns = createCampaigns({ repository: createPostgresCampaigns(isolated), newId: randomUUID, hash });
  themes = createThemes({ repository: createPostgresThemes(isolated) });
  events = createPostgresEvents(isolated); await events.start();
  sheets = createSheets({ repository: createPostgresSheets(isolated), normalize: normalizeDocument, fingerprint, newId: randomUUID,
    systemExists: async (owner, id) => Boolean(await systemRepository.get(owner, id)) });
  systems = createSystems({ repository: systemRepository, newId: randomUUID });
  sessionA = name(); sessionB = name();
  userA = await auth.createSession(hash(sessionA), csrf, { issuer: 'https://accounts.google.com', subject: 'a', name: 'A' }, 3600);
  userB = await auth.createSession(hash(sessionB), csrf, { issuer: 'https://accounts.google.com', subject: 'b', name: 'B' }, 3600);
  await systemRepository.seed(userA.id, createDefaultSystems());
  await systemRepository.seed(userB.id, createDefaultSystems());
  server = http.createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  const config = { secure: false, publicUrl: origin, callbackUrl: `${origin}/auth/google/callback`, sessionSeconds: 3600,
    trustedProxies: [], bodyLimit: 1048576, limits: { authStart: 20, authCallback: 40, read: 300, save: 120, mutation: 30 } };
  const identity = {
    async start() { return { url: 'https://accounts.google.com/test', state: 'state', nonce: 'nonce', verifier: 'verifier' }; },
    async finish(url, flow) { assert.equal(flow.state, 'state'); assert.equal(url.origin, origin); return { issuer: 'https://accounts.google.com', subject: 'oidc-test', name: 'Google Test' }; }
  };
  server.on('request', createHandler({ config, sheets, systems, campaigns, themes, events, auth, limiter, identity, hash, health: () => isolated.query('SELECT 1'), logger: { error() {} } }));
});
after(async () => {
  if (events) await events.close();
  if (server) await new Promise(resolve => server.close(resolve));
  if (isolated) { await isolated.query(`DROP SCHEMA ${schema} CASCADE`); await isolated.end(); }
});
async function request(path, { method = 'GET', body, token = sessionA, owner = userA?.id, headers = {} } = {}) {
  const response = await fetch(origin + path, { method, redirect: 'manual', headers: {
    Cookie: `hunter_session=${token}`, 'X-Account-ID': owner || '', Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, ...headers
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return response;
}
const creation = document => ({ document: document || emptyDocument(), key: randomUUID() });
test('anonymous/invalid/expired sessions cannot access private data', async () => {
  assert.equal((await request('/api/sheets', { token: '' })).status, 401);
  assert.equal((await request('/api/sheets', { token: name() })).status, 401);
  const expired = name(); await auth.createSession(hash(expired), csrf, { issuer: 'test', subject: 'expired', name: 'Expired' }, -1);
  assert.equal((await request('/api/sheets', { token: expired })).status, 401);
  const session = await (await request('/api/session')).json(); assert.equal(session.user.id, userA.id); assert.equal(session.token, undefined);
});
test('create/list/open/update/delete enforce owner for every manipulated ID', async () => {
  const input = creation(); input.document.character.info.name = '<img onerror=alert(1)>';
  const result = await request('/api/sheets', { method: 'POST', body: input }); assert.equal(result.status, 201);
  const sheet = await result.json(), path = `/api/sheets/${sheet.id}`;
  const b = { token: sessionB, owner: userB.id };
  assert.equal((await request(path, b)).status, 404);
  assert.equal((await request(path, { ...b, method: 'PUT', body: { document: input.document, revision: 1, mutation: randomUUID() } })).status, 404);
  assert.equal((await request(path, { ...b, method: 'DELETE', body: { revision: 1, mutation: randomUUID() } })).status, 404);
  assert.equal((await (await request('/api/sheets', b)).json()).sheets.length, 0);
  const changed = structuredClone(input.document); changed.character.info.name = 'Atualizada';
  const updated = await request(path, { method: 'PUT', body: { document: changed, revision: 1, mutation: randomUUID() } });
  assert.equal(updated.status, 200); assert.equal((await updated.json()).revision, 2);
  assert.equal((await (await request(path)).json()).document.character.info.name, 'Atualizada');
  assert.equal((await request(path, { method: 'DELETE', body: { revision: 2, mutation: randomUUID() } })).status, 200);
  assert.equal((await request(path)).status, 404);
  assert.equal((await isolated.query('SELECT document,deleted_at FROM hunter_sheets WHERE id=$1', [sheet.id])).rows[0].document.character.info.name, 'Atualizada');
});
test('campaigns share complete mixed-system sheets with members and grant editing only to the master', async () => {
  const sheetAResponse = await request('/api/sheets', { method: 'POST', body: creation() });
  assert.equal(sheetAResponse.status, 201);
  const sheetA = await sheetAResponse.json();
  const campaign1 = await (await request('/api/campaigns', { method: 'POST', body: { title: 'O eclipse' } })).json();
  const campaign2 = await (await request('/api/campaigns', { method: 'POST', body: { title: 'As ruínas' } })).json();
  const b = { token: sessionB, owner: userB.id };

  const defaults = (await (await request('/api/systems', b)).json()).systems;
  const customSystemResponse = await request('/api/systems', { ...b, method: 'POST', body: { title: 'Sistema de B', config: defaults[0].config } });
  assert.equal(customSystemResponse.status, 201);
  const customSystem = await customSystemResponse.json();
  const sheetBResponse = await request('/api/sheets', { ...b, method: 'POST', body: creation(emptyDocument(customSystem.id, customSystem)) });
  assert.equal(sheetBResponse.status, 201);
  const sheetB = await sheetBResponse.json();

  const request1 = await request(`/api/campaign-invites/${campaign1.invite}/request`, { ...b, method: 'POST', body: {} });
  assert.equal(request1.status, 200);
  assert.equal((await request(`/api/sheets/${sheetA.id}`, b)).status, 404);
  const pending1 = await (await request(`/api/campaigns/${campaign1.id}`)).json();
  assert.equal(pending1.joinRequests.length, 1);
  assert.equal((await request(`/api/campaigns/${campaign1.id}/requests/${pending1.joinRequests[0].id}`, { method: 'POST', body: { decision: 'approve' } })).status, 200);
  assert.equal((await request(`/api/campaigns/${campaign1.id}/characters/${sheetA.id}`, { method: 'POST', body: {} })).status, 200);
  assert.equal((await request(`/api/campaigns/${campaign1.id}/characters/${sheetB.id}`, { ...b, method: 'POST', body: {} })).status, 200);

  const request2 = await request(`/api/campaign-invites/${campaign2.invite}/request`, { ...b, method: 'POST', body: {} });
  assert.equal(request2.status, 200);
  const pending2 = await (await request(`/api/campaigns/${campaign2.id}`)).json();
  assert.equal((await request(`/api/campaigns/${campaign2.id}/requests/${pending2.joinRequests[0].id}`, { method: 'POST', body: { decision: 'approve' } })).status, 200);
  assert.equal((await request(`/api/campaigns/${campaign2.id}/characters/${sheetB.id}`, { ...b, method: 'POST', body: {} })).status, 200);
  const memberships = await (await request('/api/campaigns', b)).json();
  assert.equal(memberships.campaigns.length, 2);
  assert.equal(memberships.links.filter(link => link.sheetId === sheetB.id).length, 2);

  const sharedSheetResponse = await request(`/api/sheets/${sheetA.id}`, b);
  assert.equal(sharedSheetResponse.status, 200);
  const sharedSheet = await sharedSheetResponse.json();
  assert.equal(sharedSheet.canEdit, false);
  assert.equal(sharedSheet.document.character.info.name, sheetA.title);
  assert.ok(sharedSheet.systemProfile.config.skills.length > 0);
  assert.equal((await request(`/api/sheets/${sheetA.id}`, { ...b, method: 'PUT', body: { document: sharedSheet.document, revision: sharedSheet.revision, mutation: randomUUID() } })).status, 404);

  const managerSheet = await (await request(`/api/sheets/${sheetB.id}`)).json();
  assert.equal(managerSheet.canEdit, true);
  assert.equal(managerSheet.ownerId, userB.id);
  assert.equal(managerSheet.systemProfile.id, customSystem.id);
  const managerStream = await request('/api/events');
  assert.equal(managerStream.status, 200);
  const reader = managerStream.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: sync/);
  const changed = structuredClone(managerSheet.document);
  changed.character.info.name = 'Alterada pelo mestre';
  const updated = await request(`/api/sheets/${sheetB.id}`, { method: 'PUT', body: { document: changed, revision: managerSheet.revision, mutation: randomUUID() } });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).canEdit, true);
  const event = await Promise.race([reader.read(), new Promise((_, reject) => setTimeout(() => reject(Error('Evento SSE não chegou')), 1500))]);
  assert.match(new TextDecoder().decode(event.value), /sheet\.updated/);
  await reader.cancel();
  assert.equal((await (await request(`/api/sheets/${sheetB.id}`, b)).json()).document.character.info.name, 'Alterada pelo mestre');
  assert.equal((await request(`/api/sheets/${sheetB.id}`, { method: 'DELETE', body: { revision: 2, mutation: randomUUID() } })).status, 404);

  assert.equal((await request(`/api/campaigns/${campaign1.id}/members/${userB.id}`, { method: 'DELETE', body: {} })).status, 200);
  assert.equal((await request(`/api/sheets/${sheetA.id}`, b)).status, 404);
  assert.equal((await request(`/api/sheets/${sheetB.id}`, b)).status, 200);
  assert.equal((await request(`/api/sheets/${sheetB.id}`, { method: 'DELETE', body: { revision: 2, mutation: randomUUID() } })).status, 200);
  assert.equal((await request(`/api/sheets/${sheetB.id}`)).status, 404);
  assert.equal((await request(`/api/campaigns/${campaign2.id}`)).status, 200);
  assert.equal((await request(`/api/campaigns/${campaign2.id}`, { ...b, method: 'DELETE', body: {} })).status, 404);
  assert.equal((await request(`/api/campaigns/${campaign2.id}`, { method: 'DELETE', body: {} })).status, 200);
  assert.equal((await request(`/api/campaigns/${campaign1.id}`, { method: 'DELETE', body: {} })).status, 200);
});
test('atomic concurrent updates detect conflicts and retry of a lost response is idempotent', async () => {
  const sheet = await sheets.create(userA.id, creation());
  const a = structuredClone(sheet.document), b = structuredClone(sheet.document); a.character.info.name = 'One'; b.character.info.name = 'Two';
  const inputs = [{ document: a, revision: 1, mutation: randomUUID() }, { document: b, revision: 1, mutation: randomUUID() }];
  const results = await Promise.allSettled(inputs.map(input => sheets.update(userA.id, sheet.id, input)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'conflict');
  const winner = results.findIndex(result => result.status === 'fulfilled');
  const replay = await sheets.update(userA.id, sheet.id, inputs[winner]); assert.equal(replay.revision, 2);
  const noChange = await sheets.update(userA.id, sheet.id, { document: replay.document, revision: 2, mutation: randomUUID() }); assert.equal(noChange.revision, 2);
  await sheets.update(userA.id, sheet.id, { document: { ...replay.document, character: { ...replay.document.character, info: { ...replay.document.character.info, name: 'Third' } } }, revision: 2, mutation: randomUUID() });
  await assert.rejects(sheets.update(userA.id, sheet.id, inputs[winner]), { code: 'conflict' });
});
test('creation/import retry never duplicates and rejects a reused key with different content', async () => {
  const input = creation(); input.document.character.extension = { custom: ['preserved'] };
  const results = await Promise.all([sheets.create(userA.id, input), sheets.create(userA.id, input)]);
  assert.equal(results[0].id, results[1].id); assert.deepEqual(results[0].document.character.extension, { custom: ['preserved'] });
  const wrong = structuredClone(input); wrong.document.character.info.name = 'different';
  await assert.rejects(sheets.create(userA.id, wrong), { code: 'conflict' });
  const legacy = { document: { info: { name: 'Antiga' }, attributes: { for: 12 } }, key: randomUUID() };
  assert.equal((await sheets.create(userA.id, legacy)).id, (await sheets.create(userA.id, legacy)).id);
});
test('system profiles are account-scoped and linked systems cannot be removed', async () => {
  const defaults = await (await request('/api/systems')).json();
  assert.deepEqual(defaults.systems.map(system => system.id), ['dnd5e', 'tormenta20']);
  const createdResponse = await request('/api/systems', { method: 'POST', body: { title: 'Campanha própria', config: defaults.systems[0].config } });
  assert.equal(createdResponse.status, 201);
  const profile = await createdResponse.json();
  assert.match(profile.id, /^sys_/);

  const foreignDocument = emptyDocument(profile.id, profile);
  const b = { token: sessionB, owner: userB.id };
  const rejected = await request('/api/sheets', { ...b, method: 'POST', body: creation(foreignDocument) });
  assert.equal(rejected.status, 400);
  assert.equal((await request(`/api/systems/${profile.id}`, b)).status, 404);

  const made = await request('/api/sheets', { method: 'POST', body: creation(foreignDocument) });
  assert.equal(made.status, 201);
  const sheet = await made.json();
  assert.equal((await request(`/api/systems/${profile.id}`, { method: 'DELETE', body: { revision: 1 } })).status, 409);
  assert.equal((await request('/api/systems/dnd5e', { method: 'DELETE', body: { revision: 1 } })).status, 409);
  await request(`/api/sheets/${sheet.id}`, { method: 'DELETE', body: { revision: 1, mutation: randomUUID() } });
  assert.equal((await request(`/api/systems/${profile.id}`, { method: 'DELETE', body: { revision: 1 } })).status, 200);
  assert.equal((await request(`/api/systems/${profile.id}`)).status, 404);
});
test('CSRF, account change, JSON size and schema validation reject unsafe writes', async () => {
  const body = creation();
  assert.equal((await request('/api/sheets', { method: 'POST', body, headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await request('/api/sheets', { method: 'POST', body, headers: { 'X-CSRF-Token': 'wrong' } })).status, 403);
  assert.equal((await request('/api/sheets', { method: 'POST', body, owner: userB.id })).status, 409);
  assert.equal((await request('/api/sheets', { method: 'POST', body: { key: randomUUID(), document: { formatVersion: 99 } } })).status, 400);
  assert.equal((await request('/api/sheets', { method: 'POST', body: { ...body, huge: 'a'.repeat(1050000) } })).status, 413);
});
test('auth flow is single use, rotates session, issues HttpOnly cookie and logout revokes it', async () => {
  const start = await request('/auth/google'); assert.equal(start.status, 303);
  const flow = start.headers.get('set-cookie').match(/hunter_flow=([^;]+)/)[1];
  assert.match(start.headers.get('set-cookie'), /HttpOnly/);
  const callback = await request('/auth/google/callback?code=fake&state=state', { headers: { Cookie: `hunter_flow=${flow}` } });
  assert.equal(callback.status, 303); assert.equal(callback.headers.get('location'), '/?auth=complete');
  const token = callback.headers.get('set-cookie').match(/hunter_session=([^;]+)/)[1];
  assert.match(callback.headers.get('set-cookie'), /HttpOnly/); assert.match(callback.headers.get('set-cookie'), /SameSite=Lax/);
  const repeated = await request('/auth/google/callback?code=fake&state=state', { headers: { Cookie: `hunter_flow=${flow}` } });
  assert.equal(repeated.status, 303); assert.equal(repeated.headers.get('location'), '/?auth=error');
  const current = await (await request('/api/session', { token })).json();
  assert.equal((await request('/api/logout', { method: 'POST', body: {}, token, owner: current.user.id, headers: { 'X-CSRF-Token': current.csrf } })).status, 200);
  assert.equal((await request('/api/sheets', { token, owner: current.user.id })).status, 401);
});
test('distributed rate limiting shares atomic budgets across independent adapters', async () => {
  const other = createPostgresLimiter(isolated), key = randomUUID();
  const results = await Promise.all(Array.from({ length: 20 }, (_, index) => (index % 2 ? limiter : other).consume(key, 7, 60)));
  assert.equal(results.filter(result => result.allowed).length, 7); assert.ok(results.every(result => result.retryAfter >= 1));
  const readKey = hash(`read:${userB.id}`); await isolated.query("INSERT INTO hunter_rate_limits VALUES ($1,300,now()+interval '1 minute') ON CONFLICT (key) DO UPDATE SET count=300, expires_at=EXCLUDED.expires_at", [readKey]);
  const limited = await request('/api/sheets', { token: sessionB, owner: userB.id, headers: { 'X-Forwarded-For': '1.2.3.4' } });
  assert.equal(limited.status, 429); assert.ok(Number(limited.headers.get('retry-after')) > 0);
});
test('storage failure is not success; static routes never expose server/configuration files', async () => {
  for (const path of ['/server/config.js', '/scripts/migrate.js', '/package.json', '/.env', '/node_modules/pg/package.json']) assert.equal((await request(path)).status, 404);
  assert.equal((await request('/healthz')).status, 200);
  const failing = createSheets({ repository: { create() { throw Error('storage offline'); } }, normalize: normalizeDocument, fingerprint, newId: randomUUID });
  await assert.rejects(failing.create(userA.id, creation()), /storage offline/);
  const original = sheets.create;
  try {
    sheets.create = failing.create;
    assert.equal((await request('/api/sheets', { method: 'POST', body: creation() })).status, 503);
  } finally { sheets.create = original; }
});
test('temas personalizados persistem no Postgres e links compartilhados permitem leitura pública e revogação', async () => {
  const custom = createDefaultTheme({ id: 'pg_theme_1', name: 'Tema Remoto', origin: 'custom' });
  const saved = await request('/api/themes/pg_theme_1', { method: 'PUT', body: custom });
  assert.equal(saved.status, 200);
  const prefs = await request('/api/themes/preferences', { method: 'PUT', body: { defaultThemeId: 'pg_theme_1', sheetThemes: {} } });
  assert.equal(prefs.status, 200);
  const listed = await (await request('/api/themes')).json();
  assert.equal(listed.defaultThemeId, 'pg_theme_1');
  assert.equal(listed.themes.some(t => t.id === 'pg_theme_1'), true);

  const shareRes = await request('/api/themes/share', { method: 'POST', body: { themeId: 'pg_theme_1', title: 'Tema Público', description: 'Compartilhado', theme: custom } });
  assert.equal(shareRes.status, 201);
  const { shareId } = await shareRes.json();

  const publicFetch = await fetch(`${origin}/api/shared-themes/${shareId}`);
  assert.equal(publicFetch.status, 200);
  const publicData = await publicFetch.json();
  assert.equal(publicData.title, 'Tema Público');

  assert.equal((await request(`/api/themes/share/${shareId}`, { method: 'DELETE', body: {}, token: sessionB, owner: userB.id })).status, 404);
  assert.equal((await request(`/api/themes/share/${shareId}`, { method: 'DELETE', body: {} })).status, 200);
  assert.equal((await fetch(`${origin}/api/shared-themes/${shareId}`)).status, 404);
});
}
