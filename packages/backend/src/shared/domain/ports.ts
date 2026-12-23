import type { SheetDocument, SystemProfile, ThemeDefinition } from '@cheets/core';
import type { ServerResponse } from 'node:http';
import type {
  DeadLetterRecord,
  EnqueueTaskOptions,
  TaskEnvelope,
  TaskType
} from './tasks.js';

export const APP_CONFIG = Symbol('APP_CONFIG');
export const PG_POOL = Symbol('PG_POOL');
export const STRUCTURED_LOGGER = Symbol('STRUCTURED_LOGGER');
export const TASK_QUEUE_PORT = Symbol('TASK_QUEUE_PORT');
export const OBJECT_STORAGE_PORT = Symbol('OBJECT_STORAGE_PORT');
export const RATE_LIMITER_PORT = Symbol('RATE_LIMITER_PORT');
export const EVENT_BUS_PORT = Symbol('EVENT_BUS_PORT');
export const IDENTITY_PROVIDER_PORT = Symbol('IDENTITY_PROVIDER_PORT');
export const AUTH_REPOSITORY_PORT = Symbol('AUTH_REPOSITORY_PORT');
export const SHEET_REPOSITORY_PORT = Symbol('SHEET_REPOSITORY_PORT');
export const SYSTEM_REPOSITORY_PORT = Symbol('SYSTEM_REPOSITORY_PORT');
export const CAMPAIGN_REPOSITORY_PORT = Symbol('CAMPAIGN_REPOSITORY_PORT');
export const THEME_REPOSITORY_PORT = Symbol('THEME_REPOSITORY_PORT');
export const SHEET_SHARE_REPOSITORY_PORT = Symbol('SHEET_SHARE_REPOSITORY_PORT');

export interface StructuredLogContext {
  correlationId?: string;
  [key: string]: unknown;
}

export interface StructuredLoggerPort {
  info(event: string, context?: StructuredLogContext): void;
  warn(event: string, context?: StructuredLogContext): void;
  error(event: string, context?: StructuredLogContext): void;
}

export interface TaskExecutionContext {
  attempt: number;
  maxAttempts: number;
  signal: AbortSignal;
  logger: StructuredLoggerPort;
}

export interface TaskHandler<T extends TaskEnvelope = TaskEnvelope> {
  readonly taskType: T['type'];
  handle(task: T, context: TaskExecutionContext): Promise<void>;
}

export interface EnqueueResult {
  jobId: string;
  deduplicated: boolean;
}

export interface TaskQueuePort {
  publish(task: TaskEnvelope, options?: EnqueueTaskOptions): Promise<EnqueueResult>;
  registerHandler<T extends TaskEnvelope>(taskType: T['type'], handler: TaskHandler<T>): void;
  startWorker(): Promise<void>;
  stopWorker(): Promise<void>;
  getDeadLetters?(): Promise<DeadLetterRecord[]>;
  drain?(): Promise<void>;
  close(): Promise<void>;
}

export interface PutObjectInput {
  key: string;
  body: Buffer | Uint8Array | string;
  contentType: string;
  metadata?: Record<string, string>;
}

export interface StoredObject {
  key: string;
  body: Buffer;
  contentType: string;
  size: number;
  etag?: string;
  lastModified?: Date;
  metadata: Record<string, string>;
}

export interface StoredObjectMetadata {
  key: string;
  contentType: string;
  size: number;
  etag?: string;
  lastModified?: Date;
  metadata: Record<string, string>;
}

export interface ObjectStoragePort {
  putObject(input: PutObjectInput): Promise<StoredObjectMetadata>;
  getObject(key: string): Promise<StoredObject | null>;
  deleteObject(key: string): Promise<boolean>;
  headObject(key: string): Promise<StoredObjectMetadata | null>;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfter: number;
}

export interface RateLimiterPort {
  consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult>;
}

export interface SheetRollBroadcastPayload {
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

export interface EventBusPort {
  start(): Promise<void>;
  subscribe(userId: string, response: ServerResponse): () => void;
  publishSheet(sheetId: string, revision: number, type?: string): Promise<void>;
  publishSheetRoll?(sheetId: string, payload: SheetRollBroadcastPayload): Promise<void>;
  publishUser?(userId: string, type: string, id: string, revision?: number): Promise<void>;
  close(): Promise<void>;
}

export interface IdentityFlow {
  state: string;
  nonce: string;
  verifier: string;
}

export interface AuthenticatedIdentity {
  issuer: string;
  subject: string;
  name: string;
}

export interface IdentityProviderPort {
  start(): Promise<IdentityFlow & { url: string }>;
  finish(url: URL, flow: IdentityFlow): Promise<AuthenticatedIdentity>;
}

export interface SessionUser {
  id: string;
  name: string;
  csrf: string;
}

export interface AuthRepositoryPort {
  putFlow(tokenHash: string, data: IdentityFlow): Promise<void>;
  takeFlow(tokenHash: string): Promise<IdentityFlow | undefined>;
  createSession(
    tokenHash: string,
    csrf: string,
    identity: AuthenticatedIdentity,
    ttlSeconds: number
  ): Promise<{ id: string; name: string }>;
  getSession(tokenHash: string): Promise<SessionUser | undefined>;
  revokeSession(tokenHash: string): Promise<void>;
}

export interface SheetSummaryRecord {
  id: string;
  title: string;
  schemaVersion: number;
  revision: number;
  systemId: string;
  createdAt: string;
  updatedAt: string;
  hasPortrait?: boolean;
}

export interface SheetRecord extends SheetSummaryRecord {
  document: SheetDocument;
  fingerprint: string;
  ownerId: string;
  ownerName?: string;
  systemProfile?: SystemProfile | null;
  canEdit: boolean;
}

export interface CreateSheetRepoInput {
  id: string;
  title: string;
  schemaVersion: number;
  systemId: string;
  document: SheetDocument;
  fingerprint: string;
  creationFingerprint: string;
  key: string;
}

export interface UpdateSheetRepoInput {
  title: string;
  schemaVersion: number;
  systemId: string;
  document: SheetDocument;
  fingerprint: string;
  revision: number;
  mutation: string;
}

export interface SharedSheetSummaryRecord extends SheetSummaryRecord {
  ownerName: string;
  campaignId: string;
  campaignTitle: string;
  permission: SheetSharePermission;
  canEdit: boolean;
}

export type SheetSharePermission = 'view' | 'edit';

export interface SheetCampaignShareRecord {
  id: string;
  sheetId: string;
  campaignId: string;
  campaignTitle: string;
  targetUserId: string;
  targetUserName: string;
  permission: SheetSharePermission;
  createdAt: string;
  updatedAt: string;
}

export interface SheetShareLinkRecord {
  id: string;
  sheetId: string;
  permission: SheetSharePermission;
  label: string;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShareableCampaignOption {
  id: string;
  title: string;
  members: Array<{ id: string; name: string; role: 'master' | 'member' }>;
}

export interface SheetSharesOverview {
  sheetId: string;
  campaignShares: SheetCampaignShareRecord[];
  links: SheetShareLinkRecord[];
  campaigns: ShareableCampaignOption[];
}

export type SharedSheetLinkLookupResult =
  | { status: 'not_found' }
  | { status: 'revoked' }
  | { status: 'expired' }
  | {
      status: 'active';
      permission: SheetSharePermission;
      label: string;
      expiresAt: string | null;
      sheet: {
        id: string;
        title: string;
        schemaVersion: number;
        revision: number;
        systemId: string;
        createdAt: string;
        updatedAt: string;
        document: SheetDocument;
        fingerprint: string;
        systemProfile: SystemProfile | null;
        canEdit: boolean;
        accessMode: 'link';
      };
    };

export interface SheetShareRepositoryPort {
  getOverview(ownerId: string, sheetId: string): Promise<SheetSharesOverview | null>;
  upsertCampaignShare(
    ownerId: string,
    input: {
      id: string;
      sheetId: string;
      campaignId: string;
      targetUserId: string;
      permission: SheetSharePermission;
    }
  ): Promise<SheetCampaignShareRecord | null>;
  revokeCampaignShare(
    ownerId: string,
    sheetId: string,
    shareId: string
  ): Promise<{ targetUserId: string } | null>;
  createLink(
    ownerId: string,
    input: {
      id: string;
      sheetId: string;
      tokenHash: string;
      permission: SheetSharePermission;
      label: string;
      expiresAt: string | null;
    }
  ): Promise<SheetShareLinkRecord | 'limit' | null>;
  updateLink(
    ownerId: string,
    sheetId: string,
    linkId: string,
    patch: { permission?: SheetSharePermission; label?: string }
  ): Promise<SheetShareLinkRecord | null>;
  revokeLink(ownerId: string, sheetId: string, linkId: string): Promise<boolean>;
  resolveLink(tokenHash: string): Promise<SharedSheetLinkLookupResult>;
  resolveLinkPortrait(
    tokenHash: string
  ): Promise<{ status: 'active'; permission: SheetSharePermission; photo: string | null } | { status: 'not_found' | 'revoked' | 'expired' }>;
  updateByLink(
    tokenHash: string,
    input: UpdateSheetRepoInput
  ): Promise<
    | { status: 'updated'; sheet: Extract<SharedSheetLinkLookupResult, { status: 'active' }>['sheet'] }
    | { status: 'conflict' | 'forbidden' | 'not_found' | 'revoked' | 'expired' | 'invalid_system' }
  >;
}

export interface SheetRepositoryPort {
  list(owner: string): Promise<SheetSummaryRecord[]>;
  listShared?(userId: string): Promise<SharedSheetSummaryRecord[]>;
  get(owner: string, id: string): Promise<SheetRecord | undefined>;
  portrait(owner: string, id: string): Promise<string | null>;
  create(owner: string, input: CreateSheetRepoInput): Promise<SheetRecord | undefined>;
  update(owner: string, id: string, input: UpdateSheetRepoInput): Promise<SheetRecord | undefined>;
  sharedSystemExists?(owner: string, sheetId: string, systemId: string): Promise<boolean>;
  remove(owner: string, id: string, revision: number, mutation: string): Promise<boolean>;
}

export interface SystemRepositoryPort {
  seed(owner: string, profiles: SystemProfile[]): Promise<void>;
  list(owner: string): Promise<Array<SystemProfile & { updatedAt?: string }>>;
  get(owner: string, id: string): Promise<(SystemProfile & { updatedAt?: string }) | undefined>;
  create(owner: string, profile: SystemProfile): Promise<(SystemProfile & { updatedAt?: string }) | undefined>;
  update(
    owner: string,
    id: string,
    revision: number,
    profile: SystemProfile
  ): Promise<(SystemProfile & { updatedAt?: string }) | undefined>;
  remove(owner: string, id: string, revision: number): Promise<boolean | 'used'>;
}

export interface CampaignRepositoryPort {
  list(userId: string): Promise<{
    campaigns: unknown[];
    links: unknown[];
    requests: unknown[];
  }>;
  get(userId: string, campaignId: string): Promise<Record<string, unknown> | null>;
  create(ownerId: string, value: { id: string; title: string; inviteHash: string }): Promise<Record<string, unknown>>;
  rotateInvite(ownerId: string, campaignId: string, inviteHash: string): Promise<{ ok: true } | null>;
  requestJoin(
    userId: string,
    inviteHash: string,
    requestId: string
  ): Promise<{ campaignId: string; status: string } | null>;
  decideRequest(
    ownerId: string,
    campaignId: string,
    requestId: string,
    decision: 'approve' | 'reject'
  ): Promise<{ status: string } | 'stale' | null>;
  linkCharacter(userId: string, campaignId: string, sheetId: string): Promise<boolean>;
  unlinkCharacter(userId: string, campaignId: string, sheetId: string): Promise<boolean>;
  removeMember(ownerId: string, campaignId: string, userId: string): Promise<boolean>;
  leave(userId: string, campaignId: string): Promise<boolean>;
  remove(ownerId: string, campaignId: string): Promise<boolean>;
}

export interface ThemeRepositoryPort {
  list(owner: string): Promise<{
    themes: ThemeDefinition[];
    defaultThemeId: string;
    sheetThemes: Record<string, string>;
  }>;
  save(owner: string, theme: ThemeDefinition): Promise<ThemeDefinition>;
  remove(owner: string, id: string): Promise<boolean>;
  savePreferences(
    owner: string,
    prefs: { defaultThemeId: string; sheetThemes: Record<string, string> }
  ): Promise<{ defaultThemeId: string; sheetThemes: Record<string, string> }>;
  share(
    owner: string,
    entry: {
      shareId: string;
      themeId: string;
      title: string;
      description: string;
      theme: ThemeDefinition;
    }
  ): Promise<Record<string, unknown>>;
  listShared(owner: string): Promise<Record<string, unknown>[]>;
  revokeShare(owner: string, shareId: string): Promise<boolean>;
  getShared(shareId: string): Promise<{
    shareId: string;
    title: string;
    description: string;
    theme: ThemeDefinition;
    createdAt: string;
    authorName?: string;
  } | null>;
}

export type { TaskType };
