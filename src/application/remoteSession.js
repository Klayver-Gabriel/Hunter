import { createStore } from './store.js';
import { createDefault } from '../domain/character.js';
import { createAppearance } from '../domain/sheetAppearance.js';
import { createDefaultSystem } from '../domain/gameSystems.js';

export function emptyDocument(systemId = 'dnd5e', system = createDefaultSystem(systemId)) {
  const character = createDefault();
  character.systemId = system.id;
  character.systemTitle = system.title;
  character.systemOverrides = {};
  character.skillTables = { activeId: system.id, templates: { [system.id]: structuredClone(system.config.skills) } };
  character.calculations = structuredClone(system.config.calculations);
  character.attributes = { ...system.config.attributes.values };
  character.resources = structuredClone(system.config.resources);
  return { formatVersion: 1, character, sheetAppearance: structuredClone(system.config.appearance || createAppearance()) };
}
export function documentSignature(document) {
  const value = structuredClone(document);
  // Modification timestamps are excluded from document change detection.
  if (value.character?.meta) delete value.character.meta.updatedAt;
  return JSON.stringify(value);
}
/** Serialized remote writes; an uncertain request keeps its key and captured payload for retry. */
export function createRemoteSession({ api, migrate, systems = [], onStatus = () => {}, delay = 700, newKey = () => crypto.randomUUID() }) {
  const store = createStore(emptyDocument());
  let availableSystems = [...systems], sheetSystemProfile = null;
  store.setSystemProfiles(availableSystems);
  const currentDocument = () => store.getPersistentDocument?.() || store.getDocument();
  let entry = null, saved = documentSignature(currentDocument()), status = 'empty';
  let timer, running, pending, copyRequest, creationContext, deletionRequest, changing = false, disposed = false, paused = false;
  const dirty = () => Boolean(pending) || documentSignature(currentDocument()) !== saved;
  function report(value, error) { if (!disposed) { status = value; onStatus(value, error); } }
  function errorStatus(error) {
    if (paused) return 'expired';
    if (error.status === 401 || error.code === 'account_changed' || error.code === 'csrf') { paused = true; return 'expired'; }
    return error.code === 'conflict' || error.status === 404 ? 'conflict' : 'error';
  }
  const unsubscribe = store.subscribe((_, scope) => {
    if (scope === 'replace' || disposed) return;
    if (!dirty()) return;
    clearTimeout(timer);
    if (paused || ['conflict', 'expired'].includes(status)) return;
    report('pending');
    if (changing) return;
    timer = setTimeout(() => flush().catch(() => {}), delay);
  });
  async function flush() {
    clearTimeout(timer);
    if (disposed) throw Error('Sessão encerrada.');
    if (paused || status === 'conflict') throw Error('Entre novamente ou salve uma cópia para preservar sua edição.');
    if (running) return running;
    if (changing) throw Error('Aguarde a operação atual. Sua edição foi preservada.');
    if (deletionRequest) throw Error('Use Salvar ficha → Salvar na conta para confirmar a exclusão pendente.');
    running = (async () => {
      while (!disposed && dirty()) {
        if (!pending) {
          const document = structuredClone(currentDocument());
          pending = entry ? { id: entry.id, input: { document, revision: entry.revision, mutation: newKey() } }
            : { input: { document, key: newKey() } };
        }
        report('saving');
        try {
          const result = pending.id ? await api.update(pending.id, pending.input) : await api.create(pending.input);
          if (disposed || paused) return;
          saved = documentSignature(pending.input.document); entry = result; pending = null;
          report(dirty() ? 'pending' : 'saved');
        } catch (error) { report(errorStatus(error), error); throw error; }
      }
    })();
    try { return await running; } finally { running = null; }
  }
  function activate(result, snapshot = result.document) {
    if (disposed || paused) throw Error('Sessão encerrada.');
    clearTimeout(timer); pending = null; entry = result;
    sheetSystemProfile = result.systemProfile || null;
    store.setSystemProfiles(sheetSystemProfile
      ? [...availableSystems.filter(profile => profile.id !== sheetSystemProfile.id), sheetSystemProfile]
      : availableSystems);
    store.replaceDocument(migrate(snapshot, { allowRuntimeErrors: true })); saved = documentSignature(currentDocument()); report(dirty() ? 'pending' : 'saved');
  }
  async function open(id) {
    await flush(); const before = documentSignature(currentDocument());
    changing = true;
    try {
      const result = await api.get(id);
      if (dirty() || documentSignature(currentDocument()) !== before) throw Error('A ficha foi editada durante a abertura. Salve e tente novamente.');
      activate(result);
    } finally { changing = false; schedulePending(); }
  }
  async function refreshOpen() {
    if (!entry?.id) return { updated: false };
    if (running || changing) return { busy: true };
    if (dirty()) {
      clearTimeout(timer); report('conflict');
      return { conflict: true };
    }
    const id = entry.id, before = documentSignature(currentDocument());
    changing = true;
    try {
      const result = await api.get(id);
      if (entry?.id !== id) return { updated: false };
      if (dirty() || documentSignature(currentDocument()) !== before) {
        clearTimeout(timer); report('conflict');
        return { conflict: true };
      }
      activate(result);
      return { updated: true, entry };
    } catch (error) {
      if (error.status === 404 && entry?.id === id) {
        clearTimeout(timer); entry = null; pending = null;
        sheetSystemProfile = null; store.setSystemProfiles(availableSystems);
        const blank = emptyDocument(); store.replaceDocument(blank); saved = documentSignature(currentDocument()); report('empty');
        return { revoked: true };
      }
      report(errorStatus(error), error); throw error;
    } finally { changing = false; schedulePending(); }
  }
  function schedulePending() {
    clearTimeout(timer);
    if (!disposed && !paused && status === 'pending' && !copyRequest) timer = setTimeout(() => flush().catch(() => {}), delay);
  }
  async function create(raw, key = newKey(), { copy = false } = {}) {
    if (paused) throw Error('Entre novamente na mesma conta antes de salvar.');
    if (!copy && !copyRequest) await flush();
    else if (running) await running.catch(() => {});
    const document = createStore(migrate(raw, { allowRuntimeErrors: true })).getDocument();
    // Copy and import retries reuse the captured payload and idempotency key.
    copyRequest ||= { document, key };
    creationContext ||= { before: documentSignature(currentDocument()), copy };
    if (!copy && documentSignature(copyRequest.document) !== documentSignature(document)) throw Error('Use Salvar ficha → Salvar na conta para concluir a operação anterior antes de importar outra ficha.');
    const snapshot = copyRequest.document, context = creationContext;
    changing = true; clearTimeout(timer); report('saving');
    try {
      const result = await api.create(copyRequest);
      if (disposed || paused) throw Error('Sessão encerrada. Entre novamente na mesma conta para recuperar a operação.');
      copyRequest = null; creationContext = null;
      if (documentSignature(currentDocument()) !== context.before) {
        if (context.copy) { entry = result; pending = null; saved = documentSignature(snapshot); report('pending'); }
        else { report('pending'); throw Error('A nova ficha foi criada. A edição atual foi preservada; abra a nova ficha pela lista.'); }
      } else activate(result);
      return result;
    } catch (error) { report(errorStatus(error), error); throw error; }
    finally { changing = false; schedulePending(); }
  }
  async function remove() {
    if (paused) throw Error('Entre novamente na mesma conta.');
    if (!deletionRequest) await flush();
    if (!entry) return;
    deletionRequest ||= { id: entry.id, input: { revision: entry.revision, mutation: newKey() }, before: documentSignature(currentDocument()) };
    changing = true; clearTimeout(timer); report('saving');
    try {
      await api.remove(deletionRequest.id, deletionRequest.input);
      if (disposed || paused) throw Error('Sessão encerrada.');
      const before = deletionRequest.before; deletionRequest = null;
      // Edits made during deletion stay as a new, unsaved document.
      entry = null; pending = null;
      sheetSystemProfile = null; store.setSystemProfiles(availableSystems);
      if (documentSignature(currentDocument()) === before) { const blank = emptyDocument(); store.replaceDocument(blank); saved = documentSignature(currentDocument()); report('empty'); }
      else { saved = ''; report('pending'); }
    } catch (error) { report(errorStatus(error), error); throw error; }
    finally { changing = false; schedulePending(); }
  }
  return {
    store, flush, open, refreshOpen, create, remove,
    setSystems(profiles) {
      availableSystems = [...profiles];
      store.setSystemProfiles(sheetSystemProfile
        ? [...availableSystems.filter(profile => profile.id !== sheetSystemProfile.id), sheetSystemProfile]
        : availableSystems);
    },
    getSystems: () => store.getSystemProfiles(),
    hasPending: () => !disposed && (dirty() || Boolean(copyRequest) || Boolean(deletionRequest)), getEntry: () => entry, getStatus: () => status,
    saveCopy: async () => { const result = await create(currentDocument(), newKey(), { copy: true }); deletionRequest = null; return result; },
    retry: () => deletionRequest ? remove() : copyRequest ? create(copyRequest.document, copyRequest.key, { copy: creationContext.copy }) : flush(),
    async checkpoint() {
      clearTimeout(timer);
      if (running) await running.catch(() => {});
      if (changing) throw Error('Aguarde a operação atual antes de entrar novamente.');
      return structuredClone({ version: 1, document: currentDocument(), entry, saved, pending, copyRequest, creationContext, deletionRequest, status });
    },
    restore(value) {
      if (value?.version !== 1 || typeof value.saved !== 'string' || (value.entry && (typeof value.entry.id !== 'string' || !Number.isSafeInteger(value.entry.revision) || value.entry.revision < 1))) throw Error('Rascunho de recuperação inválido.');
      const document = migrate(value.document, { allowRuntimeErrors: true });
      sheetSystemProfile = value.entry?.systemProfile || null;
      store.setSystemProfiles(sheetSystemProfile
        ? [...availableSystems.filter(profile => profile.id !== sheetSystemProfile.id), sheetSystemProfile]
        : availableSystems);
      clearTimeout(timer); store.replaceDocument(document);
      ({ entry, saved, pending, copyRequest, creationContext, deletionRequest } = structuredClone(value));
      paused = false; report(value.status === 'conflict' ? 'conflict' : dirty() || copyRequest || deletionRequest ? 'pending' : entry ? 'saved' : 'empty');
    },
    pause() { paused = true; clearTimeout(timer); report('expired'); },
    resume() { paused = false; if (status === 'expired') report(dirty() ? 'pending' : entry ? 'saved' : 'empty'); },
    dispose() { disposed = true; paused = true; clearTimeout(timer); unsubscribe(); api.dispose(); }
  };
}
