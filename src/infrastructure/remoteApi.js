export class ApiError extends Error {
  constructor(status, code, message, retryAfter) { super(message); Object.assign(this, { status, code, retryAfter }); }
}
/** Requests include the account identity bound to this adapter. */
export function createRemoteApi({ user, csrf, fetcher = fetch }) {
  let token = csrf, disposed = false;
  const controllers = new Set();
  const eventSources = new Set();
  async function request(path, method = 'GET', body) {
    if (disposed) throw new ApiError(401, 'session_expired', 'Sessão encerrada.');
    const controller = new AbortController(); controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetcher(path, { method, credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        headers: { 'X-Account-ID': user.id, ...(method !== 'GET' ? { 'Content-Type': 'application/json', 'X-CSRF-Token': token } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}) });
      const data = await response.json();
      if (!response.ok) throw new ApiError(response.status, data.error?.code, data.error?.message || 'Falha na conexão.', Number(response.headers.get('Retry-After')) || 0);
      if (disposed) throw new ApiError(401, 'session_expired', 'Sessão encerrada.');
      return data;
    } finally { clearTimeout(timeout); controllers.delete(controller); }
  }
  return {
    list: async () => (await request('/api/sheets')).sheets,
    listCampaigns: () => request('/api/campaigns'),
    getCampaign: id => request(`/api/campaigns/${encodeURIComponent(id)}`),
    createCampaign: input => request('/api/campaigns', 'POST', input),
    rotateCampaignInvite: id => request(`/api/campaigns/${encodeURIComponent(id)}/invite`, 'POST', {}),
    requestCampaignJoin: invite => request(`/api/campaign-invites/${encodeURIComponent(invite)}/request`, 'POST', {}),
    decideCampaignRequest: (campaignId, requestId, decision) => request(`/api/campaigns/${encodeURIComponent(campaignId)}/requests/${encodeURIComponent(requestId)}`, 'POST', { decision }),
    linkCampaignCharacter: (campaignId, sheetId) => request(`/api/campaigns/${encodeURIComponent(campaignId)}/characters/${encodeURIComponent(sheetId)}`, 'POST', {}),
    unlinkCampaignCharacter: (campaignId, sheetId) => request(`/api/campaigns/${encodeURIComponent(campaignId)}/characters/${encodeURIComponent(sheetId)}`, 'DELETE', {}),
    removeCampaignMember: (campaignId, memberId) => request(`/api/campaigns/${encodeURIComponent(campaignId)}/members/${encodeURIComponent(memberId)}`, 'DELETE', {}),
    leaveCampaign: campaignId => request(`/api/campaigns/${encodeURIComponent(campaignId)}/members/me`, 'DELETE', {}),
    removeCampaign: id => request(`/api/campaigns/${encodeURIComponent(id)}`, 'DELETE', {}),
    listSystems: async () => (await request('/api/systems')).systems,
    createSystem: input => request('/api/systems', 'POST', input),
    updateSystem: (id, input) => request(`/api/systems/${encodeURIComponent(id)}`, 'PUT', input),
    deleteSystem: (id, input) => request(`/api/systems/${encodeURIComponent(id)}`, 'DELETE', input),
    listThemes: () => request('/api/themes'),
    saveTheme: theme => request(`/api/themes/${encodeURIComponent(theme.id)}`, 'PUT', theme),
    deleteTheme: id => request(`/api/themes/${encodeURIComponent(id)}`, 'DELETE', {}),
    saveThemePreferences: prefs => request('/api/themes/preferences', 'PUT', prefs),
    shareTheme: input => request('/api/themes/share', 'POST', input),
    listSharedThemes: async () => (await request('/api/themes/share')).shares,
    revokeSharedTheme: shareId => request(`/api/themes/share/${encodeURIComponent(shareId)}`, 'DELETE', {}),
    portraitUrl: id => `/api/sheets/${encodeURIComponent(id)}/portrait`,
    get: id => request(`/api/sheets/${encodeURIComponent(id)}`),
    create: input => request('/api/sheets', 'POST', input),
    update: (id, input) => request(`/api/sheets/${encodeURIComponent(id)}`, 'PUT', input),
    remove: (id, input) => request(`/api/sheets/${encodeURIComponent(id)}`, 'DELETE', input),
    logout: () => request('/api/logout', 'POST', {}),
    cancelPending() { for (const controller of controllers) controller.abort(); controllers.clear(); },
    renew(next) {
      if (next.user?.id !== user.id) throw new ApiError(409, 'account_changed', 'Entre na conta que iniciou esta edição.');
      token = next.csrf;
    },
    subscribeEvents(onUpdate, onSync = () => {}, onExpired = () => {}) {
      const source = new EventSource('/api/events'); eventSources.add(source);
      source.addEventListener('update', event => { try { onUpdate(JSON.parse(event.data)); } catch { /* Reconnect sync reloads authoritative state. */ } });
      source.addEventListener('sync', onSync);
      source.addEventListener('auth-expired', onExpired);
      return () => { source.close(); eventSources.delete(source); };
    },
    dispose() { disposed = true; for (const controller of controllers) controller.abort(); controllers.clear(); for (const source of eventSources) source.close(); eventSources.clear(); }
  };
}
export async function readRemoteSession(fetcher = fetch) {
  const response = await fetcher('/api/session', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(5000) });
  if (response.status === 404) return { enabled: false, user: null };
  if (!response.ok) throw Error('Conexão remota indisponível.');
  return response.json();
}

export async function fetchSharedTheme(shareId, fetcher = fetch) {
  const response = await fetcher(`/api/shared-themes/${encodeURIComponent(shareId)}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(8000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error?.code, data.error?.message || 'Tema compartilhado não encontrado.');
  return data;
}
