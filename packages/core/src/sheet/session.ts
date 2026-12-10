import { createAutosave, type AutosaveStatus } from './autosave.js';
import { createDefault } from '../character/character.js';
import { createAppearance } from '../appearance/sheetAppearance.js';
import { createStore, type SheetStore } from './store.js';
import type { Result, SheetLoadResult, SheetRepository } from './ports.js';
import type { SheetDocument } from '../migrations/documentMigration.js';
import type { AssertCalculationsOptions } from '../calculations/characterCalculator.js';

export type MigrateDocumentFn = (raw: unknown, options?: AssertCalculationsOptions) => SheetDocument;

export interface LocalSessionOptions {
  repository: SheetRepository;
  migrate: MigrateDocumentFn;
  onStatus?: (status: AutosaveStatus) => void;
}

export interface LocalSession {
  ok: true;
  store: SheetStore;
  replace(raw: unknown): void;
  newSheet(): void;
  flush(): Result<void>;
}

export interface FailedLocalSession {
  ok: false;
  loaded: SheetLoadResult;
  error: Error;
}

/** Dependencies are injected so recovery can be tested without DOM or localStorage. */
export function createSession({
  repository,
  migrate,
  onStatus = () => {}
}: LocalSessionOptions): LocalSession | FailedLocalSession {
  const loaded = repository.load();
  if (!loaded.ok) return { ok: false, loaded, error: loaded.error };
  let initial: SheetDocument;
  try {
    const val = loaded.value as Record<string, Record<string, unknown> | unknown> | null;
    const requiresMigration =
      !loaded.empty &&
      (val?.formatVersion !== 1 ||
        (val?.character as Record<string, unknown> | undefined)?.schemaVersion !== 5 ||
        !(val?.character as Record<string, unknown> | undefined)?.skillTables ||
        (val?.sheetAppearance as Record<string, unknown> | undefined)?.version !== 1);
    if (requiresMigration && loaded.raw !== null) {
      const backup = repository.backup(loaded.raw);
      if (!backup.ok) throw backup.error;
    }
    initial = loaded.empty
      ? { formatVersion: 1, character: createDefault(), sheetAppearance: createAppearance() }
      : migrate(loaded.value, { allowRuntimeErrors: true });
  } catch (error) {
    return { ok: false, loaded, error: error instanceof Error ? error : new Error(String(error)) };
  }
  const store = createStore(initial);
  let dirty = false;
  const report = (status: AutosaveStatus): void => {
    if (status === 'saved') dirty = false;
    onStatus(status);
  };
  const autosave = createAutosave<SheetDocument>(value => repository.save(value).ok);
  store.subscribe((_, scope) => {
    if (scope !== 'replace') {
      dirty = true;
      autosave.schedule(store.getDocument(), report);
    }
  });
  const initialSave: Result<void> =
    JSON.stringify(store.getDocument()) === loaded.raw ? { ok: true } : repository.save(store.getDocument());
  dirty = !initialSave.ok;
  report(initialSave.ok ? 'saved' : 'error');

  function replace(raw: unknown): void {
    const document = migrate(raw);
    // Normalize derived values before committing the replacement to storage.
    const next = createStore(document).getDocument();
    const backup = repository.backup(JSON.stringify(store.getDocument()));
    if (!backup.ok) throw backup.error;
    const saved = repository.save(next);
    if (!saved.ok) {
      onStatus('error');
      throw saved.error;
    }
    autosave.cancel();
    store.replaceDocument(next);
    report('saved');
  }

  return {
    ok: true,
    store,
    replace,
    newSheet: () => replace({ formatVersion: 1, character: createDefault(), sheetAppearance: createAppearance() }),
    flush() {
      if (!dirty) return { ok: true };
      autosave.cancel();
      const saved = repository.save(store.getDocument());
      report(saved.ok ? 'saved' : 'error');
      return saved;
    }
  };
}

export function recoverSheet(
  {
    repository,
    migrate,
    original
  }: { repository: SheetRepository; migrate: MigrateDocumentFn; original: string | null },
  candidate: unknown
): void {
  const document = migrate(candidate);
  if (original !== null) {
    const backup = repository.backup(original);
    if (!backup.ok) throw backup.error;
  }
  const result = repository.save(document);
  if (!result.ok) throw result.error;
}
