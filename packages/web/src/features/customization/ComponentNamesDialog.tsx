import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CATEGORIES,
  componentCatalog,
  displayName,
  type ComponentCatalogEntry
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';

interface DraftItem {
  label: string;
  hidden: boolean;
  restored?: boolean;
  labelDirty?: boolean;
  hiddenDirty?: boolean;
  dirty: boolean;
}

export const ComponentNamesDialog: React.FC = () => {
  const { nameEditorOpen, setNameEditorOpen, document: doc, store } = useApp();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [catalog, setCatalog] = useState<ComponentCatalogEntry[]>([]);
  const [draft, setDraft] = useState<Record<string, DraftItem>>({});
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'changed' | 'hidden'>('all');
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (nameEditorOpen && !dialog.open) {
      const list = componentCatalog(doc.character, doc.sheetAppearance);
      const nextDraft: Record<string, DraftItem> = {};
      for (const e of list) {
        nextDraft[e.id] = {
          label: displayName(doc.character, doc.sheetAppearance, e.id, e.original),
          hidden: Boolean(doc.sheetAppearance.components[e.id]?.hidden),
          dirty: false
        };
      }
      setCatalog(list);
      setDraft(nextDraft);
      setCategory('');
      setSearch('');
      setFilter('all');
      setError('');
      dialog.showModal();
      requestAnimationFrame(() => searchRef.current?.focus());
    } else if (!nameEditorOpen && dialog.open) {
      dialog.close();
    }
  }, [nameEditorOpen, doc]);

  const visible = useMemo(() => {
    const query = search.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
    return catalog.filter(entry => {
      const item = draft[entry.id];
      if (!item) return false;
      const text = `${entry.original} ${item.label} ${entry.id}`
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase();
      return (
        (!category || entry.category === category) &&
        text.includes(query) &&
        (filter === 'all' || (filter === 'hidden' ? item.hidden : item.label !== entry.original))
      );
    });
  }, [catalog, draft, category, search, filter]);

  const resetEntry = (entry: ComponentCatalogEntry) => {
    setDraft(prev => ({
      ...prev,
      [entry.id]: {
        label: entry.original,
        hidden: false,
        restored: true,
        labelDirty: true,
        hiddenDirty: true,
        dirty: true
      }
    }));
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const changes = Object.entries(draft)
        .filter(([, item]) => item.dirty)
        .map(([id, item]) => ({
          id,
          ...(item.labelDirty ? { label: item.restored ? null : item.label.trim() } : {}),
          ...(item.hiddenDirty ? { hidden: item.hidden } : {})
        }));
      store.customizeComponents(changes);
      setNameEditorOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="modal name-editor"
      id="name-editor"
      aria-labelledby="name-editor-title"
      aria-describedby="name-editor-description"
      onClose={() => {
        setNameEditorOpen(false);
        document.getElementById('btn-edit-names')?.focus();
      }}
    >
      <form id="name-editor-form" onSubmit={handleSubmit}>
        <div className="modal__header">
          <h2 id="name-editor-title">Editar componentes</h2>
          <p id="name-editor-description">
            Edite vários nomes e componentes ocultos. Rótulos alteram a apresentação; nomes de
            registros alteram o cadastro. Nada é salvo até aplicar as alterações.
          </p>
        </div>

        <nav id="name-categories" className="category-nav" aria-label="Categorias de personalização">
          {([['', 'Todas'], ...CATEGORIES] as ReadonlyArray<readonly [string, string]>).map(
            ([key, lbl]) => (
              <button
                key={key}
                type="button"
                className="btn btn--ghost btn--sm"
                data-name-category={key}
                aria-pressed={key === category}
                onClick={() => setCategory(key)}
              >
                {lbl}
              </button>
            )
          )}
        </nav>

        <div className="customization-filters">
          <label>
            Buscar nome original ou personalizado
            <input
              ref={searchRef}
              id="name-search"
              type="search"
              autoComplete="off"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </label>
          <label>
            Mostrar
            <select
              id="name-filter"
              value={filter}
              onChange={e => setFilter(e.target.value as 'all' | 'changed' | 'hidden')}
            >
              <option value="all">Todos</option>
              <option value="changed">Alterados</option>
              <option value="hidden">Ocultos</option>
            </select>
          </label>
          <button
            className="btn btn--ghost"
            id="name-category-restore"
            type="button"
            onClick={() => {
              catalog.filter(e => !category || e.category === category).forEach(resetEntry);
            }}
          >
            Restaurar categoria
          </button>
        </div>

        <p id="name-editor-count" role="status">
          {visible.length} componentes. Alterações pendentes só serão salvas ao aplicar.
        </p>

        <div id="name-rows">
          {visible.length === 0 ? (
            <p>Nenhum componente neste filtro.</p>
          ) : (
            visible.map((entry, index) => {
              const item = draft[entry.id]!;
              return (
                <div className="name-row" data-name-row={entry.id} key={entry.id}>
                  <div>
                    <strong>{entry.original}</strong>
                    <small>
                      {entry.kind === 'record' ? 'Nome de registro' : 'Rótulo estrutural'}
                      {item.hidden ? ' · Oculto' : ''}
                    </small>
                  </div>
                  <label htmlFor={`rename-${index}`}>
                    Nome personalizado
                    <input
                      id={`rename-${index}`}
                      data-name-input={entry.id}
                      aria-label={`Nome de ${entry.original}`}
                      value={item.label}
                      maxLength={120}
                      required
                      onChange={e => {
                        const val = e.target.value;
                        setDraft(prev => ({
                          ...prev,
                          [entry.id]: {
                            ...prev[entry.id]!,
                            label: val,
                            restored: false,
                            labelDirty: true,
                            dirty: true
                          }
                        }));
                      }}
                    />
                  </label>
                  <label className="visibility-check">
                    <input
                      type="checkbox"
                      data-name-hidden={entry.id}
                      checked={item.hidden}
                      onChange={e => {
                        const checked = e.target.checked;
                        setDraft(prev => ({
                          ...prev,
                          [entry.id]: {
                            ...prev[entry.id]!,
                            hidden: checked,
                            hiddenDirty: true,
                            dirty: true
                          }
                        }));
                      }}
                    />{' '}
                    Oculto
                  </label>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    data-name-restore={entry.id}
                    aria-label={`Restaurar ${entry.original}`}
                    onClick={() => resetEntry(entry)}
                  >
                    Restaurar
                  </button>
                </div>
              );
            })
          )}
        </div>

        <p id="name-editor-error" role="alert" hidden={!error}>
          {error}
        </p>

        <div className="modal__footer">
          <button
            className="btn btn--ghost"
            id="name-cancel"
            type="button"
            onClick={() => setNameEditorOpen(false)}
          >
            Cancelar
          </button>
          <button className="btn btn--primary" type="submit">
            Aplicar alterações
          </button>
        </div>
      </form>
    </dialog>
  );
};
