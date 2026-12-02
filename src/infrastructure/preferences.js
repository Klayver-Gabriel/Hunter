export const PREFERENCES_KEY = 'hunterscodex:preferences:v1';
const RECORD_LISTS = ['powers', 'spells', 'journal'];
const VIEW_MODES = ['grid', 'list'];
const defaultRecordViews = () => Object.fromEntries(RECORD_LISTS.map(name => [name, 'grid']));

export function createPreferences(getBackend) {
  return {
    load() {
      try {
        const value = JSON.parse(getBackend().getItem(PREFERENCES_KEY) || '{}');
        const recordViews = Object.fromEntries(RECORD_LISTS.map(name => [
          name, VIEW_MODES.includes(value?.recordViews?.[name]) ? value.recordViews[name] : 'grid'
        ]));
        return { ok: true, value: { theme: ['light', 'dark'].includes(value?.theme) ? value.theme : null, recordViews, navCollapsed: value?.navCollapsed === true } };
      } catch (error) { return { ok: false, error, value: { theme: null, recordViews: defaultRecordViews(), navCollapsed: false } }; }
    },
    save(theme) {
      if (!['light', 'dark'].includes(theme)) return { ok: false, error: Error('Tema inválido.') };
      try {
        const current = this.load().value;
        getBackend().setItem(PREFERENCES_KEY, JSON.stringify({ ...current, theme }));
        return { ok: true };
      }
      catch (error) { return { ok: false, error }; }
    },
    saveRecordView(name, mode) {
      if (!RECORD_LISTS.includes(name) || !VIEW_MODES.includes(mode)) {
        return { ok: false, error: Error('Visualização de registro inválida.') };
      }
      const current = this.load();
      if (!current.ok) return { ok: false, error: current.error };
      try {
        const recordViews = { ...current.value.recordViews, [name]: mode };
        getBackend().setItem(PREFERENCES_KEY, JSON.stringify({ ...current.value, recordViews }));
        return { ok: true };
      } catch (error) { return { ok: false, error }; }
    },
    saveNavigationCollapsed(collapsed) {
      if (typeof collapsed !== 'boolean') return { ok: false, error: Error('Preferência de navegação inválida.') };
      const current = this.load();
      if (!current.ok) return { ok: false, error: current.error };
      try {
        getBackend().setItem(PREFERENCES_KEY, JSON.stringify({ ...current.value, navCollapsed: collapsed }));
        return { ok: true };
      } catch (error) { return { ok: false, error }; }
    }
  };
}
