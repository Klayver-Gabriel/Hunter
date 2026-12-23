import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { SheetDocument } from '@cheets/core';
import { AppError, conflict, missing } from '../../shared/domain/errors.js';
import {
  EVENT_BUS_PORT,
  SHEET_REPOSITORY_PORT,
  STRUCTURED_LOGGER,
  SYSTEM_REPOSITORY_PORT,
  TASK_QUEUE_PORT,
  type EventBusPort,
  type SharedSheetSummaryRecord,
  type SheetRecord,
  type SheetRepositoryPort,
  type SheetRollBroadcastPayload,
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
    @Optional() @Inject(STRUCTURED_LOGGER) private readonly logger?: StructuredLoggerPort,
    @Optional() @Inject(EVENT_BUS_PORT) private readonly events?: EventBusPort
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

  async broadcastRoll(
    user: { id: string; name: string },
    sheetId: string,
    input: Record<string, unknown>
  ): Promise<SheetRollBroadcastPayload> {
    const current = await this.repository.get(user.id, sheetId);
    if (!current) throw missing();

    const rollId = typeof input.id === 'string' && input.id.trim().length > 0 && input.id.length <= 80
      ? input.id.trim()
      : randomUUID();
    const targetId = typeof input.targetId === 'string' && input.targetId.length <= 120 ? input.targetId : '';
    const targetLabel = typeof input.targetLabel === 'string' ? input.targetLabel.trim().slice(0, 120) : '';
    const characterName =
      typeof input.characterName === 'string' && input.characterName.trim()
        ? input.characterName.trim().slice(0, 120)
        : current.title;
    const formula = typeof input.formula === 'string' ? input.formula.trim().slice(0, 160) : '';
    const modifierLabel = typeof input.modifierLabel === 'string' ? input.modifierLabel.trim().slice(0, 120) : '';
    const modifier = Number(input.modifier ?? 0);
    const total = Number(input.total);
    if (
      !targetId ||
      !targetLabel ||
      !formula ||
      !Number.isSafeInteger(modifier) ||
      !Number.isSafeInteger(total) ||
      !Array.isArray(input.dice) ||
      input.dice.length === 0 ||
      input.dice.length > 100
    ) {
      throw new AppError(400, 'invalid_roll', 'Dados da rolagem inválidos.');
    }

    const dice: SheetRollBroadcastPayload['dice'] = [];
    for (const rawDie of input.dice) {
      if (!rawDie || typeof rawDie !== 'object' || Array.isArray(rawDie)) {
        throw new AppError(400, 'invalid_roll', 'Resultado de dado inválido.');
      }
      const d = rawDie as Record<string, unknown>;
      const sides = Number(d.sides);
      const value = Number(d.value);
      const sign = d.sign === -1 ? -1 : 1;
      if (
        !Number.isInteger(sides) ||
        sides < 2 ||
        sides > 1000 ||
        !Number.isInteger(value) ||
        value < 1 ||
        value > sides
      ) {
        throw new AppError(400, 'invalid_roll', 'Valor de dado fora dos limites permitidos.');
      }
      const sourceLabel = typeof d.sourceLabel === 'string' ? d.sourceLabel.trim().slice(0, 40) : undefined;
      const kept = typeof d.kept === 'boolean' ? d.kept : undefined;
      dice.push({
        sides,
        value,
        sign,
        ...(kept !== undefined ? { kept } : {}),
        ...(sourceLabel ? { sourceLabel } : {})
      });
    }

    const rollKind =
      input.rollKind === 'attack' || input.rollKind === 'damage' || input.rollKind === 'test'
        ? input.rollKind
        : undefined;

    let appliedModifications: SheetRollBroadcastPayload['appliedModifications'];
    if (Array.isArray(input.appliedModifications) && input.appliedModifications.length > 0) {
      const cleanedMods: NonNullable<SheetRollBroadcastPayload['appliedModifications']> = [];
      for (const rawMod of input.appliedModifications.slice(0, 30)) {
        if (!rawMod || typeof rawMod !== 'object' || Array.isArray(rawMod)) continue;
        const m = rawMod as Record<string, unknown>;
        const id = typeof m.id === 'string' ? m.id.slice(0, 100) : '';
        const name = typeof m.name === 'string' ? m.name.trim().slice(0, 120) : '';
        const source = typeof m.source === 'string' ? m.source.trim().slice(0, 80) : '';
        const numericBonus = Number(m.numericBonus ?? 0);
        const diceExpression =
          typeof m.diceExpression === 'string' && m.diceExpression.trim()
            ? m.diceExpression.trim().slice(0, 120)
            : undefined;
        if (id && name && Number.isFinite(numericBonus)) {
          cleanedMods.push({
            id,
            name,
            source: source || 'Modificação',
            numericBonus,
            ...(diceExpression ? { diceExpression } : {})
          });
        }
      }
      if (cleanedMods.length > 0) appliedModifications = cleanedMods;
    }

    let critical: SheetRollBroadcastPayload['critical'];
    if (input.critical && typeof input.critical === 'object' && !Array.isArray(input.critical)) {
      const cr = input.critical as Record<string, unknown>;
      if (
        cr.outcome === 'none' ||
        cr.outcome === 'critical_success' ||
        cr.outcome === 'critical_failure'
      ) {
        critical = {
          outcome: cr.outcome,
          label: typeof cr.label === 'string' ? cr.label.trim().slice(0, 80) : 'Rolagem',
          ruleUsed: typeof cr.ruleUsed === 'string' ? cr.ruleUsed.trim().slice(0, 240) : '',
          reason: typeof cr.reason === 'string' ? cr.reason.trim().slice(0, 300) : ''
        };
      }
    }

    const payload: SheetRollBroadcastPayload = {
      rollId,
      sheetId,
      rollerId: user.id,
      rollerName: user.name,
      characterName,
      targetId,
      targetLabel,
      ...(rollKind ? { rollKind } : {}),
      formula,
      dice,
      modifier,
      modifierLabel,
      ...(appliedModifications ? { appliedModifications } : {}),
      ...(critical ? { critical } : {}),
      total,
      timestamp: new Date().toISOString()
    };

    if (this.events?.publishSheetRoll) {
      await this.events.publishSheetRoll(sheetId, payload).catch(() => {});
    }
    return payload;
  }
}
