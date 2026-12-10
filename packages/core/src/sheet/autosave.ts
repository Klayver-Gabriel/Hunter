export type AutosaveStatus = 'saving' | 'saved' | 'error';

export interface AutosaveController<T> {
  schedule(value: T, onStatus?: (status: AutosaveStatus) => void, delay?: number): void;
  cancel(): void;
}

/** Debounce independente do repositório e da interface. */
export function createAutosave<T>(save: (snapshot: T) => boolean): AutosaveController<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  function schedule(value: T, onStatus: (status: AutosaveStatus) => void = () => {}, delay = 500): void {
    onStatus('saving');
    cancel();
    const snapshot = structuredClone(value);
    timer = setTimeout(() => {
      timer = null;
      onStatus(save(snapshot) ? 'saved' : 'error');
    }, delay);
  }
  return { schedule, cancel };
}
