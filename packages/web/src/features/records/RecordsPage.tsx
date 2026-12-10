import React, { useEffect, useRef, useState } from 'react';
import {
  ABILITIES,
  displayName,
  type PowerGroup,
  type RecordEntry,
  type RecordListName,
  type RecordViewName
} from '@cheets/core';
import { useApp, type EntryModalField } from '../../context/AppContext.js';
import { CalculableLabel, ComponentRemoveButton } from '../../components/common/CalculableLabel.js';
import { ThemeSectionIcon } from '../../components/common/ThemeSectionIcon.js';

const RECORD_TABS: readonly RecordViewName[] = ['powers', 'spells', 'journal'];

const TAB_DESCRIPTIONS: Record<RecordViewName, (name: string) => string> = {
  powers: name => `Habilidades registradas para ${name}`,
  spells: name => `Magias e grimório de ${name}`,
  journal: name => `Anotações da jornada de ${name}`
};

interface EntryTabConfig {
  eyebrow: string;
  addLabel: string;
  searchPlaceholder: string;
  listLabel: string;
  fields: EntryModalField[];
  subtitle: (entry: RecordEntry) => string;
}

const ENTRY_CONFIG: Record<RecordViewName, EntryTabConfig> = {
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

function normalizeSearch(value: string): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

interface ActionMenuState {
  listName: RecordListName;
  entryId: string;
  left: number;
  top: number;
}

export const RecordsPage: React.FC = () => {
  const {
    activePage,
    readOnly,
    removingComponents,
    document: doc,
    calculated,
    store,
    recordViews,
    recordViewStatus,
    activeRecordTab,
    setActiveRecordTab,
    setRecordView,
    setPageHeadingOverride,
    openEntryModal,
    openSpellDialog
  } = useApp();

  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const isHidden = (id: string) => Boolean(appearance.components[id]?.hidden);
  const label = (id: string, fallback: string) => displayName(c, appearance, id, fallback);

  const [search, setSearch] = useState('');
  const [actionMenu, setActionMenu] = useState<ActionMenuState | null>(null);
  const [groupDialog, setGroupDialog] = useState<{ mode: 'create' | 'rename'; groupId: string | null; title: string } | null>(null);
  const [groupError, setGroupError] = useState('');
  const groupDialogRef = useRef<HTMLDialogElement | null>(null);
  const groupInputRef = useRef<HTMLInputElement | null>(null);
  const justDraggedRef = useRef(false);

  // Auto-switch away from hidden tab
  const availableTabs = RECORD_TABS.filter(name => !isHidden(`tab:${name}`));
  const effectiveTab: RecordViewName = availableTabs.includes(activeRecordTab)
    ? activeRecordTab
    : availableTabs[0] || 'powers';

  useEffect(() => {
    if (activePage === 'records') {
      const tabLabel = displayName(c, appearance, `tab:${effectiveTab}`, ENTRY_CONFIG[effectiveTab].listLabel);
      const charName = c.info.name?.trim() || 'Caçador';
      setPageHeadingOverride(tabLabel, TAB_DESCRIPTIONS[effectiveTab](charName));
    }
  }, [activePage, effectiveTab, c, appearance, setPageHeadingOverride]);

  useEffect(() => {
    const dialog = groupDialogRef.current;
    if (!dialog) return;
    if (groupDialog && !dialog.open) {
      setGroupError('');
      dialog.showModal();
      requestAnimationFrame(() => {
        groupInputRef.current?.focus();
        groupInputRef.current?.select();
      });
    } else if (!groupDialog && dialog.open) {
      dialog.close();
    }
  }, [groupDialog]);

  useEffect(() => {
    if (!actionMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.entry-action-menu') && !target?.closest('[data-entry-menu]')) {
        setActionMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActionMenu(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [actionMenu]);

  const matchesSearch = (entry: RecordEntry, config: EntryTabConfig): boolean => {
    const q = normalizeSearch(search);
    if (!q) return true;
    const groupTitle = entry.groupId
      ? (c.powerGroups || []).find(g => g.id === entry.groupId)?.title || ''
      : '';
    const content = [entry.title, groupTitle, ...config.fields.map(f => String(entry[f.key] ?? ''))]
      .filter(Boolean)
      .join(' ');
    return normalizeSearch(content).includes(q);
  };

  const buildPowerFields = (): EntryModalField[] => {
    const groups = c.powerGroups || [];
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
  };

  const openEntry = (listName: RecordListName, entryId: string | null, defaults?: Record<string, unknown>) => {
    setActionMenu(null);
    const config = ENTRY_CONFIG[listName];
    const entry = entryId ? c[listName].find(e => e.id === entryId) || null : null;
    if (listName === 'spells') {
      openSpellDialog(entry);
      return;
    }
    openEntryModal({
      eyebrow: label(`tab:${listName}`, config.eyebrow),
      entry: entry as Record<string, unknown> | null,
      defaults,
      fields: listName === 'powers' ? buildPowerFields() : config.fields,
      onSave: data => store.dispatch('saveEntry', { list: listName, id: entry?.id, data }),
      onDelete: entry ? () => store.dispatch('deleteEntry', { list: listName, id: entry.id }) : null
    });
  };

  const stepEntry = (listName: RecordListName, entryId: string, direction: -1 | 1) => {
    const entry = c[listName].find(e => e.id === entryId);
    if (!entry) return;
    const peers =
      listName === 'powers'
        ? c.powers.filter(p => (p.groupId || null) === (entry.groupId || null))
        : c[listName];
    const idx = peers.findIndex(e => e.id === entryId);
    const targetIdx = idx + direction;
    if (idx === -1 || targetIdx < 0 || targetIdx >= peers.length) return;
    const beforeId = direction < 0 ? peers[targetIdx]!.id : (peers[targetIdx + 1]?.id ?? null);
    store.dispatch('moveEntry', {
      list: listName,
      id: entryId,
      groupId: listName === 'powers' ? (entry.groupId || null) : undefined,
      beforeId
    });
  };

  const startPointerDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || readOnly || search.trim() || removingComponents) return;
    const handle = event.currentTarget;
    const card = handle.closest<HTMLElement>('.entry-card[data-entry-id]');
    const panel = handle.closest<HTMLElement>('.tab-panel');
    if (!card || !panel) return;

    setActionMenu(null);
    event.preventDefault();

    const startX = event.clientX;
    const startY = event.clientY;
    const rect = card.getBoundingClientRect();
    const originalGroup = card.closest<HTMLElement>('.record-group-items[data-group-drop]');
    const originalGroupId = originalGroup?.dataset.groupDrop || null;

    const nextVisibleEntryId = (node: Element | null): string | null => {
      let cursor = node;
      while (cursor) {
        if (
          cursor !== card &&
          cursor instanceof HTMLElement &&
          cursor.matches('.entry-card[data-entry-id]') &&
          !cursor.hasAttribute('data-component-hidden')
        ) {
          return cursor.dataset.entryId || null;
        }
        cursor = cursor.nextElementSibling;
      }
      return null;
    };

    const originalBeforeId = nextVisibleEntryId(card.nextElementSibling);
    let started = false;
    let ghost: HTMLElement | null = null;
    let placeholder: HTMLDivElement | null = null;

    const findDropPosition = (clientX: number, clientY: number) => {
      const isList = panel.dataset.viewMode === 'list';
      const target = document.elementFromPoint(clientX, clientY);
      if (!target || !panel.contains(target)) return null;

      let dropList = target.closest<HTMLElement>('.record-group-items[data-group-drop]');
      if (!dropList) {
        const groupSection = target.closest<HTMLElement>('.record-group[data-group-id]');
        if (groupSection) dropList = groupSection.querySelector<HTMLElement>('.record-group-items[data-group-drop]');
      }
      if (!dropList) return null;

      const cards = Array.from(dropList.querySelectorAll<HTMLElement>(':scope > .entry-card[data-entry-id]')).filter(
        el => el !== card && !el.hasAttribute('data-component-hidden')
      );
      if (cards.length === 0) return { dropList, beforeNode: null as Element | null };

      const hoveredCard = target.closest<HTMLElement>('.entry-card[data-entry-id]');
      if (hoveredCard && hoveredCard.parentElement === dropList && hoveredCard !== card) {
        const r = hoveredCard.getBoundingClientRect();
        const before = isList
          ? clientY < r.top + r.height / 2
          : clientY < r.top || (clientY <= r.bottom && clientX < r.left + r.width / 2);
        return { dropList, beforeNode: before ? hoveredCard : hoveredCard.nextElementSibling };
      }

      for (const item of cards) {
        const r = item.getBoundingClientRect();
        if (isList) {
          if (clientY < r.top + r.height / 2) return { dropList, beforeNode: item };
        } else {
          if (clientY < r.top) return { dropList, beforeNode: item };
          if (clientY <= r.bottom && clientX < r.left + r.width / 2) return { dropList, beforeNode: item };
        }
      }
      return { dropList, beforeNode: null as Element | null };
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', cleanup);
      window.removeEventListener('keydown', onKeyDown);
      document.body.classList.remove('is-dragging-record');
      panel.classList.remove('is-reordering');
      ghost?.remove();
      placeholder?.remove();
      card.classList.remove('entry-card--drag-source');
    };

    const onMove = (moveEvent: PointerEvent) => {
      if (!started) {
        if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 5) return;
        started = true;
        document.body.classList.add('is-dragging-record');
        panel.classList.add('is-reordering');

        placeholder = document.createElement('div');
        placeholder.className = 'entry-card entry-card--placeholder';
        placeholder.style.height = `${rect.height}px`;
        placeholder.setAttribute('aria-hidden', 'true');

        ghost = card.cloneNode(true) as HTMLElement;
        ghost.classList.add('entry-card--drag-ghost');
        ghost.style.width = `${rect.width}px`;
        ghost.style.height = `${rect.height}px`;
        ghost.style.left = `${rect.left}px`;
        ghost.style.top = `${rect.top}px`;

        card.parentElement?.insertBefore(placeholder, card);
        card.classList.add('entry-card--drag-source');
        document.body.append(ghost);
      }

      if (ghost) {
        ghost.style.left = `${rect.left + (moveEvent.clientX - startX)}px`;
        ghost.style.top = `${rect.top + (moveEvent.clientY - startY)}px`;
      }
      if (moveEvent.clientY < 60) window.scrollBy(0, -10);
      else if (moveEvent.clientY > window.innerHeight - 60) window.scrollBy(0, 10);

      const pos = findDropPosition(moveEvent.clientX, moveEvent.clientY);
      if (!pos || !placeholder) return;
      const { dropList, beforeNode } = pos;
      if (beforeNode === placeholder) return;
      if (beforeNode && beforeNode.previousElementSibling === placeholder) return;
      if (!beforeNode && dropList.lastElementChild === placeholder) return;
      dropList.insertBefore(placeholder, beforeNode);
    };

    const onUp = () => {
      if (!started || !placeholder) {
        cleanup();
        return;
      }
      justDraggedRef.current = true;
      setTimeout(() => {
        justDraggedRef.current = false;
      }, 0);
      const targetGroup = placeholder.closest<HTMLElement>('.record-group-items[data-group-drop]');
      const targetGroupId = targetGroup?.dataset.groupDrop || null;
      const targetBeforeId = nextVisibleEntryId(placeholder.nextElementSibling);
      const listName = card.dataset.list as RecordListName;
      const entryId = card.dataset.entryId || '';
      cleanup();

      if (targetGroup && (targetGroupId !== originalGroupId || targetBeforeId !== originalBeforeId)) {
        store.dispatch('moveEntry', {
          list: listName,
          id: entryId,
          groupId: listName === 'powers' ? targetGroupId : undefined,
          beforeId: targetBeforeId
        });
      }
    };

    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') cleanup();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', cleanup);
    window.addEventListener('keydown', onKeyDown);
  };

  const renderCard = (listName: RecordListName, entry: RecordEntry, index: number) => {
    const config = ENTRY_CONFIG[listName];
    const subtitle = config.subtitle(entry);
    const dragDisabled = readOnly || Boolean(search.trim());
    const indexLabel = String(index + 1).padStart(2, '0');
    const compId = `record:${listName}:${entry.id}`;
    const spellRes = listName === 'spells' ? calculated.spells[entry.id] : undefined;

    return (
      <article
        key={entry.id}
        className="entry-card removable-component component-removal-leaf"
        data-entry-id={entry.id}
        data-list={listName}
        data-group-id={listName === 'powers' && entry.groupId ? entry.groupId : undefined}
        data-component-hidden={isHidden(compId) ? '' : undefined}
      >
        <div className="entry-card__gutter">
          <button
            type="button"
            className="entry-card__handle"
            data-drag-handle=""
            aria-label={`Arrastar ${entry.title} para reordenar`}
            title={dragDisabled ? 'Limpe a busca para reordenar' : 'Arrastar para reordenar'}
            disabled={dragDisabled}
            onPointerDown={startPointerDrag}
          >
            <span className="entry-card__index mono">{indexLabel}</span>
            <svg className="entry-card__grip" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="5" cy="4" r="1.2" />
              <circle cx="11" cy="4" r="1.2" />
              <circle cx="5" cy="8" r="1.2" />
              <circle cx="11" cy="8" r="1.2" />
              <circle cx="5" cy="12" r="1.2" />
              <circle cx="11" cy="12" r="1.2" />
            </svg>
          </button>
        </div>

        <div
          className="entry-card__main"
          data-entry-open=""
          tabIndex={0}
          role="button"
          onClick={() => {
            if (justDraggedRef.current || removingComponents) return;
            openEntry(listName, entry.id);
          }}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openEntry(listName, entry.id);
            }
          }}
        >
          <div className="entry-card__kicker entry-card__subtitle">{subtitle}</div>
          <div className="entry-card__title" data-component-label={compId}>
            {entry.title}
          </div>
          {listName === 'spells' && spellRes && (
            <div
              className="spell-dt removable-component component-removal-leaf"
              data-component-hidden={isHidden(`spell:${entry.id}`) ? '' : undefined}
              onClick={e => e.stopPropagation()}
              onKeyDown={e => e.stopPropagation()}
            >
              {spellRes.error ? (
                <>
                  <CalculableLabel componentId={`spell:${entry.id}`} fallback="DT" as="span" />{' '}
                  <strong>Erro</strong>
                </>
              ) : spellRes.value == null ? (
                <CalculableLabel componentId={`spell:${entry.id}`} fallback="Sem DT" as="span" />
              ) : (
                <>
                  <CalculableLabel componentId={`spell:${entry.id}`} fallback="DT" as="span" />{' '}
                  <strong>
                    {spellRes.resistance
                      ? `${spellRes.value} · ${label(
                          `save:${spellRes.resistance}`,
                          ABILITIES.find(a => a.key === spellRes.resistance)?.label ||
                            spellRes.resistance.toUpperCase()
                        )}`
                      : spellRes.value}
                  </strong>
                </>
              )}
              {spellRes.error && <small className="rule-errors">{spellRes.error}</small>}
              <ComponentRemoveButton componentId={`spell:${entry.id}`} fallback="DT" />
            </div>
          )}
          <div className="entry-card__excerpt">{entry.description || ''}</div>
        </div>

        <div className="entry-card__actions">
          <button
            type="button"
            className="entry-card__menu-btn"
            data-entry-menu=""
            aria-haspopup="menu"
            aria-expanded={actionMenu?.entryId === entry.id && actionMenu.listName === listName}
            aria-label={`Ações de ${entry.title}`}
            title="Mais opções"
            disabled={readOnly}
            onClick={e => {
              e.stopPropagation();
              if (actionMenu?.entryId === entry.id && actionMenu.listName === listName) {
                setActionMenu(null);
                return;
              }
              const r = e.currentTarget.getBoundingClientRect();
              const menuW = 200;
              const menuH = 220;
              const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, r.right - menuW));
              const top =
                r.bottom + 6 + menuH <= window.innerHeight - 8
                  ? r.bottom + 6
                  : Math.max(8, r.top - menuH - 6);
              setActionMenu({ listName, entryId: entry.id, left, top });
            }}
          >
            <span aria-hidden="true">⋯</span>
          </button>
        </div>

        <ComponentRemoveButton componentId={compId} fallback={entry.title} />
      </article>
    );
  };

  const renderPowersPanel = () => {
    const groups = c.powerGroups || [];
    const filtered = c.powers.filter(entry => matchesSearch(entry, ENTRY_CONFIG.powers));
    const hasSearch = Boolean(search.trim());

    if (groups.length === 0) {
      return (
        <div className="record-group record-group--flat">
          <div className="record-group-items card-grid" data-group-drop="">
            {filtered.length === 0 ? (
              <div className="empty-hint">
                {c.powers.length === 0
                  ? 'Nenhum poder registrado ainda. Use "Adicionar poder" para criar o primeiro.'
                  : 'Nenhum poder corresponde à busca.'}
              </div>
            ) : (
              filtered.map((entry, idx) => renderCard('powers', entry, idx))
            )}
          </div>
        </div>
      );
    }

    const byGroup = new Map<string, RecordEntry[]>([
      ['', []],
      ...groups.map((g): [string, RecordEntry[]] => [g.id, []])
    ]);
    for (const entry of filtered) {
      const key = entry.groupId && byGroup.has(entry.groupId) ? entry.groupId : '';
      byGroup.get(key)!.push(entry);
    }
    const ungrouped = byGroup.get('') || [];
    const showUngrouped = ungrouped.length > 0 || !hasSearch;

    const moveGroup = (group: PowerGroup, groupIndex: number, dir: -1 | 1) => {
      const targetIdx = groupIndex + dir;
      if (targetIdx < 0 || targetIdx >= groups.length) return;
      const beforeId = dir < 0 ? groups[targetIdx]!.id : (groups[targetIdx + 1]?.id ?? null);
      store.dispatch('movePowerGroup', { id: group.id, beforeId });
    };

    return (
      <>
        {hasSearch && filtered.length === 0 && (
          <div className="empty-hint">Nenhum poder corresponde à busca.</div>
        )}
        {groups.map((group, groupIndex) => {
          const items = byGroup.get(group.id) || [];
          if (hasSearch && items.length === 0) return null;
          const collapsed = Boolean(group.collapsed) && !hasSearch;
          return (
            <section
              key={group.id}
              className="record-group"
              data-group-id={group.id}
              aria-label={group.title}
            >
              <header className="record-group__header">
                <button
                  type="button"
                  className="record-group__toggle"
                  data-group-toggle={group.id}
                  aria-expanded={!collapsed}
                  onClick={() => store.dispatch('togglePowerGroup', { id: group.id })}
                >
                  <svg className="record-group__chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M5 6l3 4 3-4" />
                  </svg>
                  <h3 className="record-group__title">{group.title}</h3>
                  <span className="record-group__count mono">{items.length}</span>
                </button>
                <div className="record-group__actions">
                  <button
                    type="button"
                    className="btn btn--ghost btn--xs"
                    data-group-add-power={group.id}
                    disabled={readOnly}
                    onClick={() => openEntry('powers', null, { groupId: group.id })}
                  >
                    + Poder
                  </button>
                  {groups.length > 1 && (
                    <>
                      <button
                        type="button"
                        className="btn btn--ghost btn--xs"
                        data-group-move={group.id}
                        data-dir="-1"
                        aria-label={`Mover grupo ${group.title} para cima`}
                        disabled={readOnly || groupIndex === 0}
                        onClick={() => moveGroup(group, groupIndex, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--xs"
                        data-group-move={group.id}
                        data-dir="1"
                        aria-label={`Mover grupo ${group.title} para baixo`}
                        disabled={readOnly || groupIndex === groups.length - 1}
                        onClick={() => moveGroup(group, groupIndex, 1)}
                      >
                        ↓
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn btn--ghost btn--xs"
                    data-group-rename={group.id}
                    disabled={readOnly}
                    onClick={() => setGroupDialog({ mode: 'rename', groupId: group.id, title: group.title })}
                  >
                    Renomear
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--xs"
                    data-group-delete={group.id}
                    disabled={readOnly}
                    onClick={() => {
                      if (window.confirm(`Excluir o grupo “${group.title}”? Os poderes serão mantidos em “Sem grupo”.`)) {
                        store.dispatch('deletePowerGroup', { id: group.id });
                      }
                    }}
                  >
                    Excluir
                  </button>
                </div>
              </header>
              <div className="record-group__body" hidden={collapsed}>
                <div className="record-group-items card-grid" data-group-drop={group.id}>
                  {items.length === 0 ? (
                    <div className="empty-hint empty-hint--group">
                      {hasSearch
                        ? 'Nenhum poder neste grupo.'
                        : 'Arraste poderes para cá ou adicione um novo poder.'}
                    </div>
                  ) : (
                    items.map((entry, idx) => renderCard('powers', entry, idx))
                  )}
                </div>
              </div>
            </section>
          );
        })}

        {showUngrouped && (
          <section
            className={`record-group record-group--ungrouped ${ungrouped.length === 0 ? 'record-group--drop-only' : ''}`}
            data-group-id=""
            aria-label="Sem grupo"
          >
            <header className="record-group__header">
              <div className="record-group__label">
                <h3 className="record-group__title">Sem grupo</h3>
                <span className="record-group__count mono">{ungrouped.length}</span>
              </div>
            </header>
            <div className="record-group__body">
              <div className="record-group-items card-grid" data-group-drop="">
                {ungrouped.length === 0 ? (
                  <div className="empty-hint empty-hint--group">
                    Solte aqui para remover de um grupo.
                  </div>
                ) : (
                  ungrouped.map((entry, idx) => renderCard('powers', entry, idx))
                )}
              </div>
            </div>
          </section>
        )}
      </>
    );
  };

  const renderGenericPanel = (listName: 'spells' | 'journal') => {
    const entries = c[listName].filter(entry => matchesSearch(entry, ENTRY_CONFIG[listName]));
    return (
      <div className="record-group record-group--flat">
        <div className="record-group-items card-grid" data-group-drop="">
          {entries.length === 0 ? (
            <div className="empty-hint">
              {c[listName].length === 0
                ? 'Nenhum registro ainda. Use o botão para criar o primeiro.'
                : 'Nenhum registro corresponde à busca.'}
            </div>
          ) : (
            entries.map((entry, idx) => renderCard(listName, entry, idx))
          )}
        </div>
      </div>
    );
  };

  const activeConfig = ENTRY_CONFIG[effectiveTab];
  const visibleSearchCount = search.trim()
    ? c[effectiveTab].filter(e => matchesSearch(e, activeConfig)).length
    : 0;

  const menuEntry = actionMenu ? c[actionMenu.listName].find(e => e.id === actionMenu.entryId) : null;
  const menuPeers =
    actionMenu && menuEntry
      ? actionMenu.listName === 'powers'
        ? c.powers.filter(p => (p.groupId || null) === (menuEntry.groupId || null))
        : c[actionMenu.listName]
      : [];
  const menuPeerIndex = menuEntry ? menuPeers.findIndex(e => e.id === menuEntry.id) : -1;

  return (
    <>
      <div
        className="sheet-page"
        id="page-records"
        data-sheet-page="records"
        hidden={activePage !== 'records'}
      >
        <section
          id="records"
          className="removable-component"
          aria-label={label('section:records', 'Registros do Caçador')}
          data-component-hidden={isHidden('section:records') ? '' : undefined}
          data-component-empty={availableTabs.length === 0 ? '' : undefined}
        >
          <div className="records-toolbar">
            <div className="tab-strip" role="tablist" aria-label="Tipo de registro">
              {RECORD_TABS.map(tab => {
                const tabHidden = isHidden(`tab:${tab}`);
                return (
                  <span
                    key={tab}
                    className="component-tab removable-component component-removal-leaf"
                    data-component-hidden={tabHidden ? '' : undefined}
                  >
                    <button
                      type="button"
                      className="tab-btn"
                      role="tab"
                      id={`tab-btn-${tab}`}
                      data-component-label={`tab:${tab}`}
                      aria-controls={`tab-${tab}`}
                      aria-selected={effectiveTab === tab}
                      onClick={() => {
                        setActionMenu(null);
                        setActiveRecordTab(tab);
                      }}
                    >
                      <ThemeSectionIcon category={tab} />
                      {label(`tab:${tab}`, ENTRY_CONFIG[tab].listLabel)}
                    </button>
                    <ComponentRemoveButton componentId={`tab:${tab}`} fallback={ENTRY_CONFIG[tab].listLabel} />
                  </span>
                );
              })}
            </div>

            <div className="record-controls">
              <label className="record-search">
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <circle cx="10.8" cy="10.8" r="6.8" />
                  <path d="m16 16 5 5" />
                </svg>
                <input
                  id="record-search"
                  type="search"
                  autoComplete="off"
                  placeholder={activeConfig.searchPlaceholder}
                  aria-label="Buscar em poderes, magias e diário"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
              </label>

              <div className="record-view-toggle" role="group" aria-label="Estilo de visualização dos registros">
                <button
                  type="button"
                  data-record-view="grid"
                  aria-label="Mostrar em grade"
                  aria-pressed={recordViews[effectiveTab] === 'grid'}
                  onClick={() => setRecordView(effectiveTab, 'grid')}
                >
                  Grade
                </button>
                <button
                  type="button"
                  data-record-view="list"
                  aria-label="Mostrar em lista"
                  aria-pressed={recordViews[effectiveTab] === 'list'}
                  onClick={() => setRecordView(effectiveTab, 'list')}
                >
                  Lista
                </button>
              </div>

              <button
                type="button"
                className="btn btn--ghost btn--sm record-add-group"
                id="record-add-group"
                hidden={effectiveTab !== 'powers' || readOnly}
                onClick={() => setGroupDialog({ mode: 'create', groupId: null, title: '' })}
              >
                + Grupo
              </button>

              <button
                type="button"
                className="btn btn--primary btn--sm record-add"
                id="record-add"
                data-add={effectiveTab}
                disabled={readOnly}
                onClick={() => openEntry(effectiveTab, null)}
              >
                {activeConfig.addLabel}
              </button>
            </div>
          </div>

          <p id="record-view-status" role="status" aria-live="polite">
            {recordViewStatus}
          </p>
          <p
            id="record-reorder-status"
            className="record-reorder-status"
            role="status"
            aria-live="polite"
            hidden={!search.trim()}
          >
            {search.trim() ? 'Limpe o filtro para reordenar os registros.' : ''}
          </p>
          <p id="record-search-status" className="visually-hidden" role="status" aria-live="polite">
            {search.trim()
              ? `${visibleSearchCount} ${visibleSearchCount === 1 ? 'resultado' : 'resultados'} em ${activeConfig.listLabel}.`
              : ''}
          </p>

          <div className="tab-panels">
            <div
              className="tab-panel"
              id="tab-powers"
              role="tabpanel"
              aria-labelledby="tab-btn-powers"
              data-view-mode={recordViews.powers}
              hidden={effectiveTab !== 'powers'}
            >
              {renderPowersPanel()}
            </div>
            <div
              className="tab-panel"
              id="tab-spells"
              role="tabpanel"
              aria-labelledby="tab-btn-spells"
              data-view-mode={recordViews.spells}
              hidden={effectiveTab !== 'spells'}
            >
              {renderGenericPanel('spells')}
            </div>
            <div
              className="tab-panel"
              id="tab-journal"
              role="tabpanel"
              aria-labelledby="tab-btn-journal"
              data-view-mode={recordViews.journal}
              hidden={effectiveTab !== 'journal'}
            >
              {renderGenericPanel('journal')}
            </div>
          </div>
          <ComponentRemoveButton componentId="section:records" fallback="Registros" />
        </section>
      </div>

      {actionMenu && menuEntry && (
        <div
          className="entry-action-menu"
          role="menu"
          style={{ left: `${actionMenu.left}px`, top: `${actionMenu.top}px` }}
        >
          <button
            type="button"
            className="entry-action-menu__item"
            role="menuitem"
            data-menu-action="edit"
            onClick={() => openEntry(actionMenu.listName, actionMenu.entryId)}
          >
            Editar
          </button>
          <button
            type="button"
            className="entry-action-menu__item"
            role="menuitem"
            data-menu-action="up"
            disabled={Boolean(search.trim()) || menuPeerIndex <= 0}
            onClick={() => {
              setActionMenu(null);
              stepEntry(actionMenu.listName, actionMenu.entryId, -1);
            }}
          >
            Mover para cima
          </button>
          <button
            type="button"
            className="entry-action-menu__item"
            role="menuitem"
            data-menu-action="down"
            disabled={Boolean(search.trim()) || menuPeerIndex === -1 || menuPeerIndex >= menuPeers.length - 1}
            onClick={() => {
              setActionMenu(null);
              stepEntry(actionMenu.listName, actionMenu.entryId, 1);
            }}
          >
            Mover para baixo
          </button>
          {actionMenu.listName === 'powers' && (c.powerGroups || []).length > 0 && (
            <>
              <div className="entry-action-menu__divider" role="separator" />
              <div className="entry-action-menu__label">Mover para grupo</div>
              <button
                type="button"
                className="entry-action-menu__item"
                role="menuitem"
                data-menu-group=""
                disabled={!menuEntry.groupId}
                aria-current={!menuEntry.groupId ? 'true' : undefined}
                onClick={() => {
                  setActionMenu(null);
                  store.dispatch('moveEntry', {
                    list: 'powers',
                    id: actionMenu.entryId,
                    groupId: null,
                    beforeId: null
                  });
                }}
              >
                Sem grupo
              </button>
              {(c.powerGroups || []).map(g => (
                <button
                  key={g.id}
                  type="button"
                  className="entry-action-menu__item"
                  role="menuitem"
                  data-menu-group={g.id}
                  disabled={menuEntry.groupId === g.id}
                  aria-current={menuEntry.groupId === g.id ? 'true' : undefined}
                  onClick={() => {
                    setActionMenu(null);
                    store.dispatch('moveEntry', {
                      list: 'powers',
                      id: actionMenu.entryId,
                      groupId: g.id,
                      beforeId: null
                    });
                  }}
                >
                  {g.title}
                </button>
              ))}
            </>
          )}
          <div className="entry-action-menu__divider" role="separator" />
          <button
            type="button"
            className="entry-action-menu__item entry-action-menu__item--danger"
            role="menuitem"
            data-menu-action="delete"
            onClick={() => {
              setActionMenu(null);
              store.dispatch('deleteEntry', { list: actionMenu.listName, id: actionMenu.entryId });
            }}
          >
            Excluir
          </button>
        </div>
      )}

      <dialog
        ref={groupDialogRef}
        className="modal power-group-dialog"
        id="power-group-dialog"
        aria-labelledby="power-group-dialog-title"
        onClose={() => setGroupDialog(null)}
      >
        <form
          id="power-group-form"
          noValidate
          onSubmit={event => {
            event.preventDefault();
            if (!groupDialog) return;
            try {
              if (groupDialog.mode === 'rename' && groupDialog.groupId) {
                store.dispatch('renamePowerGroup', { id: groupDialog.groupId, title: groupDialog.title });
              } else {
                store.dispatch('createPowerGroup', { title: groupDialog.title });
              }
              setGroupDialog(null);
            } catch (error) {
              setGroupError(error instanceof Error ? error.message : String(error));
            }
          }}
        >
          <div className="modal__header">
            <div className="modal__eyebrow">Grupo de poderes</div>
            <h2 id="power-group-dialog-title">
              {groupDialog?.mode === 'rename' ? 'Renomear grupo' : 'Novo grupo'}
            </h2>
          </div>
          <div className="modal__field">
            <label htmlFor="power-group-title-input">Nome do grupo</label>
            <input
              ref={groupInputRef}
              id="power-group-title-input"
              name="title"
              type="text"
              maxLength={120}
              required
              placeholder="Ex.: Combate, Passivas, Técnicas de caça"
              value={groupDialog?.title ?? ''}
              onChange={e =>
                setGroupDialog(prev => (prev ? { ...prev, title: e.target.value } : null))
              }
            />
          </div>
          <p className="rule-errors" id="power-group-error" role="alert" hidden={!groupError}>
            {groupError}
          </p>
          <div className="modal__footer">
            <button
              type="button"
              className="btn btn--ghost"
              id="power-group-cancel"
              onClick={() => setGroupDialog(null)}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" id="power-group-save">
              Salvar grupo
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
};
