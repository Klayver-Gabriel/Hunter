import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { DynamicModule, INestApplication, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { APP_FILTER, NestFactory } from '@nestjs/core';
import type { ServerResponse } from 'node:http';
import pg from 'pg';
import { afterAll, beforeAll, describe, test } from 'vitest';
import {
  createDefaultSystems,
  createDefaultTheme,
  emptyDocument,
  type SystemProfile,
  type ThemeDefinition
} from '@cheets/core';
import {
  AppExceptionFilter,
  AppModule,
  AuthModule,
  buildSheetLatestSnapshotKey,
  buildSheetSnapshotKey,
  CoreInfraModule,
  createPool,
  hash,
  MemoryObjectStorageAdapter,
  MemoryTaskQueueAdapter,
  PostgresAuthRepository,
  PostgresRateLimiter,
  PostgresSystemsRepository,
  readConfig,
  SecurityMiddleware,
  serveStaticAsset,
  SHEET_REPOSITORY_PORT,
  SheetsController,
  SheetsService,
  StructuredLoggerService,
  SYSTEM_REPOSITORY_PORT,
  SystemsController,
  SystemsService,
  THEME_REPOSITORY_PORT,
  ThemesController,
  ThemesService,
  WorkerModule,
  type AuthRepositoryPort,
  type IdentityFlow,
  type IdentityProviderPort,
  type RequestWithSession,
  type SheetRecord,
  type SheetRepositoryPort,
  type SystemRepositoryPort,
  type ThemeRepositoryPort
} from '@cheets/backend';

class InMemoryHttpTestModule implements NestModule {
  static forRoot(params: {
    config: ReturnType<typeof readConfig>;
    pool: pg.Pool;
    logger: StructuredLoggerService;
    queue: MemoryTaskQueueAdapter;
    storage: MemoryObjectStorageAdapter;
    rateLimiter: { consume(): Promise<{ allowed: boolean; retryAfter: number }> };
    authRepo: AuthRepositoryPort;
    identity: IdentityProviderPort;
    sheetRepo: SheetRepositoryPort;
    systemRepo: SystemRepositoryPort;
    themeRepo: ThemeRepositoryPort;
  }): DynamicModule {
    return {
      module: InMemoryHttpTestModule,
      imports: [
        CoreInfraModule.forRoot({
          config: params.config,
          pool: params.pool,
          logger: params.logger,
          queue: params.queue,
          storage: params.storage,
          rateLimiter: params.rateLimiter
        }),
        AuthModule.forRoot({ authRepository: params.authRepo, identity: params.identity })
      ],
      controllers: [SheetsController, SystemsController, ThemesController],
      providers: [
        { provide: SHEET_REPOSITORY_PORT, useValue: params.sheetRepo },
        { provide: SYSTEM_REPOSITORY_PORT, useValue: params.systemRepo },
        { provide: THEME_REPOSITORY_PORT, useValue: params.themeRepo },
        SheetsService,
        SystemsService,
        ThemesService,
        SecurityMiddleware,
        { provide: APP_FILTER, useClass: AppExceptionFilter }
      ]
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(SecurityMiddleware).forRoutes('*');
    consumer
      .apply((req: RequestWithSession, res: ServerResponse, next: (err?: unknown) => void) => {
        const pathname = ((req.originalUrl || req.url || '/').split('?')[0]) || '/';
        if (pathname.startsWith('/api/') || pathname.startsWith('/auth/') || pathname === '/healthz') {
          next();
          return;
        }
        void serveStaticAsset(req, res, `${process.cwd()}/packages/web/dist`, pathname)
          .then(served => {
            if (!served) next();
          })
          .catch(next);
      })
      .forRoutes('*');
  }
}

// ============================================================================
// Suite 1: Unconditional NestJS HTTP + Separate Worker + Queue + Storage flow
// ============================================================================

describe('NestJS HTTP API + Standalone Worker + Queue + ObjectStorage integration', () => {
  const OWNER_A = '11111111-1111-4111-8111-111111111111';
  const OWNER_B = '22222222-2222-4222-8222-222222222222';
  const TOKEN_A = randomBytes(32).toString('base64url');
  const TOKEN_B = randomBytes(32).toString('base64url');
  const CSRF = 'csrf-integration-token';

  let httpApp: INestApplication;
  let workerApp: Awaited<ReturnType<typeof NestFactory.createApplicationContext>>;
  let origin = '';
  let queue: MemoryTaskQueueAdapter;
  let storage: MemoryObjectStorageAdapter;

  async function apiFetch(
    path: string,
    opts: {
      method?: string;
      body?: unknown;
      token?: string;
      owner?: string;
      headers?: Record<string, string>;
    } = {}
  ) {
    const { method = 'GET', body, token = TOKEN_A, owner = OWNER_A, headers = {} } = opts;
    return fetch(`${origin}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        ...(token ? { Cookie: `hunter_session=${token}` } : {}),
        'X-Account-ID': owner,
        Origin: origin,
        'Content-Type': 'application/json',
        'X-CSRF-Token': CSRF,
        ...headers
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
  }

  beforeAll(async () => {
    const logger = new StructuredLoggerService(() => {});
    queue = new MemoryTaskQueueAdapter({ defaultBackoffMs: 5, logger });
    storage = new MemoryObjectStorageAdapter();

    const sessions = new Map<string, { id: string; name: string; csrf: string }>([
      [hash(TOKEN_A), { id: OWNER_A, name: 'A', csrf: CSRF }],
      [hash(TOKEN_B), { id: OWNER_B, name: 'B', csrf: CSRF }]
    ]);
    const flows = new Map<string, IdentityFlow>();
    const authRepo: AuthRepositoryPort = {
      async saveFlow(id, flow) {
        flows.set(id, flow);
      },
      async consumeFlow(id) {
        const found = flows.get(id) ?? null;
        flows.delete(id);
        return found;
      },
      async createSession(tokenHash, csrf, identity) {
        const user = { id: OWNER_A, name: identity.name };
        sessions.set(tokenHash, { ...user, csrf });
        return user;
      },
      async getSession(tokenHash) {
        return sessions.get(tokenHash);
      },
      async deleteSession(tokenHash) {
        sessions.delete(tokenHash);
      }
    };

    const sheetsMap = new Map<string, SheetRecord>();
    const sheetRepo: SheetRepositoryPort = {
      async list(owner) {
        return [...sheetsMap.values()].filter(s => s.ownerId === owner);
      },
      async get(owner, id) {
        const found = sheetsMap.get(id);
        return found && found.ownerId === owner ? found : null;
      },
      async create(owner, entry) {
        const record: SheetRecord = {
          id: entry.id,
          ownerId: owner,
          title: entry.title,
          system: entry.system,
          revision: 1,
          fingerprint: entry.fingerprint,
          updatedAt: new Date().toISOString(),
          document: entry.document,
          hasPortrait: false,
          canEdit: true
        };
        sheetsMap.set(record.id, record);
        return record;
      },
      async update(owner, id, entry) {
        const existing = sheetsMap.get(id);
        if (!existing || existing.ownerId !== owner || existing.revision !== entry.revision) return null;
        const updated: SheetRecord = {
          ...existing,
          title: entry.title,
          system: entry.system,
          revision: existing.revision + 1,
          fingerprint: entry.fingerprint,
          updatedAt: new Date().toISOString(),
          document: entry.document,
          canEdit: true
        };
        sheetsMap.set(id, updated);
        return updated;
      },
      async remove(owner, id, revision) {
        const existing = sheetsMap.get(id);
        if (!existing || existing.ownerId !== owner || existing.revision !== revision) return false;
        sheetsMap.delete(id);
        return true;
      },
      async portrait() {
        return null;
      }
    };

    const defaults = createDefaultSystems();
    const systemRepo: SystemRepositoryPort = {
      async seed() {},
      async list() {
        return defaults;
      },
      async get(_owner, id): Promise<SystemProfile | null> {
        return defaults.find(s => s.id === id) ?? null;
      },
      async create(_owner, profile) {
        return profile;
      },
      async update(_owner, _id, _rev, profile) {
        return profile;
      },
      async remove() {
        return true;
      }
    };

    const themesStore = new Map<string, Map<string, ThemeDefinition>>();
    const prefsStore = new Map<string, { defaultThemeId: string; sheetThemes: Record<string, string> }>();
    const sharesStore = new Map<
      string,
      {
        shareId: string;
        themeId: string | null;
        title: string;
        description: string;
        theme: ThemeDefinition;
        ownerId: string;
        authorName: string;
        createdAt: string;
        revoked: boolean;
      }
    >();
    const themeRepo: ThemeRepositoryPort = {
      async list(owner) {
        return {
          themes: [...(themesStore.get(owner)?.values() ?? [])],
          defaultThemeId: prefsStore.get(owner)?.defaultThemeId ?? 'preset_codex',
          sheetThemes: prefsStore.get(owner)?.sheetThemes ?? {}
        };
      },
      async save(owner, theme) {
        if (!themesStore.has(owner)) themesStore.set(owner, new Map());
        themesStore.get(owner)!.set(theme.id, theme);
        return theme;
      },
      async remove(owner, id) {
        return themesStore.get(owner)?.delete(id) ?? false;
      },
      async savePreferences(owner, prefs) {
        prefsStore.set(owner, prefs);
        return prefs;
      },
      async share(owner, entry) {
        const createdAt = new Date().toISOString();
        sharesStore.set(entry.shareId, {
          ...entry,
          ownerId: owner,
          authorName: 'A',
          createdAt,
          revoked: false
        });
        return {
          shareId: entry.shareId,
          themeId: entry.themeId,
          title: entry.title,
          description: entry.description,
          createdAt
        };
      },
      async listShared(owner) {
        return [...sharesStore.values()].filter(s => s.ownerId === owner && !s.revoked);
      },
      async revokeShare(owner, shareId) {
        const found = sharesStore.get(shareId);
        if (!found || found.ownerId !== owner || found.revoked) return false;
        found.revoked = true;
        return true;
      },
      async getShared(shareId) {
        const found = sharesStore.get(shareId);
        return found && !found.revoked ? found : null;
      }
    };

    const identity: IdentityProviderPort = {
      async start() {
        return { url: 'https://accounts.google.com/test', state: 'st', nonce: 'nn', verifier: 'vv' };
      },
      async finish() {
        return { issuer: 'https://accounts.google.com', subject: 'sub', name: 'A' };
      }
    };

    const config = readConfig({
      DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:5432/unused',
      GOOGLE_CLIENT_ID: 'client',
      GOOGLE_CLIENT_SECRET: 'secret',
      PUBLIC_URL: 'http://127.0.0.1:3000',
      QUEUE_DRIVER: 'memory',
      STORAGE_DRIVER: 'memory'
    });
    const dummyPool = { async query() { return { rows: [], rowCount: 0 }; }, async end() {} } as unknown as pg.Pool;
    const allowAllLimiter = { async consume() { return { allowed: true, retryAfter: 1 }; } };

    // Boot separate Worker ApplicationContext (no HTTP controllers)
    workerApp = await NestFactory.createApplicationContext(
      WorkerModule.forRoot({
        config,
        pool: dummyPool,
        logger,
        queue,
        storage,
        rateLimiter: allowAllLimiter,
        sheetRepository: sheetRepo
      }),
      { logger: false }
    );

    httpApp = await NestFactory.create(
      InMemoryHttpTestModule.forRoot({
        config,
        pool: dummyPool,
        logger,
        queue,
        storage,
        rateLimiter: allowAllLimiter,
        authRepo,
        identity,
        sheetRepo,
        systemRepo,
        themeRepo
      }),
      { bodyParser: false, logger: false }
    );
    await httpApp.listen(0, '127.0.0.1');
    const addr = httpApp.getHttpServer().address() as { port: number };
    origin = `http://127.0.0.1:${addr.port}`;
    config.publicUrl = origin;
    config.callbackUrl = `${origin}/auth/google/callback`;
  });

  afterAll(async () => {
    if (httpApp) await httpApp.close();
    if (workerApp) await workerApp.close();
  });

  test('enforces authentication, CSRF, Origin, X-Account-ID and security headers', async () => {
    const unauth = await apiFetch('/api/sheets', { token: '' });
    assert.equal(unauth.status, 401);
    assert.equal(unauth.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(unauth.headers.get('x-frame-options'), 'DENY');
    assert.match(unauth.headers.get('content-security-policy') || '', /default-src 'self'/);

    const badOrigin = await apiFetch('/api/sheets', {
      method: 'POST',
      body: { key: randomUUID(), document: emptyDocument() },
      headers: { Origin: 'https://evil.example' }
    });
    assert.equal(badOrigin.status, 403);

    const badCsrf = await apiFetch('/api/sheets', {
      method: 'POST',
      body: { key: randomUUID(), document: emptyDocument() },
      headers: { 'X-CSRF-Token': 'invalid' }
    });
    assert.equal(badCsrf.status, 403);

    const mismatch = await apiFetch('/api/sheets', {
      method: 'POST',
      body: { key: randomUUID(), document: emptyDocument() },
      owner: OWNER_B
    });
    assert.equal(mismatch.status, 409);

    assert.equal((await fetch(`${origin}/package.json`)).status, 404);
    assert.equal((await fetch(`${origin}/.env`)).status, 404);
  });

  test('HTTP sheet mutations trigger async worker snapshot sync and cleanup in ObjectStorage', async () => {
    const doc = emptyDocument();
    doc.character.info.name = 'Kaelen da Torre';

    const createRes = await apiFetch('/api/sheets', {
      method: 'POST',
      body: { key: randomUUID(), document: doc }
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: string; revision: number };
    await queue.drain();

    const v1Key = buildSheetSnapshotKey(OWNER_A, created.id, 1);
    const latestKey = buildSheetLatestSnapshotKey(OWNER_A, created.id);
    const v1 = await storage.getObject(v1Key);
    assert.ok(v1, 'Worker should persist v1 snapshot after HTTP POST /api/sheets');
    assert.equal(JSON.parse(v1.body.toString('utf8')).document.character.info.name, 'Kaelen da Torre');
    assert.ok(await storage.headObject(latestKey));

    // Update via HTTP PUT
    const updatedDoc = structuredClone(doc);
    updatedDoc.character.info.name = 'Kaelen Mestre';
    const updateRes = await apiFetch(`/api/sheets/${created.id}`, {
      method: 'PUT',
      body: { revision: 1, mutation: randomUUID(), document: updatedDoc }
    });
    assert.equal(updateRes.status, 200);
    await queue.drain();

    const v2Key = buildSheetSnapshotKey(OWNER_A, created.id, 2);
    const v2 = await storage.getObject(v2Key);
    assert.ok(v2, 'Worker should persist v2 snapshot after HTTP PUT /api/sheets/:id');
    assert.equal(JSON.parse(v2.body.toString('utf8')).document.character.info.name, 'Kaelen Mestre');

    // Delete via HTTP DELETE
    const deleteRes = await apiFetch(`/api/sheets/${created.id}`, {
      method: 'DELETE',
      body: { revision: 2, mutation: randomUUID() }
    });
    assert.equal(deleteRes.status, 200);
    await queue.drain();

    assert.equal(await storage.headObject(latestKey), null);
    assert.equal(await storage.headObject(v2Key), null);
    assert.equal((await queue.getDeadLetters()).length, 0);
  });

  test('themes HTTP API supports saving, public sharing and owner-scoped revocation', async () => {
    const custom = createDefaultTheme({ id: 'http_theme_1', name: 'Tema HTTP', origin: 'custom' });
    const saveRes = await apiFetch('/api/themes/http_theme_1', { method: 'PUT', body: custom });
    assert.equal(saveRes.status, 200);

    const shareRes = await apiFetch('/api/themes/share', {
      method: 'POST',
      body: { themeId: 'http_theme_1', title: 'Tema Compartilhado', description: 'Teste HTTP', theme: custom }
    });
    assert.equal(shareRes.status, 201);
    const { shareId } = (await shareRes.json()) as { shareId: string };

    const publicRes = await fetch(`${origin}/api/shared-themes/${shareId}`);
    assert.equal(publicRes.status, 200);
    assert.equal(((await publicRes.json()) as { title: string }).title, 'Tema Compartilhado');

    const forbiddenRevoke = await apiFetch(`/api/themes/share/${shareId}`, {
      method: 'DELETE',
      body: {},
      token: TOKEN_B,
      owner: OWNER_B
    });
    assert.equal(forbiddenRevoke.status, 404);

    const ownerRevoke = await apiFetch(`/api/themes/share/${shareId}`, { method: 'DELETE', body: {} });
    assert.equal(ownerRevoke.status, 200);
    assert.equal((await fetch(`${origin}/api/shared-themes/${shareId}`)).status, 404);
  });
});

// ============================================================================
// Suite 2: Full PostgreSQL + NestJS AppModule Integration (when TEST_DATABASE_URL set)
// ============================================================================

const testDbUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!testDbUrl)('PostgreSQL full NestJS AppModule integration', () => {
  const schema = `hunter_test_${randomUUID().replaceAll('-', '')}`;
  const csrf = 'test-csrf';
  const randToken = () => randomBytes(32).toString('base64url');

  let isolated: pg.Pool;
  let app: INestApplication;
  let auth: PostgresAuthRepository;
  let limiter: PostgresRateLimiter;
  let origin = '';
  let userA: { id: string; name: string };
  let userB: { id: string; name: string };
  let sessionA = '';
  let sessionB = '';

  async function request(
    path: string,
    opts: {
      method?: string;
      body?: unknown;
      token?: string;
      owner?: string;
      headers?: Record<string, string>;
    } = {}
  ) {
    const { method = 'GET', body, token = sessionA, owner = userA?.id, headers = {} } = opts;
    return fetch(`${origin}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        Cookie: `hunter_session=${token}`,
        'X-Account-ID': owner || '',
        Origin: origin,
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrf,
        ...headers
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
  }

  const creation = (document?: unknown) => ({ document: document || emptyDocument(), key: randomUUID() });

  beforeAll(async () => {
    const parsedUrl = new URL(testDbUrl!);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(parsedUrl.hostname) || !parsedUrl.pathname.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL deve apontar para banco local com nome terminado em _test.');
    }
    const db = createPool(testDbUrl!);
    await db.query(`CREATE SCHEMA ${schema}`);
    await db.end();

    isolated = new pg.Pool({ connectionString: testDbUrl!, max: 10, options: `-c search_path=${schema}` });
    assert.equal((await isolated.query('SELECT current_schema() AS schema')).rows[0].schema, schema);

    for (const file of ['001_remote.sql', '002_systems.sql', '003_campaigns.sql', '004_themes.sql', '005_sheet_sharing.sql']) {
      const sql = await readFile(new URL(`../../packages/backend/migrations/${file}`, import.meta.url), 'utf8');
      await isolated.query(sql);
    }

    auth = new PostgresAuthRepository(isolated);
    limiter = new PostgresRateLimiter(isolated);
    const systemRepo = new PostgresSystemsRepository(isolated);
    sessionA = randToken();
    sessionB = randToken();
    userA = await auth.createSession(hash(sessionA), csrf, { issuer: 'https://accounts.google.com', subject: 'a', name: 'A' }, 3600);
    userB = await auth.createSession(hash(sessionB), csrf, { issuer: 'https://accounts.google.com', subject: 'b', name: 'B' }, 3600);
    await systemRepo.seed(userA.id, createDefaultSystems());
    await systemRepo.seed(userB.id, createDefaultSystems());

    const config = readConfig({
      DATABASE_URL: testDbUrl!,
      GOOGLE_CLIENT_ID: 'fake-client',
      GOOGLE_CLIENT_SECRET: 'fake-secret',
      PUBLIC_URL: 'http://127.0.0.1:3000',
      QUEUE_DRIVER: 'memory',
      STORAGE_DRIVER: 'memory'
    });

    const identity: IdentityProviderPort = {
      async start() {
        return { url: 'https://accounts.google.com/test', state: 'state', nonce: 'nonce', verifier: 'verifier' };
      },
      async finish(url, flow) {
        assert.equal(flow.state, 'state');
        assert.equal(url.origin, origin);
        return { issuer: 'https://accounts.google.com', subject: 'oidc-test', name: 'Google Test' };
      }
    };

    app = await NestFactory.create(
      AppModule.forRoot({
        config,
        pool: isolated,
        identity,
        logger: new StructuredLoggerService(() => {})
      }),
      { bodyParser: false, logger: false }
    );
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as { port: number };
    origin = `http://127.0.0.1:${addr.port}`;
    config.publicUrl = origin;
    config.callbackUrl = `${origin}/auth/google/callback`;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (isolated) {
      await isolated.query(`DROP SCHEMA ${schema} CASCADE`);
      await isolated.end();
    }
  });

  test('anonymous/invalid/expired sessions cannot access private data', async () => {
    assert.equal((await request('/api/sheets', { token: '' })).status, 401);
    assert.equal((await request('/api/sheets', { token: randToken() })).status, 401);
    const expired = randToken();
    await auth.createSession(hash(expired), csrf, { issuer: 'test', subject: 'expired', name: 'Expired' }, -1);
    assert.equal((await request('/api/sheets', { token: expired })).status, 401);
    const session = (await (await request('/api/session')).json()) as { user: { id: string }; token?: string };
    assert.equal(session.user.id, userA.id);
    assert.equal(session.token, undefined);
  });

  test('create/list/open/update/delete enforce owner for every manipulated ID', async () => {
    const input = creation();
    (input.document as { character: { info: { name: string } } }).character.info.name = '<img onerror=alert(1)>';
    const result = await request('/api/sheets', { method: 'POST', body: input });
    assert.equal(result.status, 201);
    const sheet = (await result.json()) as { id: string };
    const path = `/api/sheets/${sheet.id}`;
    const b = { token: sessionB, owner: userB.id };
    assert.equal((await request(path, b)).status, 404);
    assert.equal((await request(path, { ...b, method: 'PUT', body: { document: input.document, revision: 1, mutation: randomUUID() } })).status, 404);
    assert.equal((await request(path, { ...b, method: 'DELETE', body: { revision: 1, mutation: randomUUID() } })).status, 404);
    assert.equal(((await (await request('/api/sheets', b)).json()) as { sheets: unknown[] }).sheets.length, 0);
    const changed = structuredClone(input.document) as { character: { info: { name: string } } };
    changed.character.info.name = 'Atualizada';
    const updated = await request(path, { method: 'PUT', body: { document: changed, revision: 1, mutation: randomUUID() } });
    assert.equal(updated.status, 200);
    assert.equal(((await updated.json()) as { revision: number }).revision, 2);
    assert.equal(((await (await request(path)).json()) as { document: { character: { info: { name: string } } } }).document.character.info.name, 'Atualizada');
    assert.equal((await request(path, { method: 'DELETE', body: { revision: 2, mutation: randomUUID() } })).status, 200);
    assert.equal((await request(path)).status, 404);
    assert.equal((await isolated.query('SELECT document,deleted_at FROM hunter_sheets WHERE id=$1', [sheet.id])).rows[0].document.character.info.name, 'Atualizada');
  });

  test('system profiles are account-scoped and linked systems cannot be removed', async () => {
    const defaults = (await (await request('/api/systems')).json()) as { systems: SystemProfile[] };
    assert.deepEqual(defaults.systems.map(system => system.id), ['dnd5e', 'tormenta20']);
    const createdResponse = await request('/api/systems', {
      method: 'POST',
      body: { title: 'Campanha própria', config: defaults.systems[0]!.config }
    });
    assert.equal(createdResponse.status, 201);
    const profile = (await createdResponse.json()) as SystemProfile;
    assert.match(profile.id, /^sys_/);

    const foreignDocument = emptyDocument(profile.id, profile);
    const b = { token: sessionB, owner: userB.id };
    assert.equal((await request('/api/sheets', { ...b, method: 'POST', body: creation(foreignDocument) })).status, 400);
    assert.equal((await request(`/api/systems/${profile.id}`, b)).status, 404);

    const made = await request('/api/sheets', { method: 'POST', body: creation(foreignDocument) });
    assert.equal(made.status, 201);
    const sheet = (await made.json()) as { id: string };
    assert.equal((await request(`/api/systems/${profile.id}`, { method: 'DELETE', body: { revision: 1 } })).status, 409);
    assert.equal((await request('/api/systems/dnd5e', { method: 'DELETE', body: { revision: 1 } })).status, 409);
    await request(`/api/sheets/${sheet.id}`, { method: 'DELETE', body: { revision: 1, mutation: randomUUID() } });
    assert.equal((await request(`/api/systems/${profile.id}`, { method: 'DELETE', body: { revision: 1 } })).status, 200);
    assert.equal((await request(`/api/systems/${profile.id}`)).status, 404);
  });

  test('auth flow is single use, rotates session, issues HttpOnly cookie and logout revokes it', async () => {
    const start = await request('/auth/google');
    assert.equal(start.status, 303);
    const setCookie = start.headers.get('set-cookie')!;
    const flow = setCookie.match(/hunter_flow=([^;]+)/)![1]!;
    assert.match(setCookie, /HttpOnly/);
    const callback = await request('/auth/google/callback?code=fake&state=state', { headers: { Cookie: `hunter_flow=${flow}` } });
    assert.equal(callback.status, 303);
    assert.equal(callback.headers.get('location'), '/?auth=complete');
    const cbCookie = callback.headers.get('set-cookie')!;
    const token = cbCookie.match(/hunter_session=([^;]+)/)![1]!;
    assert.match(cbCookie, /HttpOnly/);
    assert.match(cbCookie, /SameSite=Lax/);
    const repeated = await request('/auth/google/callback?code=fake&state=state', { headers: { Cookie: `hunter_flow=${flow}` } });
    assert.equal(repeated.status, 303);
    assert.equal(repeated.headers.get('location'), '/?auth=error');
    const current = (await (await request('/api/session', { token })).json()) as { user: { id: string }; csrf: string };
    assert.equal(
      (await request('/api/logout', { method: 'POST', body: {}, token, owner: current.user.id, headers: { 'X-CSRF-Token': current.csrf } })).status,
      200
    );
    assert.equal((await request('/api/sheets', { token, owner: current.user.id })).status, 401);
  });

  test('distributed rate limiting shares atomic budgets and themes persist in Postgres', async () => {
    const other = new PostgresRateLimiter(isolated);
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 20 }, (_, index) => (index % 2 ? limiter : other).consume(key, 7, 60)));
    assert.equal(results.filter(r => r.allowed).length, 7);
    assert.ok(results.every(r => r.retryAfter >= 1));

    const custom = createDefaultTheme({ id: 'pg_theme_1', name: 'Tema Remoto', origin: 'custom' });
    assert.equal((await request('/api/themes/pg_theme_1', { method: 'PUT', body: custom })).status, 200);
    assert.equal((await request('/api/themes/preferences', { method: 'PUT', body: { defaultThemeId: 'pg_theme_1', sheetThemes: {} } })).status, 200);
    const listed = (await (await request('/api/themes')).json()) as { defaultThemeId: string; themes: ThemeDefinition[] };
    assert.equal(listed.defaultThemeId, 'pg_theme_1');
    assert.equal(listed.themes.some(t => t.id === 'pg_theme_1'), true);

    const shareRes = await request('/api/themes/share', {
      method: 'POST',
      body: { themeId: 'pg_theme_1', title: 'Tema Público', description: 'Compartilhado', theme: custom }
    });
    assert.equal(shareRes.status, 201);
    const { shareId } = (await shareRes.json()) as { shareId: string };
    const publicFetch = await fetch(`${origin}/api/shared-themes/${shareId}`);
    assert.equal(publicFetch.status, 200);
    assert.equal(((await publicFetch.json()) as { title: string }).title, 'Tema Público');
    assert.equal((await request(`/api/themes/share/${shareId}`, { method: 'DELETE', body: {}, token: sessionB, owner: userB.id })).status, 404);
    assert.equal((await request(`/api/themes/share/${shareId}`, { method: 'DELETE', body: {} })).status, 200);
    assert.equal((await fetch(`${origin}/api/shared-themes/${shareId}`)).status, 404);
  });
});
