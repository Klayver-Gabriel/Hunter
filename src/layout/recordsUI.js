import { calculateCharacter } from '../auto_calc_engine/characterCalculator.js';
import { displayName } from '../domain/componentCatalog.js';
import * as calculationsUI from './calculationsUI.js';
import { escapeHTML } from './html.js';
import * as modal from './modal.js';

export const RECORD_TABS = ['powers', 'spells', 'journal'];

const TAB_DESCRIPTIONS = {
  powers: name => `Habilidades registradas para ${name}`,
  spells: name => `Magias e grimório de ${name}`,
  journal: name => `Anotações da jornada de ${name}`
};

const ENTRY_CONFIG = {
  powers: {
    eyebrow: 'Poder',
    addLabel: 'Adicionar poder',
    searchPlaceholder: 'Filtrar poderes',
    listLabel: 'Poderes',
    fields: [
      { key: 'source', label: 'Origem / Tipo', type: 'text' },
      { key: 'description', label: 'Descrição', type: 'textarea', rows: 6 }
    ],
    subtitle: entry => entry.source || ''
  },
  spells: {
    eyebrow: 'Magia',
    addLabel: 'Adicionar magia',
    searchPlaceholder: 'Filtrar magias',
    listLabel: 'Magias',
    fields: [
      { key: 'level', label: 'Círculo / Nível', type: 'text' },
      { key: 'school', label: 'Escola', type: 'text' },
      { key: 'description', label: 'Descrição', type: 'textarea', rows: 6 }
    ],
    subtitle: entry => [entry.level, entry.school].filter(Boolean).join(' · ')
  },
  journal: {
    eyebrow: 'Anotação do Diário',
    addLabel: 'Adicionar anotação',
    searchPlaceholder: 'Filtrar diário',
    listLabel: 'Diário',
    fields: [
      { key: 'date', label: 'Data / Sessão', type: 'text' },
      { key: 'description', label: 'Anotação', type: 'textarea', rows: 8 }
    ],
    subtitle: entry => entry.date || ''
  }
};

export function createRecordsUI({ store, preferences, onAfterRender = null }) {
  let character = store.getState();
  let recordViews = preferences.load().value.recordViews;
  let recordSearch = '';
  let readOnly = false;
  let openMenuState = null;
  let activeDrag = null;
  let justDragged = false;
  let groupDialogMode = null;

  function activeRecordTab() {
    return RECORD_TABS.find(name => document.getElementById(`tab-btn-${name}`)?.getAttribute('aria-selected') === 'true') || RECORD_TABS[0];
  }

  function closeActionMenu({ restoreFocus = false } = {}) {
    if (!openMenuState) return;
    const { menu, trigger } = openMenuState;
    menu.remove();
    trigger.setAttribute('aria-expanded', 'false');
    openMenuState = null;
    if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
  }

  function renderViewControls(activeName) {
    document.querySelectorAll('[data-record-view]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.recordView === recordViews[activeName]));
    });
  }

  function renderToolbar(activeName) {
    const config = ENTRY_CONFIG[activeName];
    document.getElementById('record-add').textContent = config.addLabel;
    document.getElementById('record-search').placeholder = config.searchPlaceholder;
    const groupButton = document.getElementById('record-add-group');
    if (groupButton) groupButton.hidden = activeName !== 'powers' || readOnly;
  }

  function renderPageHeading(activeName) {
    if (document.documentElement.dataset.activePage !== 'records') return;
    const appearance = store.getDocument().sheetAppearance;
    const label = displayName(character, appearance, `tab:${activeName}`, ENTRY_CONFIG[activeName].listLabel);
    const charName = character.info.name?.trim() || 'Caçador';
    document.getElementById('page-title').textContent = label;
    document.getElementById('page-description').textContent = TAB_DESCRIPTIONS[activeName](charName);
  }

  function renderSearchStatus(activeName) {
    const status = document.getElementById('record-search-status');
    const reorderStatus = document.getElementById('record-reorder-status');
    const query = recordSearch.trim();
    if (!query) {
      status.textContent = '';
      if (reorderStatus) { reorderStatus.hidden = true; reorderStatus.textContent = ''; }
      return;
    }
    const config = ENTRY_CONFIG[activeName];
    const visible = character[activeName].filter(entry => matchesRecordSearch(entry, config, recordSearch)).length;
    status.textContent = `${visible} ${visible === 1 ? 'resultado' : 'resultados'} em ${config.listLabel}.`;
    if (reorderStatus) {
      reorderStatus.hidden = false;
      reorderStatus.textContent = 'Limpe o filtro para reordenar os registros.';
    }
  }

  function setRecordView(mode) {
    const listName = activeRecordTab();
    recordViews[listName] = mode;
    document.getElementById(`tab-${listName}`).dataset.viewMode = mode;
    renderViewControls(listName);
    const result = preferences.saveRecordView(listName, mode);
    document.getElementById('record-view-status').textContent = result.ok
      ? '' : 'Visualização alterada, mas não foi possível salvar a preferência.';
  }

  function switchTab(activeName) {
    closeActionMenu();
    RECORD_TABS.forEach(name => {
      const btn = document.getElementById(`tab-btn-${name}`);
      const panel = document.getElementById(`tab-${name}`);
      const isActive = name === activeName;
      btn.setAttribute('aria-selected', String(isActive));
      panel.hidden = !isActive;
    });
    renderViewControls(activeName);
    renderToolbar(activeName);
    renderSearchStatus(activeName);
    renderPageHeading(activeName);
  }

  function matchesRecordSearch(entry, config, query) {
    const normalizedQuery = normalizeSearch(query);
    if (!normalizedQuery) return true;
    const groupTitle = entry.groupId
      ? (character.powerGroups || []).find(g => g.id === entry.groupId)?.title
      : '';
    const content = [entry.title, groupTitle, ...config.fields.map(field => entry[field.key])]
      .filter(Boolean)
      .join(' ');
    return normalizeSearch(content).includes(normalizedQuery);
  }

  function buildPowerFields() {
    const groups = character.powerGroups || [];
    if (!groups.length) return ENTRY_CONFIG.powers.fields;
    return [
      ...ENTRY_CONFIG.powers.fields,
      {
        key: 'groupId',
        label: 'Grupo',
        type: 'select',
        options: [
          { value: '', label: 'Sem grupo' },
          ...groups.map(group => ({ value: group.id, label: group.title }))
        ]
      }
    ];
  }

  function openEntryModal(listName, entryId, defaults = null) {
    closeActionMenu();
    const config = ENTRY_CONFIG[listName];
    const entry = entryId ? character[listName].find(e => e.id === entryId) : null;
    if (listName === 'spells') { calculationsUI.openSpell(entry); return; }
    modal.open({
      eyebrow: displayName(character, store.getDocument().sheetAppearance, `tab:${listName}`, config.eyebrow),
      entry,
      defaults,
      fields: listName === 'powers' ? buildPowerFields() : config.fields,
      onSave: data => store.dispatch('saveEntry', { list: listName, id: entry?.id, data }),
      onDelete: entry ? () => store.dispatch('deleteEntry', { list: listName, id: entry.id }) : null
    });
  }

  function openGroupDialog(mode, group = null) {
    closeActionMenu();
    const dialog = document.getElementById('power-group-dialog');
    const titleEl = document.getElementById('power-group-dialog-title');
    const input = document.getElementById('power-group-title-input');
    const errorEl = document.getElementById('power-group-error');
    if (!dialog || readOnly) return;
    groupDialogMode = { mode, groupId: group?.id || null };
    titleEl.textContent = mode === 'rename' ? 'Renomear grupo' : 'Novo grupo';
    input.value = group?.title || '';
    errorEl.hidden = true;
    errorEl.textContent = '';
    dialog.showModal();
    input.focus();
    input.select();
  }

  function buildEntryCardHTML(listName, entry, index, config, calculated) {
    const groupId = listName === 'powers' ? (entry.groupId || '') : '';
    const subtitle = config.subtitle(entry);
    const dragDisabled = readOnly || Boolean(recordSearch.trim());
    const indexLabel = String(index + 1).padStart(2, '0');
    return `
      <article class="entry-card" data-entry-id="${escapeHTML(entry.id)}" data-list="${escapeHTML(listName)}" ${groupId ? `data-group-id="${escapeHTML(groupId)}"` : ''}>
        <div class="entry-card__gutter">
          <button type="button" class="entry-card__handle" data-drag-handle aria-label="Arrastar ${escapeHTML(entry.title)} para reordenar" title="${dragDisabled ? 'Limpe a busca para reordenar' : 'Arrastar para reordenar'}" ${dragDisabled ? 'disabled' : ''}>
            <span class="entry-card__index mono">${indexLabel}</span>
            <svg class="entry-card__grip" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="5" cy="4" r="1.2"/><circle cx="11" cy="4" r="1.2"/>
              <circle cx="5" cy="8" r="1.2"/><circle cx="11" cy="8" r="1.2"/>
              <circle cx="5" cy="12" r="1.2"/><circle cx="11" cy="12" r="1.2"/>
            </svg>
          </button>
        </div>
        <div class="entry-card__main" data-entry-open tabindex="0" role="button">
          <div class="entry-card__kicker entry-card__subtitle">${escapeHTML(subtitle)}</div>
          <div class="entry-card__title" data-component-label="record:${listName}:${escapeHTML(entry.id)}">${escapeHTML(entry.title)}</div>
          ${listName === 'spells' ? spellSummary(calculated.spells[entry.id], entry.id, character, store.getDocument().sheetAppearance) : ''}
          <div class="entry-card__excerpt">${escapeHTML(entry.description || '')}</div>
        </div>
        <div class="entry-card__actions">
          <button type="button" class="entry-card__menu-btn" data-entry-menu aria-haspopup="menu" aria-expanded="false" aria-label="Ações de ${escapeHTML(entry.title)}" title="Mais opções">
            <span aria-hidden="true">⋯</span>
          </button>
        </div>
      </article>`;
  }

  function renderPowersPanel(panel, config, calculated) {
    const groups = character.powerGroups || [];
    const filtered = character.powers.filter(entry => matchesRecordSearch(entry, config, recordSearch));
    const hasSearch = Boolean(recordSearch.trim());

    if (groups.length === 0) {
      const cardsHTML = filtered.map((entry, idx) => buildEntryCardHTML('powers', entry, idx, config, calculated)).join('');
      const emptyHTML = filtered.length === 0
        ? `<div class="empty-hint">${character.powers.length === 0
          ? 'Nenhum poder registrado ainda. Use "Adicionar poder" para criar o primeiro.'
          : 'Nenhum poder corresponde à busca.'}</div>` : '';
      panel.innerHTML = `<div class="record-group record-group--flat"><div class="record-group-items card-grid" data-group-drop="">${emptyHTML}${cardsHTML}</div></div>`;
      return;
    }

    const byGroup = new Map([['', []], ...groups.map(group => [group.id, []])]);
    for (const entry of filtered) {
      const key = entry.groupId && byGroup.has(entry.groupId) ? entry.groupId : '';
      byGroup.get(key).push(entry);
    }

    const totalByGroup = new Map([['', 0], ...groups.map(group => [group.id, 0])]);
    for (const entry of character.powers) {
      const key = entry.groupId && totalByGroup.has(entry.groupId) ? entry.groupId : '';
      totalByGroup.set(key, totalByGroup.get(key) + 1);
    }

    const sectionsHTML = groups.map((group, groupIndex) => {
      const items = byGroup.get(group.id) || [];
      if (hasSearch && items.length === 0) return '';
      const collapsed = Boolean(group.collapsed) && !hasSearch;
      const cardsHTML = items.map((entry, idx) => buildEntryCardHTML('powers', entry, idx, config, calculated)).join('');
      const emptyGroupHTML = items.length === 0
        ? `<div class="empty-hint empty-hint--group">${hasSearch ? 'Nenhum poder neste grupo.' : 'Arraste poderes para cá ou adicione um novo poder.'}</div>` : '';

      return `
        <section class="record-group" data-group-id="${escapeHTML(group.id)}" aria-label="${escapeHTML(group.title)}">
          <header class="record-group__header">
            <button type="button" class="record-group__toggle" data-group-toggle="${escapeHTML(group.id)}" aria-expanded="${String(!collapsed)}">
              <svg class="record-group__chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5 6l3 4 3-4"/></svg>
              <h3 class="record-group__title">${escapeHTML(group.title)}</h3>
              <span class="record-group__count mono">${items.length}</span>
            </button>
            <div class="record-group__actions">
              <button type="button" class="btn btn--ghost btn--xs" data-group-add-power="${escapeHTML(group.id)}">+ Poder</button>
              ${groups.length > 1 ? `
                <button type="button" class="btn btn--ghost btn--xs" data-group-move="${escapeHTML(group.id)}" data-dir="-1" aria-label="Mover grupo ${escapeHTML(group.title)} para cima" ${groupIndex === 0 ? 'disabled' : ''}>↑</button>
                <button type="button" class="btn btn--ghost btn--xs" data-group-move="${escapeHTML(group.id)}" data-dir="1" aria-label="Mover grupo ${escapeHTML(group.title)} para baixo" ${groupIndex === groups.length - 1 ? 'disabled' : ''}>↓</button>
              ` : ''}
              <button type="button" class="btn btn--ghost btn--xs" data-group-rename="${escapeHTML(group.id)}">Renomear</button>
              <button type="button" class="btn btn--ghost btn--xs" data-group-delete="${escapeHTML(group.id)}">Excluir</button>
            </div>
          </header>
          <div class="record-group__body" ${collapsed ? 'hidden' : ''}>
            <div class="record-group-items card-grid" data-group-drop="${escapeHTML(group.id)}">${emptyGroupHTML}${cardsHTML}</div>
          </div>
        </section>`;
    }).join('');

    const ungrouped = byGroup.get('') || [];
    const showUngrouped = ungrouped.length > 0 || !hasSearch;
    const ungroupedCardsHTML = ungrouped.map((entry, idx) => buildEntryCardHTML('powers', entry, idx, config, calculated)).join('');
    const ungroupedEmptyHTML = ungrouped.length === 0
      ? '<div class="empty-hint empty-hint--group">Solte aqui para remover de um grupo.</div>' : '';
    const ungroupedHTML = showUngrouped ? `
      <section class="record-group record-group--ungrouped ${ungrouped.length === 0 ? 'record-group--drop-only' : ''}" data-group-id="" aria-label="Sem grupo">
        <header class="record-group__header">
          <div class="record-group__label">
            <h3 class="record-group__title">Sem grupo</h3>
            <span class="record-group__count mono">${ungrouped.length}</span>
          </div>
        </header>
        <div class="record-group__body">
          <div class="record-group-items card-grid" data-group-drop="">${ungroupedEmptyHTML}${ungroupedCardsHTML}</div>
        </div>
      </section>` : '';

    const searchEmpty = hasSearch && filtered.length === 0
      ? '<div class="empty-hint">Nenhum poder corresponde à busca.</div>' : '';

    panel.innerHTML = searchEmpty + sectionsHTML + ungroupedHTML;
  }

  function renderEntryList(listName) {
    closeActionMenu();
    const panel = document.getElementById(`tab-${listName}`);
    panel.dataset.viewMode = recordViews[listName];
    const config = ENTRY_CONFIG[listName];
    const calculated = calculateCharacter(character);

    if (listName === 'powers') {
      renderPowersPanel(panel, config, calculated);
      return;
    }

    const entries = character[listName].filter(entry => matchesRecordSearch(entry, config, recordSearch));
    const cardsHTML = entries.map((entry, idx) => buildEntryCardHTML(listName, entry, idx, config, calculated)).join('');
    const emptyHTML = entries.length === 0
      ? `<div class="empty-hint">${character[listName].length === 0
        ? 'Nenhum registro ainda. Use o botão para criar o primeiro.'
        : 'Nenhum registro corresponde à busca.'}</div>` : '';

    panel.innerHTML = `<div class="record-group record-group--flat"><div class="record-group-items card-grid" data-group-drop="">${emptyHTML}${cardsHTML}</div></div>`;
  }

  function stepEntry(listName, entryId, direction) {
    const entry = character[listName].find(e => e.id === entryId);
    if (!entry) return;
    const peers = listName === 'powers'
      ? character.powers.filter(p => (p.groupId || null) === (entry.groupId || null))
      : character[listName];
    const idx = peers.findIndex(e => e.id === entryId);
    const targetIdx = idx + direction;
    if (idx === -1 || targetIdx < 0 || targetIdx >= peers.length) return;
    const beforeId = direction < 0 ? peers[targetIdx].id : (peers[targetIdx + 1]?.id ?? null);
    store.dispatch('moveEntry', {
      list: listName,
      id: entryId,
      groupId: listName === 'powers' ? (entry.groupId || null) : undefined,
      beforeId
    });
    const selector = `#tab-${CSS.escape(listName)} .entry-card[data-entry-id="${CSS.escape(entryId)}"] [data-entry-menu]`;
    document.querySelector(selector)?.focus({ preventScroll: true });
  }

  function openEntryActionMenu(button) {
    const card = button.closest('.entry-card[data-entry-id]');
    if (!card || readOnly) return;
    const listName = card.dataset.list;
    const entryId = card.dataset.entryId;
    const entry = character[listName]?.find(e => e.id === entryId);
    if (!entry) return;

    if (openMenuState?.trigger === button) { closeActionMenu({ restoreFocus: true }); return; }
    closeActionMenu();

    const peers = listName === 'powers'
      ? character.powers.filter(p => (p.groupId || null) === (entry.groupId || null))
      : character[listName];
    const peerIndex = peers.findIndex(e => e.id === entryId);
    const reorderLocked = Boolean(recordSearch.trim());
    const groups = listName === 'powers' ? (character.powerGroups || []) : [];

    const menu = document.createElement('div');
    menu.className = 'entry-action-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = `
      <button type="button" class="entry-action-menu__item" role="menuitem" data-menu-action="edit">Editar</button>
      <button type="button" class="entry-action-menu__item" role="menuitem" data-menu-action="up" ${reorderLocked || peerIndex <= 0 ? 'disabled' : ''}>Mover para cima</button>
      <button type="button" class="entry-action-menu__item" role="menuitem" data-menu-action="down" ${reorderLocked || peerIndex === -1 || peerIndex >= peers.length - 1 ? 'disabled' : ''}>Mover para baixo</button>
      ${groups.length ? `
        <div class="entry-action-menu__divider" role="separator"></div>
        <div class="entry-action-menu__label">Mover para grupo</div>
        <button type="button" class="entry-action-menu__item" role="menuitem" data-menu-group="" ${!entry.groupId ? 'aria-current="true" disabled' : ''}>Sem grupo</button>
        ${groups.map(group => `
          <button type="button" class="entry-action-menu__item" role="menuitem" data-menu-group="${escapeHTML(group.id)}" ${entry.groupId === group.id ? 'aria-current="true" disabled' : ''}>${escapeHTML(group.title)}</button>
        `).join('')}
      ` : ''}
      <div class="entry-action-menu__divider" role="separator"></div>
      <button type="button" class="entry-action-menu__item entry-action-menu__item--danger" role="menuitem" data-menu-action="delete">Excluir</button>
    `;

    document.body.append(menu);
    const rect = button.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - menuRect.width - 8, rect.right - menuRect.width));
    const top = rect.bottom + 6 + menuRect.height <= window.innerHeight - 8
      ? rect.bottom + 6
      : Math.max(8, rect.top - menuRect.height - 6);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;

    button.setAttribute('aria-expanded', 'true');
    openMenuState = { menu, trigger: button };

    menu.addEventListener('click', event => {
      const actionBtn = event.target.closest('[data-menu-action]');
      const groupBtn = event.target.closest('[data-menu-group]');
      if (actionBtn) {
        const action = actionBtn.dataset.menuAction;
        if (action === 'edit') openEntryModal(listName, entryId);
        else if (action === 'up') { closeActionMenu(); stepEntry(listName, entryId, -1); }
        else if (action === 'down') { closeActionMenu(); stepEntry(listName, entryId, 1); }
        else if (action === 'delete') { closeActionMenu(); store.dispatch('deleteEntry', { list: listName, id: entryId }); }
      } else if (groupBtn) {
        const targetGroupId = groupBtn.dataset.menuGroup || null;
        closeActionMenu();
        store.dispatch('moveEntry', { list: 'powers', id: entryId, groupId: targetGroupId, beforeId: null });
      }
    });

    menu.querySelector('.entry-action-menu__item:not([disabled])')?.focus();
  }

  function findDropPosition(panel, clientX, clientY, draggedCard) {
    const isList = panel.dataset.viewMode === 'list';
    const target = document.elementFromPoint(clientX, clientY);
    if (!target || !panel.contains(target)) return null;

    let dropList = target.closest('.record-group-items[data-group-drop]');
    if (!dropList) {
      const groupSection = target.closest('.record-group[data-group-id]');
      if (groupSection) dropList = groupSection.querySelector('.record-group-items[data-group-drop]');
    }
    if (!dropList) return null;

    const cards = [...dropList.querySelectorAll(':scope > .entry-card[data-entry-id]')]
      .filter(el => el !== draggedCard && !el.hasAttribute('data-component-hidden'));

    if (cards.length === 0) return { dropList, beforeNode: null };

    const hoveredCard = target.closest('.entry-card[data-entry-id]');
    if (hoveredCard && hoveredCard.parentElement === dropList && hoveredCard !== draggedCard) {
      const rect = hoveredCard.getBoundingClientRect();
      const before = isList
        ? clientY < rect.top + rect.height / 2
        : clientY < rect.top || (clientY <= rect.bottom && clientX < rect.left + rect.width / 2);
      return {
        dropList,
        beforeNode: before ? hoveredCard : hoveredCard.nextElementSibling
      };
    }

    for (const card of cards) {
      const rect = card.getBoundingClientRect();
      if (isList) {
        if (clientY < rect.top + rect.height / 2) return { dropList, beforeNode: card };
      } else {
        if (clientY < rect.top) return { dropList, beforeNode: card };
        if (clientY <= rect.bottom && clientX < rect.left + rect.width / 2) return { dropList, beforeNode: card };
      }
    }

    return { dropList, beforeNode: null };
  }

  function nextVisibleEntryId(node, draggedCard) {
    let cursor = node;
    while (cursor) {
      if (cursor !== draggedCard && cursor.matches?.('.entry-card[data-entry-id]') && !cursor.hasAttribute('data-component-hidden')) {
        return cursor.dataset.entryId;
      }
      cursor = cursor.nextElementSibling;
    }
    return null;
  }

  function startPointerDrag(event, handle) {
    if (event.button !== 0 || readOnly || recordSearch.trim()) return;
    if (document.getElementById('app').classList.contains('is-removing-components')) return;
    const card = handle.closest('.entry-card[data-entry-id]');
    const panel = handle.closest('.tab-panel');
    if (!card || !panel) return;

    closeActionMenu();
    event.preventDefault();

    const startX = event.clientX;
    const startY = event.clientY;
    const rect = card.getBoundingClientRect();
    const originalGroup = card.closest('.record-group-items[data-group-drop]');
    const originalGroupId = originalGroup?.dataset.groupDrop || null;
    const originalBeforeId = nextVisibleEntryId(card.nextElementSibling, card);

    let started = false;
    let ghost = null;
    let placeholder = null;

    function beginVisualDrag() {
      started = true;
      document.body.classList.add('is-dragging-record');
      panel.classList.add('is-reordering');

      placeholder = document.createElement('div');
      placeholder.className = 'entry-card entry-card--placeholder';
      placeholder.style.height = `${rect.height}px`;
      placeholder.setAttribute('aria-hidden', 'true');

      ghost = card.cloneNode(true);
      ghost.classList.add('entry-card--drag-ghost');
      ghost.style.width = `${rect.width}px`;
      ghost.style.height = `${rect.height}px`;
      ghost.style.left = `${rect.left}px`;
      ghost.style.top = `${rect.top}px`;

      card.parentElement.insertBefore(placeholder, card);
      card.classList.add('entry-card--drag-source');
      document.body.append(ghost);
    }

    function updatePosition(clientX, clientY) {
      if (!started) {
        if (Math.hypot(clientX - startX, clientY - startY) < 5) return;
        beginVisualDrag();
      }
      ghost.style.left = `${rect.left + (clientX - startX)}px`;
      ghost.style.top = `${rect.top + (clientY - startY)}px`;

      if (clientY < 60) window.scrollBy(0, -10);
      else if (clientY > window.innerHeight - 60) window.scrollBy(0, 10);

      const pos = findDropPosition(panel, clientX, clientY, card);
      if (!pos) return;
      const { dropList, beforeNode } = pos;
      if (beforeNode === placeholder) return;
      if (beforeNode && beforeNode.previousElementSibling === placeholder) return;
      if (!beforeNode && dropList.lastElementChild === placeholder) return;
      dropList.insertBefore(placeholder, beforeNode);
    }

    function cleanup() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKeyDown);
      document.body.classList.remove('is-dragging-record');
      panel.classList.remove('is-reordering');
      ghost?.remove();
      placeholder?.remove();
      card.classList.remove('entry-card--drag-source');
      activeDrag = null;
    }

    function onMove(moveEvent) { updatePosition(moveEvent.clientX, moveEvent.clientY); }

    function onUp() {
      if (!started) { cleanup(); return; }
      justDragged = true;
      setTimeout(() => { justDragged = false; }, 0);
      const targetGroup = placeholder.closest('.record-group-items[data-group-drop]');
      const targetGroupId = targetGroup?.dataset.groupDrop || null;
      const targetBeforeId = nextVisibleEntryId(placeholder.nextElementSibling, card);
      const listName = card.dataset.list;
      const entryId = card.dataset.entryId;
      cleanup();

      if (targetGroup && (targetGroupId !== originalGroupId || targetBeforeId !== originalBeforeId)) {
        store.dispatch('moveEntry', {
          list: listName,
          id: entryId,
          groupId: listName === 'powers' ? targetGroupId : undefined,
          beforeId: targetBeforeId
        });
      }
    }

    function onCancel() { cleanup(); }
    function onKeyDown(keyEvent) { if (keyEvent.key === 'Escape') cleanup(); }

    activeDrag = { cleanup };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKeyDown);
  }

  function bindEvents() {
    RECORD_TABS.forEach(name => {
      document.getElementById(`tab-btn-${name}`).addEventListener('click', () => switchTab(name));
    });

    document.getElementById('record-search').addEventListener('input', event => {
      recordSearch = event.currentTarget.value;
      RECORD_TABS.forEach(renderEntryList);
      onAfterRender?.();
      renderSearchStatus(activeRecordTab());
    });

    document.getElementById('record-add').addEventListener('click', () => {
      recordSearch = '';
      document.getElementById('record-search').value = '';
      RECORD_TABS.forEach(renderEntryList);
      onAfterRender?.();
      renderSearchStatus(activeRecordTab());
      openEntryModal(activeRecordTab(), null);
    });

    document.getElementById('record-add-group')?.addEventListener('click', () => openGroupDialog('create'));

    document.querySelectorAll('[data-record-view]').forEach(button => {
      button.addEventListener('click', () => setRecordView(button.dataset.recordView));
    });

    const groupDialog = document.getElementById('power-group-dialog');
    const groupForm = document.getElementById('power-group-form');
    const groupInput = document.getElementById('power-group-title-input');
    const groupError = document.getElementById('power-group-error');
    document.getElementById('power-group-cancel')?.addEventListener('click', () => groupDialog.close());
    groupForm?.addEventListener('submit', event => {
      event.preventDefault();
      if (!groupDialogMode || readOnly) return;
      try {
        if (groupDialogMode.mode === 'rename') {
          store.dispatch('renamePowerGroup', { id: groupDialogMode.groupId, title: groupInput.value });
        } else {
          store.dispatch('createPowerGroup', { title: groupInput.value });
        }
        groupDialog.close();
      } catch (error) {
        groupError.textContent = error.message;
        groupError.hidden = false;
      }
    });
    groupDialog?.addEventListener('close', () => { groupDialogMode = null; });

    const panelsContainer = document.querySelector('.tab-panels');
    panelsContainer.addEventListener('pointerdown', event => {
      const handle = event.target.closest('[data-drag-handle]');
      if (handle) startPointerDrag(event, handle);
    });

    panelsContainer.addEventListener('click', event => {
      if (justDragged) { justDragged = false; return; }
      if (event.target.closest('.component-delete')) return;

      const toggleBtn = event.target.closest('[data-group-toggle]');
      if (toggleBtn) {
        store.dispatch('togglePowerGroup', { id: toggleBtn.dataset.groupToggle });
        return;
      }

      const addInGroup = event.target.closest('[data-group-add-power]');
      if (addInGroup && !readOnly) {
        openEntryModal('powers', null, { groupId: addInGroup.dataset.groupAddPower });
        return;
      }

      const moveGroupBtn = event.target.closest('[data-group-move]');
      if (moveGroupBtn && !readOnly) {
        const id = moveGroupBtn.dataset.groupMove;
        const dir = Number(moveGroupBtn.dataset.dir);
        const groups = character.powerGroups || [];
        const idx = groups.findIndex(g => g.id === id);
        const targetIdx = idx + dir;
        if (idx >= 0 && targetIdx >= 0 && targetIdx < groups.length) {
          const beforeId = dir < 0 ? groups[targetIdx].id : (groups[targetIdx + 1]?.id ?? null);
          store.dispatch('movePowerGroup', { id, beforeId });
        }
        return;
      }

      const renameGroupBtn = event.target.closest('[data-group-rename]');
      if (renameGroupBtn && !readOnly) {
        const group = (character.powerGroups || []).find(g => g.id === renameGroupBtn.dataset.groupRename);
        if (group) openGroupDialog('rename', group);
        return;
      }

      const deleteGroupBtn = event.target.closest('[data-group-delete]');
      if (deleteGroupBtn && !readOnly) {
        const group = (character.powerGroups || []).find(g => g.id === deleteGroupBtn.dataset.groupDelete);
        if (!group) return;
        const count = character.powers.filter(p => p.groupId === group.id).length;
        const msg = count > 0
          ? `Excluir o grupo "${group.title}"? Os ${count} poderes dele serão mantidos em "Sem grupo".`
          : `Excluir o grupo "${group.title}"?`;
        if (confirm(msg)) store.dispatch('deletePowerGroup', { id: group.id });
        return;
      }

      const menuBtn = event.target.closest('[data-entry-menu]');
      if (menuBtn) {
        event.stopPropagation();
        openEntryActionMenu(menuBtn);
        return;
      }

      if (event.target.closest('[data-drag-handle]')) return;

      const card = event.target.closest('.entry-card[data-entry-id]');
      if (card) openEntryModal(card.dataset.list, card.dataset.entryId);
    });

    panelsContainer.addEventListener('keydown', event => {
      const openTarget = event.target.closest('[data-entry-open]');
      if (openTarget && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        const card = openTarget.closest('.entry-card[data-entry-id]');
        if (card) openEntryModal(card.dataset.list, card.dataset.entryId);
      }
    });

    document.addEventListener('pointerdown', event => {
      if (!openMenuState) return;
      if (openMenuState.menu.contains(event.target) || openMenuState.trigger.contains(event.target)) return;
      closeActionMenu();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && openMenuState) closeActionMenu({ restoreFocus: true });
    });
    window.addEventListener('resize', () => closeActionMenu());
    window.addEventListener('hashchange', () => renderPageHeading(activeRecordTab()));
    window.addEventListener('sheet:page-change', () => renderPageHeading(activeRecordTab()));

    const activeName = activeRecordTab();
    renderViewControls(activeName);
    renderToolbar(activeName);
  }

  function render(nextCharacter, { readOnly: nextReadOnly = false } = {}) {
    character = nextCharacter;
    readOnly = Boolean(nextReadOnly);
    activeDrag?.cleanup();
    const activeName = activeRecordTab();
    RECORD_TABS.forEach(renderEntryList);
    renderToolbar(activeName);
    renderSearchStatus(activeName);
    renderPageHeading(activeName);
  }

  return {
    init: bindEvents,
    render,
    setReadOnly(value) { readOnly = Boolean(value); },
    renderHeading: () => renderPageHeading(activeRecordTab()),
    activeTab: activeRecordTab
  };
}

function normalizeSearch(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR');
}

function spellSummary(result, id, character, appearance) {
  const trigger = `<span data-component-label="spell:${escapeHTML(id)}">DT</span>`;
  if (result.error) return `<p class="spell-dt rule-errors" role="alert">${trigger}: ${escapeHTML(result.error)}</p>`;
  if (result.value == null) return `<p class="spell-dt">Sem ${trigger}</p>`;
  const resistance = result.resistance ? displayName(character, appearance, `save:${result.resistance}`) : 'Sem resistência definida';
  return `<p class="spell-dt" title="${escapeHTML(Object.entries(result.variables || {}).map(([k, v]) => `${k} = ${v}`).join(' · '))}">${trigger} ${result.value} · ${escapeHTML(resistance)}${result.bonus ? ` · bônus específico ${result.bonus}` : ''}</p>`;
}
