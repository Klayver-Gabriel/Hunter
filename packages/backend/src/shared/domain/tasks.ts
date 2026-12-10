import { z } from 'zod';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const idempotencyPattern = /^[a-zA-Z0-9:._-]{8,160}$/;

export const SheetSnapshotSyncPayloadV1Schema = z.object({
  ownerId: z.string().regex(uuidPattern, 'ownerId inválido'),
  sheetId: z.string().regex(uuidPattern, 'sheetId inválido'),
  revision: z.number().int().min(1),
  fingerprint: z.string().min(16).max(128)
});

export const SheetArtifactCleanupPayloadV1Schema = z.object({
  ownerId: z.string().regex(uuidPattern, 'ownerId inválido'),
  sheetId: z.string().regex(uuidPattern, 'sheetId inválido'),
  revision: z.number().int().min(1)
});

export const SheetSnapshotSyncTaskV1Schema = z.object({
  type: z.literal('sheet.snapshot.sync'),
  version: z.literal(1),
  correlationId: z.string().min(8).max(128),
  idempotencyKey: z.string().regex(idempotencyPattern, 'idempotencyKey inválido'),
  enqueuedAt: z.string().datetime(),
  payload: SheetSnapshotSyncPayloadV1Schema
});

export const SheetArtifactCleanupTaskV1Schema = z.object({
  type: z.literal('sheet.artifact.cleanup'),
  version: z.literal(1),
  correlationId: z.string().min(8).max(128),
  idempotencyKey: z.string().regex(idempotencyPattern, 'idempotencyKey inválido'),
  enqueuedAt: z.string().datetime(),
  payload: SheetArtifactCleanupPayloadV1Schema
});

export const TaskEnvelopeSchema = z.discriminatedUnion('type', [
  SheetSnapshotSyncTaskV1Schema,
  SheetArtifactCleanupTaskV1Schema
]);

export type SheetSnapshotSyncPayloadV1 = z.infer<typeof SheetSnapshotSyncPayloadV1Schema>;
export type SheetArtifactCleanupPayloadV1 = z.infer<typeof SheetArtifactCleanupPayloadV1Schema>;
export type SheetSnapshotSyncTaskV1 = z.infer<typeof SheetSnapshotSyncTaskV1Schema>;
export type SheetArtifactCleanupTaskV1 = z.infer<typeof SheetArtifactCleanupTaskV1Schema>;
export type TaskEnvelope = z.infer<typeof TaskEnvelopeSchema>;
export type TaskType = TaskEnvelope['type'];

export interface EnqueueTaskOptions {
  maxAttempts?: number;
  backoffMs?: number;
  timeoutMs?: number;
}

export interface DeadLetterRecord {
  task: TaskEnvelope;
  attempts: number;
  failedAt: string;
  errorMessage: string;
  errorName: string;
}

export const DEFAULT_QUEUE_NAME = 'cheets.tasks';
export const DEFAULT_DLQ_NAME = 'cheets.dlq';

export function parseTaskEnvelope(raw: unknown): TaskEnvelope {
  const parsed = TaskEnvelopeSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Payload de tarefa inválido: ${details}`);
  }
  return parsed.data;
}

export function buildSheetSnapshotKey(ownerId: string, sheetId: string, revision: number): string {
  return `sheets/${ownerId}/${sheetId}/v${revision}.json`;
}

export function buildSheetLatestSnapshotKey(ownerId: string, sheetId: string): string {
  return `sheets/${ownerId}/${sheetId}/latest.json`;
}
