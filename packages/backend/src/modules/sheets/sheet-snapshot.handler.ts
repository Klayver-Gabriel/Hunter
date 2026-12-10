import { Inject, Injectable } from '@nestjs/common';
import {
  OBJECT_STORAGE_PORT,
  SHEET_REPOSITORY_PORT,
  type ObjectStoragePort,
  type SheetRepositoryPort,
  type TaskExecutionContext,
  type TaskHandler
} from '../../shared/domain/ports.js';
import {
  buildSheetLatestSnapshotKey,
  buildSheetSnapshotKey,
  type SheetArtifactCleanupTaskV1,
  type SheetSnapshotSyncTaskV1
} from '../../shared/domain/tasks.js';

/**
 * Technical reference worker handler:
 * Consumes `sheet.snapshot.sync` v1 tasks, loads the authoritative sheet document via SheetRepositoryPort,
 * and persists a versioned JSON snapshot + `latest.json` pointer to ObjectStoragePort (S3/MinIO or Memory).
 * Idempotent: if the exact revision & fingerprint object already exists in storage, skips rewrite.
 */
@Injectable()
export class SheetSnapshotSyncHandler implements TaskHandler<SheetSnapshotSyncTaskV1> {
  readonly taskType = 'sheet.snapshot.sync' as const;

  constructor(
    @Inject(SHEET_REPOSITORY_PORT) private readonly sheets: SheetRepositoryPort,
    @Inject(OBJECT_STORAGE_PORT) private readonly storage: ObjectStoragePort
  ) {}

  async handle(task: SheetSnapshotSyncTaskV1, context: TaskExecutionContext): Promise<void> {
    if (context.signal.aborted) {
      throw new Error('Execução cancelada por timeout.');
    }
    const { ownerId, sheetId, revision, fingerprint } = task.payload;
    const versionKey = buildSheetSnapshotKey(ownerId, sheetId, revision);

    const existing = await this.storage.headObject(versionKey);
    if (existing && existing.metadata.fingerprint === fingerprint) {
      context.logger.info('sheet.snapshot.skipped_idempotent', {
        correlationId: task.correlationId,
        sheetId,
        revision,
        key: versionKey
      });
      return;
    }

    const sheet = await this.sheets.get(ownerId, sheetId);
    if (!sheet) {
      context.logger.info('sheet.snapshot.sheet_missing', {
        correlationId: task.correlationId,
        sheetId,
        revision
      });
      return;
    }

    const payload = JSON.stringify({
      snapshotVersion: 1,
      sheetId: sheet.id,
      ownerId: sheet.ownerId,
      revision: sheet.revision,
      fingerprint: sheet.fingerprint,
      syncedAt: new Date().toISOString(),
      document: sheet.document
    });

    const metadata = {
      sheetid: sheet.id,
      ownerid: sheet.ownerId,
      revision: String(sheet.revision),
      fingerprint: sheet.fingerprint,
      correlationid: task.correlationId
    };

    await this.storage.putObject({
      key: versionKey,
      body: payload,
      contentType: 'application/json; charset=utf-8',
      metadata
    });

    await this.storage.putObject({
      key: buildSheetLatestSnapshotKey(ownerId, sheetId),
      body: payload,
      contentType: 'application/json; charset=utf-8',
      metadata
    });

    context.logger.info('sheet.snapshot.stored', {
      correlationId: task.correlationId,
      sheetId,
      revision: sheet.revision,
      key: versionKey
    });
  }
}

/**
 * Technical reference worker handler:
 * Consumes `sheet.artifact.cleanup` v1 tasks when a sheet is soft-deleted,
 * removing its `latest.json` pointer and revision snapshot artifact from ObjectStoragePort.
 */
@Injectable()
export class SheetArtifactCleanupHandler implements TaskHandler<SheetArtifactCleanupTaskV1> {
  readonly taskType = 'sheet.artifact.cleanup' as const;

  constructor(
    @Inject(OBJECT_STORAGE_PORT) private readonly storage: ObjectStoragePort
  ) {}

  async handle(task: SheetArtifactCleanupTaskV1, context: TaskExecutionContext): Promise<void> {
    if (context.signal.aborted) {
      throw new Error('Execução cancelada por timeout.');
    }
    const { ownerId, sheetId, revision } = task.payload;
    const latestKey = buildSheetLatestSnapshotKey(ownerId, sheetId);
    const versionKey = buildSheetSnapshotKey(ownerId, sheetId, revision);

    await this.storage.deleteObject(latestKey);
    await this.storage.deleteObject(versionKey);

    context.logger.info('sheet.artifact.cleaned', {
      correlationId: task.correlationId,
      sheetId,
      revision,
      keys: [latestKey, versionKey]
    });
  }
}
