import 'reflect-metadata';
import assert from 'node:assert/strict';
import { NestFactory } from '@nestjs/core';
import type pg from 'pg';
import { test } from 'vitest';
import { createDefault, createDefaultSystems, migrateDocument, type SystemProfile } from '@cheets/core';
import {
  buildSheetLatestSnapshotKey,
  buildSheetSnapshotKey,
  MemoryObjectStorageAdapter,
  MemoryTaskQueueAdapter,
  parseTaskEnvelope,
  readConfig,
  SheetsService,
  StructuredLoggerService,
  WorkerModule,
  type SheetArtifactCleanupTaskV1,
  type SheetRecord,
  type SheetRepositoryPort,
  type SheetSnapshotSyncTaskV1,
  type SystemRepositoryPort
} from '@cheets/backend';

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const SHEET_ID = '22222222-2222-4222-8222-222222222222';

function makeSyncTask(overrides: Partial<SheetSnapshotSyncTaskV1> = {}): SheetSnapshotSyncTaskV1 {
  return {
    type: 'sheet.snapshot.sync',
    version: 1,
    correlationId: 'corr-valid-001',
    idempotencyKey: `sheet.snapshot.sync:v1:${SHEET_ID}:1`,
    enqueuedAt: new Date().toISOString(),
    payload: {
      ownerId: OWNER_ID,
      sheetId: SHEET_ID,
      revision: 1,
      fingerprint: 'a'.repeat(32)
    },
    ...overrides
  };
}

function makeCleanupTask(overrides: Partial<SheetArtifactCleanupTaskV1> = {}): SheetArtifactCleanupTaskV1 {
  return {
    type: 'sheet.artifact.cleanup',
    version: 1,
    correlationId: 'corr-valid-002',
    idempotencyKey: `sheet.artifact.cleanup:v1:${SHEET_ID}:2`,
    enqueuedAt: new Date().toISOString(),
    payload: {
      ownerId: OWNER_ID,
      sheetId: SHEET_ID,
      revision: 2
    },
    ...overrides
  };
}

test('task envelopes validate versioned Zod schemas and reject malformed payloads', () => {
  const syncTask = makeSyncTask();
  assert.equal(parseTaskEnvelope(syncTask).type, 'sheet.snapshot.sync');

  const cleanupTask = makeCleanupTask();
  assert.equal(parseTaskEnvelope(cleanupTask).type, 'sheet.artifact.cleanup');

  assert.throws(() => parseTaskEnvelope({ ...syncTask, version: 2 }));
  assert.throws(() =>
    parseTaskEnvelope({
      ...syncTask,
      payload: { ...syncTask.payload, ownerId: 'not-a-uuid' }
    })
  );
  assert.throws(() =>
    parseTaskEnvelope({
      type: 'unknown.task',
      version: 1,
      correlationId: 'corr-unknown',
      idempotencyKey: 'unknown:key:1234',
      enqueuedAt: new Date().toISOString(),
      payload: {}
    })
  );
});

test('MemoryTaskQueueAdapter enforces idempotency, retries with backoff, timeouts, DLQ and structured logs', async () => {
  const logs: Array<Record<string, unknown>> = [];
  const logger = new StructuredLoggerService(entry => logs.push(entry));
  const queue = new MemoryTaskQueueAdapter({
    defaultAttempts: 3,
    defaultBackoffMs: 5,
    defaultTimeoutMs: 40,
    logger
  });

  // 1. Retries with exponential backoff until success on 3rd attempt
  let attempts = 0;
  queue.registerHandler('sheet.snapshot.sync', {
    taskType: 'sheet.snapshot.sync',
    async handle(_task, ctx) {
      attempts = ctx.attempt;
      if (ctx.attempt < 3) throw new Error(`transient-${ctx.attempt}`);
    }
  });

  const retryTask = makeSyncTask({ correlationId: 'corr-retry-001' });
  const firstEnqueue = await queue.publish(retryTask);
  assert.equal(firstEnqueue.deduplicated, false);
  await queue.drain();
  assert.equal(attempts, 3);
  assert.equal((await queue.getDeadLetters()).length, 0);

  // 2. Idempotency deduplicates repeated task with same key
  const duplicate = await queue.publish(retryTask);
  assert.equal(duplicate.deduplicated, true);

  // 3. Timeout and permanent failure route task into DLQ with correlationId
  queue.registerHandler('sheet.artifact.cleanup', {
    taskType: 'sheet.artifact.cleanup',
    async handle(_task, ctx) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 200);
        ctx.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new Error('aborted'));
          },
          { once: true }
        );
      });
    }
  });

  const timeoutTask = makeCleanupTask({ correlationId: 'corr-timeout-001' });
  await queue.publish(timeoutTask, { maxAttempts: 2, backoffMs: 5, timeoutMs: 25 });
  await queue.drain();

  const dlq = await queue.getDeadLetters();
  assert.equal(dlq.length, 1);
  assert.equal(dlq[0]!.task.correlationId, 'corr-timeout-001');
  assert.equal(dlq[0]!.attempts, 2);
  assert.match(dlq[0]!.errorMessage, /tempo limite|timeout|aborted/i);

  assert.equal(
    logs.some(entry => entry.event === 'task.completed' && entry.correlationId === 'corr-retry-001'),
    true
  );
  assert.equal(
    logs.some(entry => entry.event === 'task.dead_lettered' && entry.correlationId === 'corr-timeout-001'),
    true
  );

  await queue.close();
});

test('MemoryObjectStorageAdapter supports put, head, get, list and delete operations', async () => {
  const storage = new MemoryObjectStorageAdapter();
  const payload = Buffer.from(JSON.stringify({ ok: true }), 'utf8');

  const stored = await storage.putObject({
    key: 'sheets/test/v1.json',
    body: payload,
    contentType: 'application/json',
    metadata: { revision: '1' }
  });
  assert.equal(stored.key, 'sheets/test/v1.json');
  assert.equal(stored.size, payload.length);

  const head = await storage.headObject('sheets/test/v1.json');
  assert.equal(head?.metadata.revision, '1');

  const loaded = await storage.getObject('sheets/test/v1.json');
  assert.equal(loaded?.body.toString('utf8'), '{"ok":true}');

  await storage.deleteObject('sheets/test/v1.json');
  assert.equal(await storage.headObject('sheets/test/v1.json'), null);
});

test('reference flow connects SheetsService -> TaskQueuePort -> WorkerModule -> ObjectStoragePort', async () => {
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
        id: SHEET_ID,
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
  const defaultSystems = createDefaultSystems();
  const systemRepo: SystemRepositoryPort = {
    async seed() {},
    async list() {
      return defaultSystems;
    },
    async get(_owner, id): Promise<SystemProfile | null> {
      return defaultSystems.find(s => s.id === id) ?? null;
    },
    async create(_owner, p) {
      return p;
    },
    async update(_owner, _id, _rev, p) {
      return p;
    },
    async remove() {
      return true;
    }
  };

  const logger = new StructuredLoggerService(() => {});
  const queue = new MemoryTaskQueueAdapter({ defaultBackoffMs: 5, logger });
  const storage = new MemoryObjectStorageAdapter();
  const config = readConfig({
    DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:5432/unused',
    GOOGLE_CLIENT_ID: 'test-client',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    QUEUE_DRIVER: 'memory',
    STORAGE_DRIVER: 'memory'
  });
  const dummyPool = { async query() { return { rows: [], rowCount: 0 }; }, async end() {} } as unknown as pg.Pool;

  const workerApp = await NestFactory.createApplicationContext(
    WorkerModule.forRoot({
      config,
      pool: dummyPool,
      logger,
      queue,
      storage,
      sheetRepository: sheetRepo
    }),
    { logger: false }
  );

  try {
    const sheetsService = new SheetsService(sheetRepo, systemRepo, queue, logger);
    const doc = migrateDocument(createDefault());
    doc.character.info.name = 'Lyra Vento-Norte';

    const created = await sheetsService.create(
      OWNER_ID,
      { key: 'req-create-sheet-0001', document: doc },
      'corr-create-001'
    );
    await queue.drain();

    const v1Key = buildSheetSnapshotKey(OWNER_ID, created.id, 1);
    const latestKey = buildSheetLatestSnapshotKey(OWNER_ID, created.id);
    const v1Obj = await storage.getObject(v1Key);
    assert.ok(v1Obj, 'v1 snapshot must be written by worker');
    const v1Parsed = JSON.parse(v1Obj.body.toString('utf8'));
    assert.equal(v1Parsed.snapshotVersion, 1);
    assert.equal(v1Parsed.document.character.info.name, 'Lyra Vento-Norte');
    assert.ok(await storage.headObject(latestKey), 'latest pointer must be written');

    const updatedDoc = structuredClone(doc);
    updatedDoc.character.info.name = 'Lyra Ascendida';
    const updated = await sheetsService.update(
      OWNER_ID,
      created.id,
      { mutation: 'req-update-sheet-0001', revision: 1, document: updatedDoc },
      'corr-update-001'
    );
    await queue.drain();

    const v2Key = buildSheetSnapshotKey(OWNER_ID, updated.id, 2);
    const v2Obj = await storage.getObject(v2Key);
    assert.ok(v2Obj, 'v2 snapshot must be written by worker');
    assert.equal(JSON.parse(v2Obj.body.toString('utf8')).document.character.info.name, 'Lyra Ascendida');

    await sheetsService.remove(
      OWNER_ID,
      updated.id,
      { mutation: 'req-delete-sheet-0001', revision: 2 },
      'corr-delete-001'
    );
    await queue.drain();

    assert.equal(await storage.headObject(latestKey), null);
    assert.equal(await storage.headObject(v2Key), null);
    assert.equal((await queue.getDeadLetters()).length, 0);
  } finally {
    await workerApp.close();
  }
});
