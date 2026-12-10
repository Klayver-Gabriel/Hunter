import { randomBytes, randomUUID } from 'node:crypto';
import { createDefaultSystems } from '@cheets/core';

export function createMockCloudData() {
  return {
    records: new Map(), systems: new Map(createDefaultSystems().map(system => [system.id, system])),
    campaigns: new Map(), users: new Map(), links: new Set(), joinRequests: new Map(),
    sheetSequence: 0, systemSequence: 0
  };
}

export async function mockCloud(page, sharedData = createMockCloudData(), initialUser = { id: 'account-a', name: 'Conta A' }) {
  const data = sharedData;
  let user = initialUser;
  const state = {
    ...data, sharedData: data, fail: null, writes: 0,
    get user() { return user; }, set user(value) { user = value; },
    get systems() { return data.systems; }, set systems(value) { data.systems = value; }
  };
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    const send = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/session') return send(200, { enabled: true, user, csrf: 'csrf' });
    if (url.pathname === '/api/events') return route.abort();
    if (!user) return send(401, { error: { code: 'session_expired', message: 'Entre novamente.' } });
    data.users.set(user.id, user);
    if (request.headers()['x-account-id'] && request.headers()['x-account-id'] !== user.id) return send(409, { error: { code: 'account_changed', message: 'A conta mudou.' } });
    if (url.pathname === '/api/logout') { user = null; return send(200, { ok: true }); }
    if (url.pathname === '/api/systems' && method === 'GET') return send(200, { systems: [...data.systems.values()] });
    const input = method === 'GET' ? null : request.postDataJSON();
    if (state.fail && ['PUT', 'POST'].includes(method)) return send(state.fail, { error: { code: state.fail === 409 ? 'conflict' : 'unavailable', message: 'Falha simulada.' } });

    if (url.pathname === '/api/campaigns' && method === 'GET') {
      const campaigns = [...data.campaigns.values()].filter(campaign => campaign.ownerId === user.id || campaign.members.has(user.id)).map(campaign => ({
        id: campaign.id, title: campaign.title, ownerId: campaign.ownerId,
        role: campaign.ownerId === user.id ? 'master' : 'member', memberCount: campaign.members.size + 1
      }));
      const visibleCampaignIds = new Set(campaigns.map(campaign => campaign.id));
      const links = [...data.links].map(key => key.split(':')).filter(([campaignId, sheetId]) => {
        const entry = data.records.get(sheetId); return visibleCampaignIds.has(campaignId) && entry?.ownerId === user.id;
      }).map(([campaignId, sheetId]) => ({ campaignId, sheetId }));
      const requests = [...data.joinRequests.values()].filter(item => item.userId === user.id && item.status === 'pending')
        .map(item => ({ id: item.id, campaignId: item.campaignId, title: data.campaigns.get(item.campaignId)?.title, status: item.status }));
      return send(200, { campaigns, links, requests });
    }
    if (url.pathname === '/api/campaigns' && method === 'POST') {
      const id = randomUUID(), invite = randomBytes(32).toString('base64url');
      data.campaigns.set(id, { id, title: input.title, ownerId: user.id, invite, members: new Map(), requests: new Map() });
      state.writes++;
      return send(201, { id, title: input.title, ownerId: user.id, role: 'master', memberCount: 1, invite });
    }
    const inviteRequest = url.pathname.match(/^\/api\/campaign-invites\/([A-Za-z0-9_-]{43})\/request$/);
    if (inviteRequest && method === 'POST') {
      const campaign = [...data.campaigns.values()].find(item => item.invite === inviteRequest[1]);
      if (!campaign) return send(404, { error: { code: 'not_found', message: 'Convite não encontrado.' } });
      if (campaign.ownerId === user.id || campaign.members.has(user.id)) return send(200, { campaignId: campaign.id, status: 'member' });
      let joinRequest = campaign.requests.get(user.id);
      if (!joinRequest) joinRequest = { id: randomUUID(), campaignId: campaign.id, userId: user.id, name: user.name, status: 'pending' };
      joinRequest.status = 'pending'; campaign.requests.set(user.id, joinRequest); data.joinRequests.set(joinRequest.id, joinRequest);
      return send(200, { campaignId: campaign.id, status: 'pending' });
    }
    const campaignMatch = url.pathname.match(/^\/api\/campaigns\/([^/]+)(?:\/(.*))?$/);
    if (campaignMatch) {
      const [, campaignId, action] = campaignMatch, campaign = data.campaigns.get(campaignId);
      if (!campaign) return send(404, { error: { code: 'not_found', message: 'Campanha não encontrada.' } });
      const isMaster = campaign.ownerId === user.id, isMember = campaign.members.has(user.id);
      if (!isMaster && !isMember) return send(404, { error: { code: 'not_found', message: 'Campanha não encontrada.' } });
      if (!action && method === 'GET') {
        const members = [{ ...data.users.get(campaign.ownerId), role: 'master' }, ...[...campaign.members.values()].map(member => ({ ...member, role: 'member' }))];
        const characters = [...data.links].filter(key => key.startsWith(`${campaignId}:`)).map(key => data.records.get(key.slice(campaignId.length + 1)))
          .filter(Boolean).map(entry => ({ id: entry.id, title: entry.title, systemId: entry.document.character.systemId || 'dnd5e', systemTitle: entry.systemTitle,
            ownerId: entry.ownerId, ownerName: entry.ownerName, canEdit: entry.ownerId === user.id || isMaster }));
        const joinRequests = isMaster ? [...campaign.requests.values()].filter(item => item.status === 'pending').map(({ id, userId, name, createdAt }) => ({ id, userId, name, createdAt })) : [];
        return send(200, { id: campaign.id, title: campaign.title, ownerId: campaign.ownerId, role: isMaster ? 'master' : 'member', members, characters, joinRequests });
      }
      if (action === 'invite' && method === 'POST' && isMaster) {
        campaign.invite = randomBytes(32).toString('base64url'); return send(200, { invite: campaign.invite });
      }
      const requestMatch = action?.match(/^requests\/([^/]+)$/);
      if (requestMatch && method === 'POST' && isMaster) {
        const joinRequest = campaign.requests.get([...campaign.requests.keys()].find(id => campaign.requests.get(id).id === requestMatch[1]));
        if (!joinRequest) return send(404, { error: { code: 'not_found', message: 'Solicitação não encontrada.' } });
        joinRequest.status = input.decision === 'approve' ? 'approved' : 'rejected';
        if (input.decision === 'approve') campaign.members.set(joinRequest.userId, data.users.get(joinRequest.userId));
        return send(200, { status: joinRequest.status });
      }
      const characterMatch = action?.match(/^characters\/([^/]+)$/);
      if (characterMatch) {
        const key = `${campaignId}:${characterMatch[1]}`, entry = data.records.get(characterMatch[1]);
        if (method === 'POST' && entry?.ownerId === user.id) { data.links.add(key); return send(200, { ok: true }); }
        if (method === 'DELETE' && entry && (entry.ownerId === user.id || isMaster)) { data.links.delete(key); return send(200, { ok: true }); }
      }
      const memberMatch = action?.match(/^members\/(me|[^/]+)$/);
      if (memberMatch && method === 'DELETE') {
        const memberId = memberMatch[1] === 'me' ? user.id : memberMatch[1];
        if (memberMatch[1] !== 'me' && !isMaster || memberId === campaign.ownerId) return send(404, { error: { code: 'not_found', message: 'Jogador não encontrado.' } });
        campaign.members.delete(memberId);
        for (const key of [...data.links]) if (key.startsWith(`${campaignId}:`) && data.records.get(key.slice(campaignId.length + 1))?.ownerId === memberId) data.links.delete(key);
        return send(200, { ok: true });
      }
      if (!action && method === 'DELETE' && isMaster) { data.campaigns.delete(campaignId); for (const key of [...data.links]) if (key.startsWith(`${campaignId}:`)) data.links.delete(key); return send(200, { ok: true }); }
      return send(404, { error: { code: 'not_found', message: 'Ação não encontrada.' } });
    }

    const systemMatch = url.pathname.match(/^\/api\/systems\/([^/]+)$/);
    if (url.pathname === '/api/systems' && method === 'POST') {
      const id = `sys_${++data.systemSequence}`, system = { id, title: input.title, revision: 1, config: input.config };
      data.systems.set(id, system); state.writes++; return send(201, system);
    }
    if (systemMatch) {
      const id = systemMatch[1], current = data.systems.get(id);
      if (!current) return send(404, { error: { code: 'not_found', message: 'Sistema não encontrado.' } });
      if (method === 'PUT') {
        if (current.revision !== input.revision) return send(409, { error: { code: 'conflict', message: 'Conflito.' } });
        const updated = { ...current, title: input.title, config: input.config, revision: current.revision + 1 };
        data.systems.set(id, updated); state.writes++; return send(200, updated);
      }
      if (method === 'DELETE') { data.systems.delete(id); return send(200, { ok: true }); }
    }
    if (/^\/api\/sheets\/[^/]+\/portrait$/.test(url.pathname)) return route.fulfill({ status: 204, body: '' });
    if (url.pathname === '/api/sheets' && method === 'GET') return send(200, { sheets: [...data.records.values()].filter(entry => entry.ownerId === user.id).map(({ document, ...metadata }) => ({ ...metadata,
      systemId: document.character.systemId || document.character.skillTables?.activeId || 'dnd5e', hasPortrait: Boolean(document.character.info.photo) })) });
    if (url.pathname === '/api/sheets' && method === 'POST') {
      state.writes++;
      const id = String(++data.sheetSequence), entry = { id, ownerId: user.id, ownerName: user.name, revision: 1,
        title: input.document.character.info.name || 'Sem título', document: input.document, canEdit: true };
      data.records.set(id, entry); return send(201, entry);
    }
    const sheetMatch = url.pathname.match(/^\/api\/sheets\/([^/]+)$/);
    if (sheetMatch) {
      const id = sheetMatch[1], current = data.records.get(id);
      if (!current) return send(404, { error: { code: 'not_found', message: 'Não encontrada.' } });
      const sharedCampaign = [...data.links].map(key => key.split(':')).filter(([, sheetId]) => sheetId === id)
        .map(([campaignId]) => data.campaigns.get(campaignId)).find(campaign => campaign && (campaign.ownerId === user.id || campaign.members.has(user.id)));
      const canRead = current.ownerId === user.id || Boolean(sharedCampaign);
      const canEdit = current.ownerId === user.id || sharedCampaign?.ownerId === user.id;
      if (!canRead) return send(404, { error: { code: 'not_found', message: 'Não encontrada.' } });
      if (method === 'GET') return send(200, { ...current, canEdit });
      if (method === 'PUT') {
        if (!canEdit) return send(404, { error: { code: 'not_found', message: 'Não encontrada.' } });
        if (current.lastMutation === input.mutation && current.lastBaseRevision === input.revision
          && JSON.stringify(current.document) === JSON.stringify(input.document)) return send(200, current);
        if (current.revision !== input.revision) return send(409, { error: { code: 'conflict', message: 'Conflito.' } });
        state.writes++;
        const entry = { ...current, document: input.document, title: input.document.character.info.name || 'Sem título',
          revision: current.revision + 1, lastMutation: input.mutation, lastBaseRevision: input.revision };
        data.records.set(id, entry); return send(200, { ...entry, canEdit });
      }
      if (method === 'DELETE') {
        if (current.ownerId !== user.id) return send(404, { error: { code: 'not_found', message: 'Não encontrada.' } });
        data.records.delete(id); return send(200, { ok: true });
      }
    }
    return send(404, { error: { code: 'not_found', message: 'Não encontrada.' } });
  });
  return state;
}
