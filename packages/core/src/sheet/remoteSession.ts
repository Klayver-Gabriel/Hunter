import { createStore, type SheetStore } from './store.js';
import { createDefault } from '../character/character.js';
import { createAppearance } from '../appearance/sheetAppearance.js';
import { createDefaultSystem, type SystemProfile } from '../systems/gameSystems.js';
import type { SheetDocument } from '../migrations/documentMigration.js';
import type { MigrateDocumentFn } from './session.js';

export type RemoteSessionStatus = 'empty' | 'pending' | 'saving' | 'saved' | 'conflict' | 'expired' | 'error';

export interface RemoteSheetEntry {
  id: string;
  revision: number;
  title?: string;
  updatedAt?: string;
  document: SheetDocument;
  systemProfile?: SystemProfile | null;
  access?: string;
  campaignId?: string | null;
  ownerId?: string;
  canEdit?: boolean;
  accessMode?: 'link';
  sharePermission?: 'view' | 'edit';
}

export interface RemoteSheetApi {
  get(id: string): Promise<RemoteSheetEntry>;
  getByShareToken?(token: string): Promise<RemoteSheetEntry>;
  create(input: { document: SheetDocument; key: string }): Promise<RemoteSheetEntry>;
  update(id: string, input: { document: SheetDocument; revision: number; mutation: string }): Promise<RemoteSheetEntry>;
  updateByShareToken?(
    token: string,
    input: { document: SheetDocument; revision: number; mutation: string }
  ): Promise<RemoteSheetEntry>;
  remove(id: string, input: { revision: number; mutation: string }): Promise<unknown>;
  dispose(): void;
}

export interface RemoteSessionCheckpoint {
  version: 1;
  document: SheetDocument;
  entry: RemoteSheetEntry | null;
  saved: string;
  pending:
    | { id: string; input: { document: SheetDocument; revision: number; mutation: string } }
    | { id?: undefined; input: { document: SheetDocument; key: string } }
    | null;
  copyRequest: { document: SheetDocument; key: string } | null;
  creationContext: { before: string; copy: boolean } | null;
  deletionRequest: { id: string; input: { revision: number; mutation: string }; before: string } | null;
  status: RemoteSessionStatus;
}

export interface RemoteSessionOptions {
  api: RemoteSheetApi;
  migrate: MigrateDocumentFn;
  systems?: SystemProfile[];
  onStatus?: (status: RemoteSessionStatus, error?: unknown) => void;
  delay?: number;
  newKey?: () => string;
}

export interface RemoteSession {
  store: SheetStore;
  flush(): Promise<void>;
  open(id: string): Promise<void>;
  openSharedLink(token: string): Promise<RemoteSheetEntry>;
  refreshOpen(): Promise<{ updated?: boolean; busy?: boolean; conflict?: boolean; revoked?: boolean; entry?: RemoteSheetEntry | null }>;
  create(raw: unknown, key?: string, options?: { copy?: boolean }): Promise<RemoteSheetEntry>;
  remove(): Promise<void>;
  setSystems(profiles: SystemProfile[]): void;
  getSystems(): SystemProfile[];
  hasPending(): boolean;
  getEntry(): RemoteSheetEntry | null;
  getStatus(): RemoteSessionStatus;
  saveCopy(): Promise<RemoteSheetEntry>;
  retry(): Promise<unknown>;
  checkpoint(): Promise<RemoteSessionCheckpoint>;
  restore(value: RemoteSessionCheckpoint): void;
  pause(): void;
  resume(): void;
  dispose(): void;
}

export function emptyDocument(
  systemId = 'dnd5e',
  system: SystemProfile = createDefaultSystem(systemId)
): SheetDocument {
  const character = createDefault();
  character.systemId = system.id;
  character.systemTitle = system.title;
  character.systemOverrides = {};
  character.skillTables = { activeId: system.id, templates: { [system.id]: structuredClone(system.config.skills) } };
  character.calculations = structuredClone(system.config.calculations);
  const leveling = character.calculations?.leveling;
  if (leveling && leveling.mode === 'stepped') {
    character.info.level = leveling.startValue ?? leveling.minValue;
  }
  character.attributes = { ...system.config.attributes.values };
  character.resources = structuredClone(system.config.resources);
  return {
    formatVersion: 1,
    character,
    sheetAppearance: structuredClone(system.config.appearance || createAppearance())
  };
}

export function documentSignature(document: SheetDocument): string {
  const value = structuredClone(document);
  // Modification timestamps are excluded from document change detection.
  if (value.character?.meta) delete (value.character.meta as unknown as Record<string, unknown>).updatedAt;
  return JSON.stringify(value);
}

/** Serialized remote writes; an uncertain request keeps its key and captured payload for retry. */
export function createRemoteSession({
  api,
  migrate,
  systems = [],
  onStatus = () => {},
  delay = 700,
  newKey = () => crypto.randomUUID()
}: RemoteSessionOptions): RemoteSession {
  const store = createStore(emptyDocument());
  let availableSystems = [...systems];
  let sheetSystemProfile: SystemProfile | null = null;
  store.setSystemProfiles(availableSystems);
  const currentDocument = (): SheetDocument => store.getPersistentDocument();

  let entry: RemoteSheetEntry | null = null;
  let activeShareToken: string | null = null;
  let saved = documentSignature(currentDocument());
  let status: RemoteSessionStatus = 'empty';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | null = null;
  let pending: RemoteSessionCheckpoint['pending'] = null;
  let copyRequest: RemoteSessionCheckpoint['copyRequest'] = null;
  let creationContext: RemoteSessionCheckpoint['creationContext'] = null;
  let deletionRequest: RemoteSessionCheckpoint['deletionRequest'] = null;
  let changing = false;
  let disposed = false;
  let paused = false;

  const dirty = (): boolean => Boolean(pending) || documentSignature(currentDocument()) !== saved;

  function report(value: RemoteSessionStatus, error?: unknown): void {
    if (!disposed) {
      status = value;
      onStatus(value, error);
    }
  }

  function errorStatus(error: unknown): RemoteSessionStatus {
    if (paused) return 'expired';
    const err = error as { status?: number; code?: string } | null;
    if (err?.status === 401 || err?.code === 'account_changed' || err?.code === 'csrf') {
      paused = true;
      return 'expired';
    }
    return err?.code === 'conflict' || err?.status === 404 || err?.status === 410 ? 'conflict' : 'error';
  }

  const unsubscribe = store.subscribe((_, scope) => {
    if (scope === 'replace' || disposed) return;
    if (!dirty()) return;
    clearTimeout(timer);
    if (paused || ['conflict', 'expired'].includes(status)) return;
    report('pending');
    if (changing) return;
    timer = setTimeout(() => {
      flush().catch(() => {});
    }, delay);
  });

  async function flush(): Promise<void> {
    clearTimeout(timer);
    if (disposed) throw new Error('Sessão encerrada.');
    if (paused || status === 'conflict') throw new Error('Entre novamente ou salve uma cópia para preservar sua edição.');
    if (running) return running;
    if (changing) throw new Error('Aguarde a operação atual. Sua edição foi preservada.');
    if (deletionRequest) throw new Error('Use Salvar ficha → Salvar na conta para confirmar a exclusão pendente.');
    running = (async () => {
      while (!disposed && dirty()) {
        if (!pending) {
          const document = structuredClone(currentDocument());
          pending = entry
            ? { id: entry.id, input: { document, revision: entry.revision, mutation: newKey() } }
            : { input: { document, key: newKey() } };
        }
        report('saving');
        try {
          const result =
            pending.id !== undefined
              ? activeShareToken && api.updateByShareToken
                ? await api.updateByShareToken(activeShareToken, pending.input)
                : await api.update(pending.id, pending.input)
              : await api.create(pending.input);
          if (disposed || paused) return;
          saved = documentSignature(pending.input.document);
          entry = result;
          pending = null;
          report(dirty() ? 'pending' : 'saved');
        } catch (error) {
          report(errorStatus(error), error);
          throw error;
        }
      }
    })();
    try {
      return await running;
    } finally {
      running = null;
    }
  }

  function activate(result: RemoteSheetEntry, snapshot: SheetDocument = result.document): void {
    if (disposed || paused) throw new Error('Sessão encerrada.');
    clearTimeout(timer);
    pending = null;
    entry = result;
    sheetSystemProfile = result.systemProfile || null;
    store.setSystemProfiles(
      sheetSystemProfile
        ? [...availableSystems.filter(profile => profile.id !== sheetSystemProfile!.id), sheetSystemProfile]
        : availableSystems
    );
    store.replaceDocument(migrate(snapshot, { allowRuntimeErrors: true }));
    saved = documentSignature(currentDocument());
    report(dirty() ? 'pending' : 'saved');
  }

  function schedulePending(): void {
    clearTimeout(timer);
    if (!disposed && !paused && status === 'pending' && !copyRequest) {
      timer = setTimeout(() => {
        flush().catch(() => {});
      }, delay);
    }
  }

  async function open(id: string): Promise<void> {
    await flush();
    const before = documentSignature(currentDocument());
    changing = true;
    try {
      const result = await api.get(id);
      if (dirty() || documentSignature(currentDocument()) !== before) {
        throw new Error('A ficha foi editada durante a abertura. Salve e tente novamente.');
      }
      activeShareToken = null;
      activate(result);
    } finally {
      changing = false;
      schedulePending();
    }
  }

  async function openSharedLink(token: string): Promise<RemoteSheetEntry> {
    if (!api.getByShareToken) {
      throw new Error('Acesso por link indisponível nesta sessão.');
    }
    await flush();
    const before = documentSignature(currentDocument());
    changing = true;
    try {
      const result = await api.getByShareToken(token);
      if (dirty() || documentSignature(currentDocument()) !== before) {
        throw new Error('A ficha foi editada durante a abertura. Salve e tente novamente.');
      }
      activeShareToken = token;
      activate(result);
      return result;
    } finally {
      changing = false;
      schedulePending();
    }
  }

  async function refreshOpen(): Promise<{
    updated?: boolean;
    busy?: boolean;
    conflict?: boolean;
    revoked?: boolean;
    entry?: RemoteSheetEntry | null;
  }> {
    if (!entry?.id) return { updated: false };
    if (running || changing) return { busy: true };
    const id = entry.id;
    const currentRevision = entry.revision;
    const currentCanEdit = Boolean(entry.canEdit);
    const shareToken = activeShareToken;
    const before = documentSignature(currentDocument());
    changing = true;
    try {
      const result =
        shareToken && api.getByShareToken
          ? await api.getByShareToken(shareToken)
          : await api.get(id);
      if (entry?.id !== id) return { updated: false };
      if (result.revision === currentRevision && Boolean(result.canEdit) === currentCanEdit) {
        return { updated: false, entry };
      }
      if (dirty() || documentSignature(currentDocument()) !== before) {
        clearTimeout(timer);
        report('conflict');
        return { conflict: true };
      }
      activate(result);
      return { updated: true, entry };
    } catch (error) {
      const err = error as { status?: number };
      if ((err?.status === 404 || err?.status === 410) && entry?.id === id) {
        clearTimeout(timer);
        entry = null;
        activeShareToken = null;
        pending = null;
        sheetSystemProfile = null;
        store.setSystemProfiles(availableSystems);
        const blank = emptyDocument();
        store.replaceDocument(blank);
        saved = documentSignature(currentDocument());
        report('empty');
        return { revoked: true };
      }
      report(errorStatus(error), error);
      throw error;
    } finally {
      changing = false;
      schedulePending();
    }
  }

  async function create(
    raw: unknown,
    key = newKey(),
    { copy = false }: { copy?: boolean } = {}
  ): Promise<RemoteSheetEntry> {
    if (paused) throw new Error('Entre novamente na mesma conta antes de salvar.');
    if (!copy && !copyRequest) await flush();
    else if (running) await running.catch(() => {});
    const document = createStore(migrate(raw, { allowRuntimeErrors: true })).getDocument();
    copyRequest ||= { document, key };
    creationContext ||= { before: documentSignature(currentDocument()), copy };
    if (!copy && documentSignature(copyRequest.document) !== documentSignature(document)) {
      throw new Error('Use Salvar ficha → Salvar na conta para concluir a operação anterior antes de importar outra ficha.');
    }
    const snapshot = copyRequest.document;
    const context = creationContext;
    changing = true;
    clearTimeout(timer);
    report('saving');
    try {
      const result = await api.create(copyRequest);
      if (disposed || paused) {
        throw new Error('Sessão encerrada. Entre novamente na mesma conta para recuperar a operação.');
      }
      copyRequest = null;
      creationContext = null;
      if (documentSignature(currentDocument()) !== context.before) {
        if (context.copy) {
          entry = result;
          pending = null;
          saved = documentSignature(snapshot);
          report('pending');
        } else {
          report('pending');
          throw new Error('A nova ficha foi criada. A edição atual foi preservada; abra a nova ficha pela lista.');
        }
      } else {
        activate(result);
      }
      return result;
    } catch (error) {
      report(errorStatus(error), error);
      throw error;
    } finally {
      changing = false;
      schedulePending();
    }
  }

  async function remove(): Promise<void> {
    if (paused) throw new Error('Entre novamente na mesma conta.');
    if (!deletionRequest) await flush();
    if (!entry) return;
    deletionRequest ||= {
      id: entry.id,
      input: { revision: entry.revision, mutation: newKey() },
      before: documentSignature(currentDocument())
    };
    changing = true;
    clearTimeout(timer);
    report('saving');
    try {
      await api.remove(deletionRequest.id, deletionRequest.input);
      if (disposed || paused) throw new Error('Sessão encerrada.');
      const before = deletionRequest.before;
      deletionRequest = null;
      entry = null;
      pending = null;
      sheetSystemProfile = null;
      store.setSystemProfiles(availableSystems);
      if (documentSignature(currentDocument()) === before) {
        const blank = emptyDocument();
        store.replaceDocument(blank);
        saved = documentSignature(currentDocument());
        report('empty');
      } else {
        saved = '';
        report('pending');
      }
    } catch (error) {
      report(errorStatus(error), error);
      throw error;
    } finally {
      changing = false;
      schedulePending();
    }
  }

  return {
    store,
    flush,
    open,
    openSharedLink,
    refreshOpen,
    create,
    remove,
    setSystems(profiles) {
      availableSystems = [...profiles];
      store.setSystemProfiles(
        sheetSystemProfile
          ? [...availableSystems.filter(profile => profile.id !== sheetSystemProfile!.id), sheetSystemProfile]
          : availableSystems
      );
    },
    getSystems: () => store.getSystemProfiles(),
    hasPending: () => !disposed && (dirty() || Boolean(copyRequest) || Boolean(deletionRequest)),
    getEntry: () => entry,
    getStatus: () => status,
    saveCopy: async () => {
      const result = await create(currentDocument(), newKey(), { copy: true });
      deletionRequest = null;
      return result;
    },
    retry: () =>
      deletionRequest
        ? remove()
        : copyRequest
          ? create(copyRequest.document, copyRequest.key, { copy: Boolean(creationContext?.copy) })
          : flush(),
    async checkpoint() {
      clearTimeout(timer);
      if (running) await running.catch(() => {});
      if (changing) throw new Error('Aguarde a operação atual antes de entrar novamente.');
      return structuredClone({
        version: 1 as const,
        document: currentDocument(),
        entry,
        saved,
        pending,
        copyRequest,
        creationContext,
        deletionRequest,
        status
      });
    },
    restore(value) {
      if (
        value?.version !== 1 ||
        typeof value.saved !== 'string' ||
        (value.entry &&
          (typeof value.entry.id !== 'string' || !Number.isSafeInteger(value.entry.revision) || value.entry.revision < 1))
      ) {
        throw new Error('Rascunho de recuperação inválido.');
      }
      const document = migrate(value.document, { allowRuntimeErrors: true });
      sheetSystemProfile = value.entry?.systemProfile || null;
      store.setSystemProfiles(
        sheetSystemProfile
          ? [...availableSystems.filter(profile => profile.id !== sheetSystemProfile!.id), sheetSystemProfile]
          : availableSystems
      );
      clearTimeout(timer);
      store.replaceDocument(document);
      const cloned = structuredClone(value);
      entry = cloned.entry;
      saved = cloned.saved;
      pending = cloned.pending;
      copyRequest = cloned.copyRequest;
      creationContext = cloned.creationContext;
      deletionRequest = cloned.deletionRequest;
      paused = false;
      report(
        value.status === 'conflict'
          ? 'conflict'
          : dirty() || copyRequest || deletionRequest
            ? 'pending'
            : entry
              ? 'saved'
              : 'empty'
      );
    },
    pause() {
      paused = true;
      clearTimeout(timer);
      report('expired');
    },
    resume() {
      paused = false;
      if (status === 'expired') report(dirty() ? 'pending' : entry ? 'saved' : 'empty');
    },
    dispose() {
      disposed = true;
      paused = true;
      clearTimeout(timer);
      unsubscribe();
      api.dispose();
    }
  };
}
