import { randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AppError, conflict, missing } from '../../shared/domain/errors.js';
import {
  SHEET_SHARE_REPOSITORY_PORT,
  type SheetCampaignShareRecord,
  type SheetShareLinkRecord,
  type SheetSharePermission,
  type SheetShareRepositoryPort,
  type SheetSharesOverview
} from '../../shared/domain/ports.js';
import { fingerprint, hash, normalizeDocument } from '../../shared/infra/documents.js';

const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

function assertUuid(value: unknown, message = 'Identificador inválido.'): string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new AppError(400, 'invalid_id', message);
  }
  return value;
}

function validatePermission(value: unknown): SheetSharePermission {
  if (value !== 'view' && value !== 'edit') {
    throw new AppError(400, 'invalid_permission', 'Permissão deve ser "view" ou "edit".');
  }
  return value;
}

function validateLabel(value: unknown): string {
  if (value == null || value === '') return '';
  if (typeof value !== 'string') {
    throw new AppError(400, 'invalid_label', 'Rótulo inválido.');
  }
  const trimmed = value.trim();
  if (trimmed.length > 120) {
    throw new AppError(400, 'invalid_label', 'Rótulo deve ter até 120 caracteres.');
  }
  return trimmed;
}

function validateExpiresAt(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') {
    throw new AppError(400, 'invalid_expiration', 'Data de expiração inválida.');
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || timestamp <= Date.now()) {
    throw new AppError(400, 'invalid_expiration', 'A data de expiração deve estar no futuro.');
  }
  return new Date(timestamp).toISOString();
}

function validateToken(value: unknown): string {
  if (typeof value !== 'string' || !TOKEN_PATTERN.test(value)) {
    throw new AppError(404, 'share_not_found', 'Link de compartilhamento inválido.');
  }
  return value;
}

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
export class SheetSharesService {
  constructor(
    @Inject(SHEET_SHARE_REPOSITORY_PORT) private readonly repository: SheetShareRepositoryPort
  ) {}

  async getOverview(ownerId: string, sheetId: string): Promise<SheetSharesOverview> {
    const overview = await this.repository.getOverview(ownerId, sheetId);
    if (!overview) throw missing();
    return overview;
  }

  async upsertCampaignShare(
    ownerId: string,
    sheetId: string,
    body: Record<string, unknown>
  ): Promise<SheetCampaignShareRecord> {
    const campaignId = assertUuid(body.campaignId, 'Campanha inválida.');
    const targetUserId = assertUuid(body.targetUserId, 'Usuário inválido.');
    if (targetUserId === ownerId) {
      throw new AppError(400, 'invalid_target', 'Você já é o dono desta ficha.');
    }
    const permission = validatePermission(body.permission);
    const saved = await this.repository.upsertCampaignShare(ownerId, {
      id: randomUUID(),
      sheetId,
      campaignId,
      targetUserId,
      permission
    });
    if (!saved) {
      throw new AppError(
        404,
        'share_target_unavailable',
        'Ficha não encontrada ou usuário não participa da campanha selecionada.'
      );
    }
    return saved;
  }

  async revokeCampaignShare(ownerId: string, sheetId: string, shareId: string): Promise<void> {
    const revoked = await this.repository.revokeCampaignShare(ownerId, sheetId, shareId);
    if (!revoked) throw missing();
  }

  async createLink(
    ownerId: string,
    sheetId: string,
    body: Record<string, unknown>
  ): Promise<SheetShareLinkRecord & { token: string }> {
    const permission = validatePermission(body.permission);
    const label = validateLabel(body.label);
    const expiresAt = validateExpiresAt(body.expiresAt);
    const token = randomBytes(32).toString('base64url');
    const created = await this.repository.createLink(ownerId, {
      id: randomUUID(),
      sheetId,
      tokenHash: hash(token),
      permission,
      label,
      expiresAt
    });
    if (created === 'limit') {
      throw new AppError(
        400,
        'share_link_limit',
        'Limite de links ativos atingido para esta ficha. Revogue um link antigo antes de criar outro.'
      );
    }
    if (!created) throw missing();
    return { ...created, token };
  }

  async updateLink(
    ownerId: string,
    sheetId: string,
    linkId: string,
    body: Record<string, unknown>
  ): Promise<SheetShareLinkRecord> {
    const patch: { permission?: SheetSharePermission; label?: string } = {};
    if (body.permission !== undefined) patch.permission = validatePermission(body.permission);
    if (body.label !== undefined) patch.label = validateLabel(body.label);
    if (patch.permission === undefined && patch.label === undefined) {
      throw new AppError(400, 'invalid_patch', 'Informe a permissão ou o rótulo para atualizar.');
    }
    const updated = await this.repository.updateLink(ownerId, sheetId, linkId, patch);
    if (!updated) throw missing();
    return updated;
  }

  async revokeLink(ownerId: string, sheetId: string, linkId: string): Promise<void> {
    const revoked = await this.repository.revokeLink(ownerId, sheetId, linkId);
    if (!revoked) throw missing();
  }

  async getSharedByToken(tokenInput: string, authenticated: boolean) {
    const token = validateToken(tokenInput);
    const lookup = await this.repository.resolveLink(hash(token));
    if (lookup.status === 'not_found') {
      throw new AppError(404, 'share_not_found', 'Link de compartilhamento não encontrado.');
    }
    if (lookup.status === 'revoked') {
      throw new AppError(410, 'share_revoked', 'Este link de compartilhamento foi revogado.');
    }
    if (lookup.status === 'expired') {
      throw new AppError(410, 'share_expired', 'Este link de compartilhamento expirou.');
    }
    if (lookup.permission === 'edit' && !authenticated) {
      throw new AppError(
        401,
        'auth_required',
        'Faça login na sua conta para abrir e editar esta ficha compartilhada.'
      );
    }
    return {
      ...lookup.sheet,
      sharePermission: lookup.permission,
      shareLabel: lookup.label,
      shareExpiresAt: lookup.expiresAt
    };
  }

  async getSharedPortraitByToken(tokenInput: string, authenticated: boolean): Promise<string | null> {
    const token = validateToken(tokenInput);
    const lookup = await this.repository.resolveLinkPortrait(hash(token));
    if (lookup.status === 'not_found') {
      throw new AppError(404, 'share_not_found', 'Link de compartilhamento não encontrado.');
    }
    if (lookup.status === 'revoked') {
      throw new AppError(410, 'share_revoked', 'Este link de compartilhamento foi revogado.');
    }
    if (lookup.status === 'expired') {
      throw new AppError(410, 'share_expired', 'Este link de compartilhamento expirou.');
    }
    if (lookup.status !== 'active') {
      throw new AppError(404, 'share_not_found', 'Link de compartilhamento não encontrado.');
    }
    if (lookup.permission === 'edit' && !authenticated) {
      throw new AppError(401, 'auth_required', 'Faça login para acessar esta ficha compartilhada.');
    }
    return lookup.photo;
  }

  async updateSharedByToken(tokenInput: string, input: Record<string, unknown>) {
    const token = validateToken(tokenInput);
    let document;
    try {
      document = normalizeDocument(input.document);
    } catch {
      throw new AppError(400, 'invalid_document', 'Documento inválido ou incompatível.');
    }
    const title = document.character.info.name || 'Sem título';
    if (typeof title !== 'string' || title.length > 200) {
      throw new AppError(400, 'invalid_title', 'Nome deve ter até 200 caracteres.');
    }
    const systemId = document.character.systemId || document.character.skillTables?.activeId || 'dnd5e';
    const result = await this.repository.updateByLink(hash(token), {
      document,
      title,
      schemaVersion: document.character.schemaVersion,
      systemId,
      fingerprint: fingerprint(document),
      revision: validateRevision(input.revision),
      mutation: validateKey(input.mutation)
    });
    if (result.status === 'not_found') {
      throw new AppError(404, 'share_not_found', 'Link de compartilhamento não encontrado.');
    }
    if (result.status === 'revoked') {
      throw new AppError(410, 'share_revoked', 'Este link de compartilhamento foi revogado.');
    }
    if (result.status === 'expired') {
      throw new AppError(410, 'share_expired', 'Este link de compartilhamento expirou.');
    }
    if (result.status === 'forbidden') {
      throw new AppError(403, 'share_read_only', 'Este link permite apenas visualização.');
    }
    if (result.status === 'invalid_system') {
      throw new AppError(400, 'invalid_system', 'Sistema incompatível com a ficha compartilhada.');
    }
    if (result.status === 'conflict') throw conflict();
    if (result.status !== 'updated') throw conflict();
    return {
      ...result.sheet,
      sharePermission: 'edit' as const
    };
  }
}
