import { randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../shared/domain/errors.js';
import { CAMPAIGN_REPOSITORY_PORT, type CampaignRepositoryPort } from '../../shared/domain/ports.js';
import { hash } from '../../shared/infra/documents.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const INVITE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const missingCampaign = (): AppError => new AppError(404, 'not_found', 'Campanha não encontrada.');

@Injectable()
export class CampaignsService {
  constructor(
    @Inject(CAMPAIGN_REPOSITORY_PORT) private readonly repository: CampaignRepositoryPort
  ) {}

  private assertCampaignId(value: string): string {
    if (typeof value !== 'string' || !UUID_PATTERN.test(value)) throw missingCampaign();
    return value;
  }

  list(userId: string): Promise<{ campaigns: unknown[]; links: unknown[]; requests: unknown[] }> {
    return this.repository.list(userId);
  }

  async get(userId: string, id: string): Promise<Record<string, unknown>> {
    const result = await this.repository.get(userId, this.assertCampaignId(id));
    if (!result) throw missingCampaign();
    return result;
  }

  async create(userId: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const title = typeof input?.title === 'string' ? input.title.trim() : '';
    if (!title || title.length > 120) {
      throw new AppError(400, 'invalid_campaign', 'Informe um nome de até 120 caracteres.');
    }
    const invite = randomBytes(32).toString('base64url');
    const campaign = await this.repository.create(userId, {
      id: randomUUID(),
      title,
      inviteHash: hash(invite)
    });
    return { ...campaign, invite };
  }

  async rotateInvite(userId: string, id: string): Promise<{ invite: string }> {
    const invite = randomBytes(32).toString('base64url');
    const campaign = await this.repository.rotateInvite(userId, this.assertCampaignId(id), hash(invite));
    if (!campaign) throw missingCampaign();
    return { invite };
  }

  async requestJoin(userId: string, inviteToken: string): Promise<{ campaignId: string; status: string }> {
    if (typeof inviteToken !== 'string' || !INVITE_PATTERN.test(inviteToken)) throw missingCampaign();
    const result = await this.repository.requestJoin(userId, hash(inviteToken), randomUUID());
    if (!result) throw missingCampaign();
    return result;
  }

  async decideRequest(
    userId: string,
    id: string,
    requestId: string,
    decision: unknown
  ): Promise<{ status: string }> {
    this.assertCampaignId(id);
    if (
      typeof requestId !== 'string' ||
      !UUID_PATTERN.test(requestId) ||
      (decision !== 'approve' && decision !== 'reject')
    ) {
      throw new AppError(400, 'invalid_request', 'Solicitação inválida.');
    }
    const result = await this.repository.decideRequest(userId, id, requestId, decision);
    if (!result) throw missingCampaign();
    if (result === 'stale') {
      throw new AppError(409, 'request_changed', 'Esta solicitação já foi respondida. Atualize a campanha.');
    }
    return result;
  }

  async linkCharacter(userId: string, id: string, sheetId: string): Promise<{ ok: true }> {
    this.assertCampaignId(id);
    if (typeof sheetId !== 'string' || !UUID_PATTERN.test(sheetId)) throw missingCampaign();
    if (!(await this.repository.linkCharacter(userId, id, sheetId))) throw missingCampaign();
    return { ok: true };
  }

  async unlinkCharacter(userId: string, id: string, sheetId: string): Promise<{ ok: true }> {
    this.assertCampaignId(id);
    if (typeof sheetId !== 'string' || !UUID_PATTERN.test(sheetId)) throw missingCampaign();
    if (!(await this.repository.unlinkCharacter(userId, id, sheetId))) throw missingCampaign();
    return { ok: true };
  }

  async removeMember(userId: string, id: string, memberId: string): Promise<{ ok: true }> {
    this.assertCampaignId(id);
    if (typeof memberId !== 'string' || !UUID_PATTERN.test(memberId)) throw missingCampaign();
    if (!(await this.repository.removeMember(userId, id, memberId))) throw missingCampaign();
    return { ok: true };
  }

  async leave(userId: string, id: string): Promise<{ ok: true }> {
    this.assertCampaignId(id);
    if (!(await this.repository.leave(userId, id))) throw missingCampaign();
    return { ok: true };
  }

  async remove(userId: string, id: string): Promise<{ ok: true }> {
    this.assertCampaignId(id);
    if (!(await this.repository.remove(userId, id))) throw missingCampaign();
    return { ok: true };
  }
}
