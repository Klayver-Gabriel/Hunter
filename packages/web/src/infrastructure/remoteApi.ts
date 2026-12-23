import type {
  RemoteSheetApi,
  RemoteSheetEntry,
  RemoteThemeApiPort,
  RollExecutionResult,
  SharedThemeRecord,
  SheetDocument,
  SystemProfile,
  ThemeDefinition
} from '@cheets/core';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly retryAfter: number;

  constructor(status: number, code: string | undefined, message: string, retryAfter = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export interface RemoteSessionInfo {
  enabled: boolean;
  user: { id: string; name: string } | null;
  csrf?: string;
  unavailable?: boolean;
}

export interface SheetListItem {
  id: string;
  title: string;
  schemaVersion: number;
  revision: number;
  systemId: string;
  createdAt: string;
  updatedAt: string;
  hasPortrait?: boolean;
}

export interface SharedSheetListItem extends SheetListItem {
  ownerName: string;
  campaignId: string;
  campaignTitle: string;
  permission: 'view' | 'edit';
  canEdit: boolean;
}

export interface SheetCampaignShareItem {
  id: string;
  sheetId: string;
  campaignId: string;
  campaignTitle: string;
  targetUserId: string;
  targetUserName: string;
  permission: 'view' | 'edit';
  createdAt: string;
  updatedAt: string;
}

export interface SheetShareLinkItem {
  id: string;
  sheetId: string;
  permission: 'view' | 'edit';
  label: string;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SheetSharesOverviewResponse {
  sheetId: string;
  campaignShares: SheetCampaignShareItem[];
  links: SheetShareLinkItem[];
  campaigns: Array<{
    id: string;
    title: string;
    members: Array<{ id: string; name: string; role: 'master' | 'member' }>;
  }>;
}

export interface CampaignSummary {
  id: string;
  title: string;
  ownerId: string;
  role: 'master' | 'member';
  memberCount: number;
}

export interface CampaignListResponse {
  campaigns: CampaignSummary[];
  links: Array<{ campaignId: string; sheetId: string }>;
  requests: Array<{ id: string; campaignId: string; title: string; status: string }>;
}

export interface CampaignRoomDetail extends CampaignSummary {
  members: Array<{ id: string; name: string; role: 'master' | 'member' }>;
  characters: Array<{
    id: string;
    title: string;
    systemId: string;
    systemTitle?: string;
    ownerId: string;
    ownerName: string;
    hasPortrait?: boolean;
    canEdit: boolean;
  }>;
  joinRequests: Array<{ id: string; userId: string; name: string; createdAt: string }>;
}

export interface SheetRollBroadcastEvent {
  rollId: string;
  sheetId: string;
  rollerId: string;
  rollerName: string;
  characterName: string;
  targetId: string;
  targetLabel: string;
  rollKind?: 'test' | 'attack' | 'damage';
  formula: string;
  dice: Array<{ sides: number; value: number; sign: 1 | -1; kept?: boolean; sourceLabel?: string }>;
  modifier: number;
  modifierLabel: string;
  appliedModifications?: Array<{
    id: string;
    name: string;
    source: string;
    numericBonus: number;
    diceExpression?: string;
  }>;
  critical?: {
    outcome: 'none' | 'critical_success' | 'critical_failure';
    label: string;
    ruleUsed: string;
    reason: string;
  };
  total: number;
  timestamp: string;
}

export interface RemoteApiClient extends RemoteSheetApi, RemoteThemeApiPort {
  list(): Promise<SheetListItem[]>;
  listSharedSheets(): Promise<SharedSheetListItem[]>;
  broadcastSheetRoll(sheetId: string, roll: RollExecutionResult): Promise<SheetRollBroadcastEvent>;
  getSheetShares(sheetId: string): Promise<SheetSharesOverviewResponse>;
  upsertSheetShare(
    sheetId: string,
    input: { campaignId: string; targetUserId: string; permission: 'view' | 'edit' }
  ): Promise<SheetCampaignShareItem>;
  revokeSheetShare(sheetId: string, shareId: string): Promise<{ ok: true }>;
  createSheetShareLink(
    sheetId: string,
    input: { permission: 'view' | 'edit'; label?: string; expiresAt?: string | null }
  ): Promise<SheetShareLinkItem & { token: string }>;
  updateSheetShareLink(
    sheetId: string,
    linkId: string,
    input: { permission?: 'view' | 'edit'; label?: string }
  ): Promise<SheetShareLinkItem>;
  revokeSheetShareLink(sheetId: string, linkId: string): Promise<{ ok: true }>;
  listCampaigns(): Promise<CampaignListResponse>;
  getCampaign(id: string): Promise<CampaignRoomDetail>;
  createCampaign(input: { title: string }): Promise<CampaignSummary & { invite: string }>;
  rotateCampaignInvite(id: string): Promise<{ invite: string }>;
  requestCampaignJoin(invite: string): Promise<{ campaignId: string; status: string }>;
  decideCampaignRequest(campaignId: string, requestId: string, decision: 'approve' | 'reject'): Promise<{ status: string }>;
  linkCampaignCharacter(campaignId: string, sheetId: string): Promise<{ ok: true }>;
  unlinkCampaignCharacter(campaignId: string, sheetId: string): Promise<{ ok: true }>;
  removeCampaignMember(campaignId: string, memberId: string): Promise<{ ok: true }>;
  leaveCampaign(campaignId: string): Promise<{ ok: true }>;
  removeCampaign(id: string): Promise<{ ok: true }>;
  listSystems(): Promise<SystemProfile[]>;
  createSystem(input: { title: string; config: SystemProfile['config'] }): Promise<SystemProfile>;
  updateSystem(id: string, input: { title: string; revision: number; config: SystemProfile['config'] }): Promise<SystemProfile>;
  deleteSystem(id: string, input: { revision: number }): Promise<{ ok: true }>;
  portraitUrl(id: string): string;
  logout(): Promise<{ ok: true }>;
  cancelPending(): void;
  renew(next: RemoteSessionInfo): void;
  subscribeEvents(
    onUpdate: (event: { type?: string; id?: string; revision?: number; payload?: unknown }) => void,
    onSync?: () => void,
    onExpired?: () => void
  ): () => void;
}

/** Requests include the account identity bound to this adapter. */
export function createRemoteApi({
  user,
  csrf,
  fetcher = fetch
}: {
  user: { id: string; name: string };
  csrf: string;
  fetcher?: typeof fetch;
}): RemoteApiClient {
  let token = csrf;
  let disposed = false;
  const controllers = new Set<AbortController>();
  const eventSources = new Set<EventSource>();

  async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    if (disposed) throw new ApiError(401, 'session_expired', 'Sessão encerrada.');
    const controller = new AbortController();
    controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetcher(path, {
        method,
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
        headers: {
          'X-Account-ID': user.id,
          ...(method !== 'GET' ? { 'Content-Type': 'application/json', 'X-CSRF-Token': token } : {})
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {})
      });
      const data = (await response.json()) as { error?: { code?: string; message?: string } } & T;
      if (!response.ok) {
        throw new ApiError(
          response.status,
          data.error?.code,
          data.error?.message || 'Falha na conexão.',
          Number(response.headers.get('Retry-After')) || 0
        );
      }
      if (disposed) throw new ApiError(401, 'session_expired', 'Sessão encerrada.');
      return data;
    } finally {
      clearTimeout(timeout);
      controllers.delete(controller);
    }
  }

  return {
    list: async () => (await request<{ sheets: SheetListItem[] }>('/api/sheets')).sheets,
    listSharedSheets: async () =>
      (await request<{ sheets: SharedSheetListItem[] }>('/api/sheets/shared')).sheets,
    broadcastSheetRoll: (sheetId, roll) =>
      request<SheetRollBroadcastEvent>(`/api/sheets/${encodeURIComponent(sheetId)}/rolls`, 'POST', roll),
    getSheetShares: sheetId =>
      request<SheetSharesOverviewResponse>(`/api/sheets/${encodeURIComponent(sheetId)}/shares`),
    upsertSheetShare: (sheetId, input) =>
      request<SheetCampaignShareItem>(`/api/sheets/${encodeURIComponent(sheetId)}/shares`, 'PUT', input),
    revokeSheetShare: (sheetId, shareId) =>
      request<{ ok: true }>(
        `/api/sheets/${encodeURIComponent(sheetId)}/shares/${encodeURIComponent(shareId)}`,
        'DELETE',
        {}
      ),
    createSheetShareLink: (sheetId, input) =>
      request<SheetShareLinkItem & { token: string }>(
        `/api/sheets/${encodeURIComponent(sheetId)}/share-links`,
        'POST',
        input
      ),
    updateSheetShareLink: (sheetId, linkId, input) =>
      request<SheetShareLinkItem>(
        `/api/sheets/${encodeURIComponent(sheetId)}/share-links/${encodeURIComponent(linkId)}`,
        'PATCH',
        input
      ),
    revokeSheetShareLink: (sheetId, linkId) =>
      request<{ ok: true }>(
        `/api/sheets/${encodeURIComponent(sheetId)}/share-links/${encodeURIComponent(linkId)}`,
        'DELETE',
        {}
      ),
    getByShareToken: token => request<RemoteSheetEntry>(`/api/shared-sheets/${encodeURIComponent(token)}`),
    updateByShareToken: (token, input) =>
      request<RemoteSheetEntry>(`/api/shared-sheets/${encodeURIComponent(token)}`, 'PUT', input),
    listCampaigns: () => request<CampaignListResponse>('/api/campaigns'),
    getCampaign: id => request<CampaignRoomDetail>(`/api/campaigns/${encodeURIComponent(id)}`),
    createCampaign: input => request<CampaignSummary & { invite: string }>('/api/campaigns', 'POST', input),
    rotateCampaignInvite: id => request<{ invite: string }>(`/api/campaigns/${encodeURIComponent(id)}/invite`, 'POST', {}),
    requestCampaignJoin: invite =>
      request<{ campaignId: string; status: string }>(`/api/campaign-invites/${encodeURIComponent(invite)}/request`, 'POST', {}),
    decideCampaignRequest: (campaignId, requestId, decision) =>
      request<{ status: string }>(
        `/api/campaigns/${encodeURIComponent(campaignId)}/requests/${encodeURIComponent(requestId)}`,
        'POST',
        { decision }
      ),
    linkCampaignCharacter: (campaignId, sheetId) =>
      request<{ ok: true }>(`/api/campaigns/${encodeURIComponent(campaignId)}/characters/${encodeURIComponent(sheetId)}`, 'POST', {}),
    unlinkCampaignCharacter: (campaignId, sheetId) =>
      request<{ ok: true }>(`/api/campaigns/${encodeURIComponent(campaignId)}/characters/${encodeURIComponent(sheetId)}`, 'DELETE', {}),
    removeCampaignMember: (campaignId, memberId) =>
      request<{ ok: true }>(`/api/campaigns/${encodeURIComponent(campaignId)}/members/${encodeURIComponent(memberId)}`, 'DELETE', {}),
    leaveCampaign: campaignId => request<{ ok: true }>(`/api/campaigns/${encodeURIComponent(campaignId)}/members/me`, 'DELETE', {}),
    removeCampaign: id => request<{ ok: true }>(`/api/campaigns/${encodeURIComponent(id)}`, 'DELETE', {}),
    listSystems: async () => (await request<{ systems: SystemProfile[] }>('/api/systems')).systems,
    createSystem: input => request<SystemProfile>('/api/systems', 'POST', input),
    updateSystem: (id, input) => request<SystemProfile>(`/api/systems/${encodeURIComponent(id)}`, 'PUT', input),
    deleteSystem: (id, input) => request<{ ok: true }>(`/api/systems/${encodeURIComponent(id)}`, 'DELETE', input),
    listThemes: () =>
      request<{ themes: ThemeDefinition[]; defaultThemeId: string; sheetThemes: Record<string, string> }>('/api/themes'),
    saveTheme: theme => request<ThemeDefinition>(`/api/themes/${encodeURIComponent(theme.id)}`, 'PUT', theme),
    deleteTheme: id => request<{ ok: true }>(`/api/themes/${encodeURIComponent(id)}`, 'DELETE', {}),
    saveThemePreferences: prefs => request('/api/themes/preferences', 'PUT', prefs),
    shareTheme: input => request<SharedThemeRecord>('/api/themes/share', 'POST', input),
    listSharedThemes: async () => (await request<{ shares: SharedThemeRecord[] }>('/api/themes/share')).shares,
    revokeSharedTheme: shareId => request<{ ok: true }>(`/api/themes/share/${encodeURIComponent(shareId)}`, 'DELETE', {}),
    portraitUrl: id => `/api/sheets/${encodeURIComponent(id)}/portrait`,
    get: id => request<RemoteSheetEntry>(`/api/sheets/${encodeURIComponent(id)}`),
    create: (input: { document: SheetDocument; key: string }) => request<RemoteSheetEntry>('/api/sheets', 'POST', input),
    update: (id: string, input: { document: SheetDocument; revision: number; mutation: string }) =>
      request<RemoteSheetEntry>(`/api/sheets/${encodeURIComponent(id)}`, 'PUT', input),
    remove: (id: string, input: { revision: number; mutation: string }) =>
      request<{ ok: true }>(`/api/sheets/${encodeURIComponent(id)}`, 'DELETE', input),
    logout: () => request<{ ok: true }>('/api/logout', 'POST', {}),
    cancelPending() {
      for (const controller of controllers) controller.abort();
      controllers.clear();
    },
    renew(next) {
      if (next.user?.id !== user.id) throw new ApiError(409, 'account_changed', 'Entre na conta que iniciou esta edição.');
      if (next.csrf) token = next.csrf;
    },
    subscribeEvents(onUpdate, onSync = () => {}, onExpired = () => {}) {
      const source = new EventSource('/api/events');
      eventSources.add(source);
      source.addEventListener('update', event => {
        try {
          onUpdate(JSON.parse((event as MessageEvent).data));
        } catch {
          /* Reconnect sync reloads authoritative state. */
        }
      });
      source.addEventListener('sync', () => onSync());
      source.addEventListener('auth-expired', () => onExpired());
      return () => {
        source.close();
        eventSources.delete(source);
      };
    },
    dispose() {
      disposed = true;
      for (const controller of controllers) controller.abort();
      controllers.clear();
      for (const source of eventSources) source.close();
      eventSources.clear();
    }
  };
}

export async function readRemoteSession(fetcher: typeof fetch = fetch): Promise<RemoteSessionInfo> {
  const response = await fetcher('/api/session', {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(5000)
  });
  if (response.status === 404) return { enabled: false, user: null };
  if (!response.ok) throw new Error('Conexão remota indisponível.');
  return (await response.json()) as RemoteSessionInfo;
}

export async function fetchSharedTheme(
  shareId: string,
  fetcher: typeof fetch = fetch
): Promise<{
  shareId: string;
  title: string;
  description: string;
  author: string;
  createdAt?: string;
  theme: ThemeDefinition;
}> {
  const response = await fetcher(`/api/shared-themes/${encodeURIComponent(shareId)}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(8000)
  });
  const data = (await response.json().catch(() => ({}))) as { error?: { code?: string; message?: string } } & {
    shareId: string;
    title: string;
    description: string;
    author: string;
    createdAt?: string;
    theme: ThemeDefinition;
  };
  if (!response.ok) {
    throw new ApiError(
      response.status,
      data.error?.code,
      data.error?.message || 'Tema compartilhado não encontrado.'
    );
  }
  return data;
}

export async function fetchSharedSheetByToken(
  token: string,
  fetcher: typeof fetch = fetch
): Promise<RemoteSheetEntry> {
  const response = await fetcher(`/api/shared-sheets/${encodeURIComponent(token)}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(10000)
  });
  const data = (await response.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
  } & RemoteSheetEntry;
  if (!response.ok) {
    throw new ApiError(
      response.status,
      data.error?.code,
      data.error?.message || 'Link de compartilhamento inválido ou indisponível.'
    );
  }
  return data;
}
