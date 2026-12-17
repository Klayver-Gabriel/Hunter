import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { SheetDocument } from '@cheets/core';
import { AppError, conflict, missing } from '../../shared/domain/errors.js';
import {
  SHEET_REPOSITORY_PORT,
  STRUCTURED_LOGGER,
  SYSTEM_REPOSITORY_PORT,
  TASK_QUEUE_PORT,
  type SharedSheetSummaryRecord,
  type SheetRecord,
  type SheetRepositoryPort,
  type SheetSummaryRecord,
  type StructuredLoggerPort,
  type SystemRepositoryPort,
  type TaskQueuePort
} from '../../shared/domain/ports.js';
import { fingerprint, normalizeDocument } from '../../shared/infra/documents.js';

function validateRevision(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new AppError(400, 'invalid_revision', 'Revisão inválida.');
  }
  return value;
}

function validateKey(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9:_-]{16,100}$/.test(value)) {
    throw new AppError(400, 'invalid_key', 'Chave de requisição inválida.');
  }
  return value;
}

@Injectable()
export class SheetsService {
  constructor(
    @Inject(SHEET_REPOSITORY_PORT) private readonly repository: SheetRepositoryPort,
    @Inject(SYSTEM_REPOSITORY_PORT) private readonly systems: SystemRepositoryPort,
    @Optional() @Inject(TASK_QUEUE_PORT) private readonly queue?: TaskQueuePort,
    @Optional() @Inject(STRUCTURED_LOGGER) private readonly logger?: StructuredLoggerPort
  ) {}

  private extractContent(raw: unknown): {
    document: SheetDocument;
    title: string;
    schemaVersion: number;
    systemId: string;
    fingerprint: string;
    creationFingerprint: string;
  } {
    let document: SheetDocument;
    try {
      document = normalizeDocument(raw);
    } catch {
      throw new AppError(400, 'invalid_document', 'Documento inválido ou incompatível.');
    }
    const title = document.character.info.name || 'Sem título';
    if (typeof title !== 'string' || title.length > 200) {
      throw new AppError(400, 'invalid_title', 'Nome deve ter até 200 caracteres.');
    }
    return {
      document,
      title,
      schemaVersion: document.character.schemaVersion,
      systemId: document.character.systemId || document.character.skillTables?.activeId || 'dnd5e',
      fingerprint: fingerprint(document),
      creationFingerprint: fingerprint(raw)
    };
  }

  private async enqueueSnapshotSync(
    ownerId: string,
    sheetId: string,
    revision: number,
    docFingerprint: string,
    correlationId?: string
  ): Promise<void> {
    if (!this.queue) return;
    try {
      await this.queue.publish({
        type: 'sheet.snapshot.sync',
        version: 1,
        correlationId: correlationId || randomUUID(),
        idempotencyKey: `sheet-snapshot:${sheetId}:v${revision}:${docFingerprint.slice(0, 16)}`,
        enqueuedAt: new Date().toISOString(),
        payload: {
          ownerId,
          sheetId,
          revision,
          fingerprint: docFingerprint
        }
      });
    } catch (error) {
      this.logger?.warn('sheet.snapshot.enqueue_failed', {
        correlationId,
        sheetId,
        revision,
        errorMessage: error instanceof Error ? error.message : String(error)
      });
    }
  }

  private async enqueueArtifactCleanup(
    ownerId: string,
    sheetId: string,
    revision: number,
    correlationId?: string
  ): Promise<void> {
    if (!this.queue) return;
    try {
      await this.queue.publish({
        type: 'sheet.artifact.cleanup',
        version: 1,
        correlationId: correlationId || randomUUID(),
        idempotencyKey: `sheet-cleanup:${sheetId}:v${revision}`,
        enqueuedAt: new Date().toISOString(),
        payload: {
          ownerId,
          sheetId,
          revision
        }
      });
    } catch (error) {
      this.logger?.warn('sheet.cleanup.enqueue_failed', {
        correlationId,
        sheetId,
        revision,
        errorMessage: error instanceof Error ? error.message : String(error)
      });
    }
  }

  list(owner: string): Promise<SheetSummaryRecord[]> {
    return this.repository.list(owner);
  }

  listShared(userId: string): Promise<SharedSheetSummaryRecord[]> {
    return this.repository.listShared ? this.repository.listShared(userId) : Promise.resolve([]);
  }

  async get(owner: string, id: string): Promise<SheetRecord> {
    const result = await this.repository.get(owner, id);
    if (!result) throw missing();
    return result;
  }

  portrait(owner: string, id: string): Promise<string | null> {
    return this.repository.portrait(owner, id);
  }

  async create(
    owner: string,
    input: Record<string, unknown>,
    correlationId?: string
  ): Promise<SheetRecord> {
    const value = this.extractContent(input.document);
    if (!(await this.systems.get(owner, value.systemId))) {
      throw new AppError(400, 'invalid_system', 'Escolha um sistema disponível na sua conta.');
    }
    const result = await this.repository.create(owner, {
      ...value,
      id: randomUUID(),
      key: validateKey(input.key)
    });
    if (!result) throw conflict();
    const record: SheetRecord = { ...result, ownerId: owner, canEdit: true };
    await this.enqueueSnapshotSync(owner, record.id, record.revision, record.fingerprint, correlationId);
    return record;
  }

  async update(
    owner: string,
    id: string,
    input: Record<string, unknown>,
    correlationId?: string
  ): Promise<SheetRecord> {
    const value = this.extractContent(input.document);
    const current = await this.repository.get(owner, id);
    if (!current || !current.canEdit) throw missing();
    const validSystem =
      current.ownerId === owner
        ? Boolean(await this.systems.get(owner, value.systemId))
        : Boolean(await this.repository.sharedSystemExists?.(owner, id, value.systemId));
    if (!validSystem) {
      throw new AppError(
        400,
        'invalid_system',
        'Escolha o sistema vinculado à ficha ou disponível na sua conta.'
      );
    }
    const result = await this.repository.update(owner, id, {
      ...value,
      revision: validateRevision(input.revision),
      mutation: validateKey(input.mutation)
    });
    if (!result) {
      if (!(await this.repository.get(owner, id))) throw missing();
      throw conflict();
    }
    await this.enqueueSnapshotSync(result.ownerId, result.id, result.revision, result.fingerprint, correlationId);
    return result;
  }

  async remove(
    owner: string,
    id: string,
    input: Record<string, unknown>,
    correlationId?: string
  ): Promise<void> {
    const current = await this.repository.get(owner, id);
    if (!current || current.ownerId !== owner) throw missing();
    const rev = validateRevision(input.revision);
    const result = await this.repository.remove(owner, id, rev, validateKey(input.mutation));
    if (!result) {
      if (!(await this.repository.get(owner, id))) throw missing();
      throw conflict();
    }
    await this.enqueueArtifactCleanup(owner, id, rev, correlationId);
  }
}
