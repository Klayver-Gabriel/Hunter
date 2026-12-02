import * as calculationsUI from './calculationsUI.js';
import { createComponentEditor } from './componentEditor.js';
import { getCalculableComponents } from '../domain/calculableComponents.js';
import { calculateCharacter } from '../auto_calc_engine/characterCalculator.js';
import { displayName } from '../domain/componentCatalog.js';
import * as C from '../domain/character.js';
import * as F from '../auto_calc_engine/formulaEvaluator.js';
import * as systemsUI from './systemsUI.js';
import * as modal from './modal.js';
import { preserveFocus } from './focus.js';
import { createPageNavigation } from './pageNavigation.js';
import { createNameEditor } from './componentNames.js';
import { createPhotoDataUrl } from './photo.js';
import { createPreferences } from '../infrastructure/preferences.js';
import { initNavigationCollapse } from './navigationCollapse.js';
import { createRecordsUI } from './recordsUI.js';
import { escapeHTML } from './html.js';
import { createThemeStorage } from '../infrastructure/themeStorage.js';
import { createThemeManager } from '../application/themeManager.js';
import { createThemeRenderer } from './themeRenderer.js';
import { createLayoutManager } from './layoutManager.js';
import { createThemeEditor } from './themeEditor.js';
import { createThemeGallery } from './themeGallery.js';

let character = null;
let componentEditor;
let store = null;
let nameEditor = null;
let navigation = null;
let preferences = null;
let recordsUI = null;
let themeManager = null;
let themeRenderer = null;
let layoutManager = null;
let themeEditor = null;
let themeGallery = null;
let readOnly = false;
const readOnlyOriginal = new WeakMap();

const RANK_COLOR_VAR = {
  'Low Rank': '--rank-low',
  'High Rank': '--rank-high',
  'Master Rank': '--rank-master',
  'Monster Hunter': '--rank-mhunter'
};

function init(applicationStore, { systems = [], remote = false, remoteApi = null, user = null, sheetId = null } = {}) {
  store = applicationStore; character = store.getState();
  preferences = createPreferences(() => localStorage);
  const savedPreferences = preferences.load();
  initNavigationCollapse(preferences);
  document.getElementById('record-view-status').textContent = savedPreferences.ok
    ? '' : 'Preferências indisponíveis; as listas serão exibidas em grade.';
  systemsUI.init(store, systems, { remote }); calculationsUI.init(store);
  nameEditor = createNameEditor(store, document.getElementById('app'));
  componentEditor = createComponentEditor(store, document.getElementById('app'));
  calculationsUI.setComponentEditor(componentEditor);
  navigation = createPageNavigation({ remote });
  recordsUI = createRecordsUI({ store, preferences, onAfterRender: () => { nameEditor.render(); themeRenderer?.refreshIcons(themeManager?.getActiveTheme()); } });

  themeManager = createThemeManager({
    storage: createThemeStorage(() => localStorage),
    remoteApi,
    authorName: user?.name || 'Você'
  });
  if (sheetId || character?.id) themeManager.setCurrentSheet(sheetId || character.id);
  themeRenderer = createThemeRenderer();
  layoutManager = createLayoutManager();
  layoutManager.setOnToggleGroupCollapse((groupId, collapsed) => {
    const active = themeManager.getActiveTheme();
    if (active.origin === 'builtin') return;
    const group = active.layout.visualGroups.find(g => g.id === groupId);
    if (group) {
      group.collapsed = collapsed;
      themeManager.saveTheme(active, { applyToCurrentSheet: false })
        .then(result => {
          if (result?.sync && result.sync.ok === false) console.warn(result.sync.warning);
        })
        .catch(error => console.warn('[themes] Falha ao salvar colapso de grupo visual.', error));
    }
  });
  themeGallery = createThemeGallery({
    themeManager,
    onEditTheme: () => themeEditor.open('colors')
  });
  themeEditor = createThemeEditor({
    themeManager,
    onOpenGallery: () => themeGallery.open()
  });

  themeManager.subscribe((theme, reason) => {
    const syncBaseTheme = ['apply', 'save', 'preview', 'default', 'hydrate'].includes(reason);
    themeRenderer.render(theme, { syncBaseTheme });
    layoutManager.apply(theme);
    nameEditor.render();
  });

  document.getElementById('btn-theme-editor')?.addEventListener('click', () => themeEditor.open());
  document.getElementById('btn-theme-gallery')?.addEventListener('click', () => themeGallery.open());

  bindFieldInputs(); bindCharacterPhoto(); bindResourceAdd(); recordsUI.init();
  store.subscribe(next => { character = next; preserveFocus(renderAll); });
  if (themeManager.getActiveTheme().id !== 'preset_codex') {
    document.documentElement.dataset.theme = themeManager.getActiveTheme().baseTheme;
  }
  renderAll();
}

function renderAll() {
  renderInfoFields();
  renderSystemLabel();
  renderCharacterPhoto();
  renderSeal();
  renderAttributes();
  renderResources();
  renderCharacteristics();
  recordsUI.render(character, { readOnly });
  systemsUI.renderAll();
  calculationsUI.render();
  if (themeManager) {
    const activeTheme = themeManager.getActiveTheme();
    themeRenderer.render(activeTheme, { syncBaseTheme: false });
    layoutManager.apply(activeTheme);
  }
  nameEditor.render();
  componentEditor.render();
  navigation.render();
  recordsUI.renderHeading();
  applyReadOnly();
}

function applyReadOnly() {
  const app = document.getElementById('app');
  app.classList.toggle('sheet-readonly', readOnly);
  const note = document.getElementById('sheet-access-note');
  note.hidden = !readOnly;
  modal.setReadOnly(readOnly);
  for (const control of app.querySelectorAll('[contenteditable],input,textarea,select,button')) {
    const isContentEditable = control.hasAttribute('contenteditable');
    const allowedButton = control.matches('.tab-btn,[data-record-view],[data-group-toggle],.theme-visual-group__toggle,#btn-my-sheets,#btn-theme,#btn-theme-editor,#btn-theme-gallery');
    if (!readOnly) {
      const original = readOnlyOriginal.get(control);
      if (original) {
        if (isContentEditable) control.setAttribute('contenteditable', original.contentEditable);
        if ('readOnly' in control) control.readOnly = original.readOnly;
        if ('disabled' in control) control.disabled = original.disabled;
        readOnlyOriginal.delete(control);
      }
      continue;
    }
    if (!readOnlyOriginal.has(control)) readOnlyOriginal.set(control, {
      contentEditable: control.getAttribute('contenteditable'), readOnly: control.readOnly, disabled: control.disabled
    });
    if (isContentEditable) control.setAttribute('contenteditable', 'false');
    else if (control.matches('input[type="search"]')) continue;
    else if ('readOnly' in control && control.type !== 'checkbox' && control.type !== 'radio' && control.type !== 'range' && control.type !== 'file') control.readOnly = true;
    else if ('disabled' in control && !(control.tagName === 'BUTTON' && allowedButton)) control.disabled = true;
  }
}

export function setReadOnly(value) {
  readOnly = Boolean(value);
  renderAll();
}

function renderSystemLabel() {
  const badge = document.getElementById('workspace-system');
  const name = document.getElementById('workspace-system-name');
  const railCard = document.getElementById('nav-system-card');
  const railName = document.getElementById('nav-system-name');
  const profiles = store.getSystemProfiles?.() || [];
  const profile = profiles.find(item => item.id === character.systemId);
  const builtInNames = { dnd5e: 'D&D 5e', tormenta20: 'Tormenta20' };
  const systemName = profile?.title || character.systemTitle || builtInNames[character.systemId] || character.systemId || '';
  badge.hidden = !systemName;
  railCard.hidden = !systemName;
  name.textContent = systemName;
  railName.textContent = systemName;
}

function renderInfoFields() {
  document.querySelectorAll('[data-field^="info."]').forEach(el => {
    const path = el.dataset.field;
    const value = C.get(character, path);
    if (el.tagName === 'INPUT' || el.tagName === 'SELECT') {
      el.value = value ?? '';
    } else {
      el.textContent = (value === '' || value == null) ? el.dataset.placeholder || '' : value;
    }
  });
}

function bindFieldInputs() {
  document.querySelectorAll('[data-field^="info."]').forEach(el => {
    const path = el.dataset.field;
    el.setAttribute('aria-label', el.closest('.field')?.querySelector('label')?.textContent || 'Nome do Caçador');
    const isNumber = el.type === 'number';
    const eventName = (el.tagName === 'SELECT' || el.type === 'number') ? 'change' : 'blur';

    el.addEventListener(eventName, () => {
      let value = (el.tagName === 'INPUT' || el.tagName === 'SELECT') ? el.value : el.textContent.trim();
      if (isNumber) value = Number(value) || 0;
      if (C.get(character, path) === value) return;
      store.dispatch('setField', { path, value });
    });

    // contenteditable: Enter confirma e tira o foco, em vez de quebrar linha
    if (el.isContentEditable) {
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); el.blur(); }
      });
    }
  });
}

function renderSeal() {
  const seal = document.getElementById('guild-seal');
  const levelEl = document.getElementById('seal-level');
  const rankEl = document.getElementById('seal-rank');
  const rank = character.info.guildRank || 'Low Rank';
  const varName = RANK_COLOR_VAR[rank] || '--rank-low';

  levelEl.textContent = character.info.level || 1;
  rankEl.textContent = rank;
  seal.style.setProperty('--rank-color', `var(${varName})`);
}

function renderCharacterPhoto() {
  const trigger = document.getElementById('btn-character-photo');
  const image = document.getElementById('character-photo');
  const photo = character.info.photo || '';
  const navImage = document.getElementById('nav-character-photo');
  const navInitial = document.getElementById('nav-character-initial');
  const characterName = character.info.name?.trim() || 'Caçador';
  trigger.style.setProperty('--portrait-width', `${character.info.photoWidth}px`);
  trigger.style.setProperty('--portrait-height', `${character.info.photoHeight}px`);
  trigger.style.setProperty('--portrait-x', `${character.info.photoX}%`);
  trigger.style.setProperty('--portrait-y', `${character.info.photoY}%`);
  trigger.style.setProperty('--portrait-zoom', `${character.info.photoZoom / 100}`);
  trigger.setAttribute('aria-label', photo ? 'Editar foto do personagem' : 'Adicionar foto do personagem');
  image.hidden = !photo;
  if (photo) {
    image.src = photo;
    image.alt = `Retrato de ${character.info.name || 'personagem'}`;
  } else {
    image.removeAttribute('src');
    image.alt = '';
  }
  document.getElementById('character-photo-placeholder').hidden = Boolean(photo);
  navImage.hidden = !photo;
  if (photo) navImage.src = photo;
  else navImage.removeAttribute('src');
  navInitial.textContent = characterName.charAt(0).toLocaleUpperCase('pt-BR');
  document.getElementById('nav-character-name').textContent = characterName;
}

function bindCharacterPhoto() {
  const dialog = document.getElementById('character-photo-editor');
  const form = document.getElementById('character-photo-editor-form');
  const image = document.getElementById('character-photo-editor-image');
  const placeholder = document.getElementById('character-photo-editor-placeholder');
  const input = document.getElementById('character-photo-editor-input');
  const replace = document.getElementById('btn-character-photo-replace');
  const remove = document.getElementById('btn-character-photo-delete');
  const apply = document.getElementById('btn-character-photo-apply');
  const status = document.getElementById('character-photo-editor-status');
  let request = 0;
  let draft = null, pending = false;

  function readSettings() {
    for (const key of ['width', 'height', 'x', 'y', 'zoom']) {
      const raw = form.elements[key].value;
      const value = Number(raw);
      if (raw !== '' && Number.isFinite(value)) draft[key] = value;
    }
  }

  function renderDraft() {
    if (!draft) return;
    const preview = document.getElementById('character-photo-editor-preview');
    preview.style.setProperty('--portrait-width', `${draft.width}px`);
    preview.style.setProperty('--portrait-height', `${draft.height}px`);
    preview.style.setProperty('--portrait-x', `${draft.x}%`);
    preview.style.setProperty('--portrait-y', `${draft.y}%`);
    preview.style.setProperty('--portrait-zoom', `${draft.zoom / 100}`);
    image.hidden = !draft.photo;
    if (draft.photo) image.src = draft.photo;
    else image.removeAttribute('src');
    placeholder.hidden = Boolean(draft.photo);
    replace.textContent = draft.photo ? 'Trocar foto' : 'Adicionar foto';
    remove.hidden = !draft.photo;
    document.getElementById('character-photo-zoom-value').value = `${draft.zoom}%`;
    document.getElementById('character-photo-x-value').value = `${draft.x}%`;
    document.getElementById('character-photo-y-value').value = `${draft.y}%`;
    apply.disabled = pending;
  }

  function openEditor() {
    if (dialog.open) return;
    request++;
    draft = {
      photo: character.info.photo || '',
      width: character.info.photoWidth,
      height: character.info.photoHeight,
      x: character.info.photoX,
      y: character.info.photoY,
      zoom: character.info.photoZoom
    };
    for (const key of ['width', 'height', 'x', 'y', 'zoom']) form.elements[key].value = draft[key];
    status.textContent = '';
    pending = false;
    renderDraft();
    dialog.showModal();
  }

  document.getElementById('btn-character-photo').addEventListener('click', openEditor);
  replace.addEventListener('click', () => { input.value = ''; input.click(); });
  remove.addEventListener('click', () => {
    request++;
    pending = false;
    input.value = '';
    draft.photo = '';
    status.textContent = 'A foto será removida ao aplicar.';
    renderDraft();
  });
  form.querySelectorAll('[name]').forEach(control => control.addEventListener('input', () => {
    readSettings();
    renderDraft();
  }));
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file || !draft) return;
    const currentRequest = ++request;
    pending = true;
    status.textContent = 'Preparando foto…';
    renderDraft();
    try {
      const photo = await createPhotoDataUrl(file);
      if (currentRequest !== request || !dialog.open) return;
      draft.photo = photo;
      status.textContent = '';
      renderDraft();
    } catch (error) {
      if (currentRequest === request && dialog.open) status.textContent = error.message;
    } finally {
      if (currentRequest === request) {
        pending = false;
        input.value = '';
        if (dialog.open) renderDraft();
      }
    }
  });
  document.getElementById('btn-character-photo-cancel').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!draft || pending || !form.reportValidity()) return;
    readSettings();
    try {
      store.dispatch('setCharacterPortrait', {
        photo: draft.photo, width: draft.width, height: draft.height,
        x: draft.x, y: draft.y, zoom: draft.zoom
      });
      dialog.close();
    } catch (error) { status.textContent = error.message; }
  });
  dialog.addEventListener('close', () => {
    request++;
    pending = false;
    input.value = '';
    draft = null;
  });
}

function renderAttributes() {
  const grid = document.getElementById('attr-grid');
  grid.innerHTML = C.ATTRS.map(key => {
    const computed = calculateCharacter(character);
    const score = computed.values[`attribute:${key}`];
    const rule = character.calculations.rules[`attribute:${key}`];
    const label = displayName(character, store.getDocument().sheetAppearance, `attribute:${key}`, C.ATTR_LABELS[key]);
    const modVal = F.mod(score);
    return `
      <div class="attr-tile">
        <div class="attr-tile__label" data-component-label="attribute:${key}">${C.ATTR_LABELS[key]}</div>
        <input class="attr-tile__score field-input mono" type="number"
               data-attr="${key}" aria-label="${escapeHTML(label)}" value="${score ?? ''}" ${rule?.min != null ? `min="${rule.min}"` : ''} ${rule?.max != null ? `max="${rule.max}"` : ''} ${rule && !['manual', 'default'].includes(rule.mode) ? 'readonly' : ''}>
        <span class="attr-tile__mod" data-neg="${modVal < 0}">${score == null ? 'Erro' : F.modStr(score)}</span>${computed.errors[`attribute:${key}`] ? `<small class="rule-errors">${escapeHTML(computed.errors[`attribute:${key}`])}</small>` : ''}
      </div>`;
  }).join('');

  grid.querySelectorAll('[data-attr]').forEach(input => {
    input.addEventListener('change', () => {
      const key = input.dataset.attr;
      const computed = calculateCharacter(character);
      const bonus = (computed.values[`attribute:${key}`] ?? 0) - (computed.baseValues[`attribute:${key}`] ?? 0);
      store.dispatch('setAttribute', { key, value: Number(input.value) - bonus });
    });
  });
}

function renderResources() {
  const stack = document.getElementById('resource-stack');
  const components = getCalculableComponents(store.getDocument());
  stack.innerHTML = character.resources.map(r => {
    const computed = calculateCharacter(character);
    const maximum = computed.values[`resource:${r.id}`];
    const automatic = !components.find(c => c.id === `resource:${r.id}`).inlineManual;
    const pct = F.percent(r.current, maximum);
    const typeClass = ['hp', 'atp', 'sanidade', 'evo'].includes(r.type)
      ? `resource--${r.type}` : 'resource--custom';
    return `
      <div class="resource ${typeClass}" data-id="${r.id}">
        <div class="resource__head">
          <span class="resource__name field-input" data-res-name="${r.id}" data-component-label="resource:${r.id}">${escapeHTML(r.name)}</span>
          <span class="resource__values">
            <label class="resource-value"><span class="resource-value__label">${escapeHTML(r.name)} atual</span><input type="number" class="field-input mono" data-res-current="${r.id}" value="${r.current}"></label>
            <span>/</span>
            <label class="resource-value"><span class="resource-value__label">${escapeHTML(r.name)} máximo</span><input type="number" class="field-input mono" data-res-max="${r.id}" value="${maximum ?? ''}" ${automatic ? 'readonly title="Calculado automaticamente"' : ''}></label>
            ${r.removable ? `<button class="resource__remove" data-res-remove="${r.id}" title="Remover">&times;</button>` : ''}
          </span>
        </div>
        ${computed.errors[`resource:${r.id}`] ? `<p class="rule-errors">${escapeHTML(computed.errors[`resource:${r.id}`])}</p>` : ''}
        <div class="resource__track">
          <div class="resource__fill" style="width:${pct}%"></div>
        </div>
      </div>`;
  }).join('');

  stack.querySelectorAll('[data-res-current], [data-res-max]').forEach(input => {
    const resize = () => {
      input.style.setProperty('--resource-value-width', `${Math.max(1, input.value.length)}ch`);
      input.title = input.readOnly ? `Calculado automaticamente: ${input.value}` : input.value;
    };
    resize();
    input.addEventListener('input', resize);
  });

  stack.querySelectorAll('[data-res-current]').forEach(input => {
    input.addEventListener('change', () => updateResource(input.dataset.resCurrent, 'current', input.value));
  });
  stack.querySelectorAll('[data-res-max]').forEach(input => {
    input.addEventListener('change', () => updateResource(input.dataset.resMax, 'max', input.value));
  });
  stack.querySelectorAll('[data-res-remove]').forEach(btn => {
    btn.addEventListener('click', () => {
      try { store.dispatch('removeResource', { id: btn.dataset.resRemove }); }
      catch (error) { document.getElementById('calculation-error').textContent = error.message; navigation.select('calculations', { focus: true, push: true }); }
    });
  });
}

function renderCharacteristics() {
  const result = calculateCharacter(character), appearance = store.getDocument().sheetAppearance;
  document.getElementById('characteristic-values').innerHTML = character.calculations.characteristics.map(item => {
    const id = `characteristic:${item.id}`, labelId = `record:characteristics:${item.id}`;
    return `<article class="calculation-card"><h3 data-component-label="${labelId}">${escapeHTML(displayName(character, appearance, labelId, item.name))}</h3><strong>${result.values[id] ?? 'Erro de cálculo'}</strong>${result.errors[id] ? `<p class="rule-errors">${escapeHTML(result.errors[id])}</p>` : ''}</article>`;
  }).join('');
  document.getElementById('characteristics-panel').hidden = !character.calculations.characteristics.length;
}

function updateResource(id, key, rawValue) {
  if (key === 'max') {
    const computed = calculateCharacter(character);
    rawValue = Number(rawValue) - ((computed.values[`resource:${id}`] ?? 0) - (computed.baseValues[`resource:${id}`] ?? 0));
  }
  store.dispatch('setResource', { id, key, value: rawValue });
}

function bindResourceAdd() {
  document.getElementById('btn-add-resource').addEventListener('click', () => store.dispatch('addResource'));
}

function setActiveSheetId(id) {
  themeManager?.setCurrentSheet(id);
}

async function hydrateRemoteThemes() {
  if (!themeManager) return;
  try { await themeManager.hydrateRemote(); }
  catch { /* Local fallback remains active if remote themes fail to load. */ }
}

function openSharedThemePreview(shareToken) {
  return themeGallery?.open({ shareToken });
}

function selectPage(key) { navigation.select(key, { focus: true, push: true }); }

export { init, renderAll, selectPage, setActiveSheetId, hydrateRemoteThemes, openSharedThemePreview };
