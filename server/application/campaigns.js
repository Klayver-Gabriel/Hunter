import { randomBytes } from 'node:crypto';
import { AppError } from '../domain/errors.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const invitePattern = /^[A-Za-z0-9_-]{43}$/;
const token = () => randomBytes(32).toString('base64url');
const missing = () => new AppError(404, 'not_found', 'Campanha não encontrada.');

export function createCampaigns({ repository, newId, hash, newToken = token }) {
  function campaignId(value) { if (typeof value !== 'string' || !uuid.test(value)) throw missing(); return value; }
  return {
    list: userId => repository.list(userId),
    async get(userId, id) { const result = await repository.get(userId, campaignId(id)); if (!result) throw missing(); return result; },
    async create(userId, input) {
      const title = typeof input?.title === 'string' ? input.title.trim() : '';
      if (!title || title.length > 120) throw new AppError(400, 'invalid_campaign', 'Informe um nome de até 120 caracteres.');
      const invite = newToken();
      const campaign = await repository.create(userId, { id: newId(), title, inviteHash: hash(invite) });
      return { ...campaign, invite };
    },
    async rotateInvite(userId, id) {
      const invite = newToken(), campaign = await repository.rotateInvite(userId, campaignId(id), hash(invite));
      if (!campaign) throw missing();
      return { invite };
    },
    async requestJoin(userId, value) {
      if (typeof value !== 'string' || !invitePattern.test(value)) throw missing();
      const result = await repository.requestJoin(userId, hash(value), newId());
      if (!result) throw missing();
      return result;
    },
    async decideRequest(userId, id, requestId, decision) {
      campaignId(id);
      if (typeof requestId !== 'string' || !uuid.test(requestId) || !['approve', 'reject'].includes(decision)) {
        throw new AppError(400, 'invalid_request', 'Solicitação inválida.');
      }
      const result = await repository.decideRequest(userId, id, requestId, decision);
      if (!result) throw missing();
      if (result === 'stale') throw new AppError(409, 'request_changed', 'Esta solicitação já foi respondida. Atualize a campanha.');
      return result;
    },
    async linkCharacter(userId, id, sheetId) {
      campaignId(id);
      if (typeof sheetId !== 'string' || !uuid.test(sheetId)) throw missing();
      if (!await repository.linkCharacter(userId, id, sheetId)) throw missing();
      return { ok: true };
    },
    async unlinkCharacter(userId, id, sheetId) {
      campaignId(id);
      if (typeof sheetId !== 'string' || !uuid.test(sheetId)) throw missing();
      if (!await repository.unlinkCharacter(userId, id, sheetId)) throw missing();
      return { ok: true };
    },
    async removeMember(userId, id, memberId) {
      campaignId(id);
      if (typeof memberId !== 'string' || !uuid.test(memberId)) throw missing();
      if (!await repository.removeMember(userId, id, memberId)) throw missing();
      return { ok: true };
    },
    async leave(userId, id) {
      campaignId(id);
      const left = await repository.leave(userId, id);
      if (!left) throw missing();
      return { ok: true };
    },
    async remove(userId, id) {
      campaignId(id);
      if (!await repository.remove(userId, id)) throw missing();
      return { ok: true };
    }
  };
}
