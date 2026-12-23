import React, { useMemo, useRef, useState } from 'react';
import {
  ABILITIES,
  activeSkills,
  displayName,
  isComponentHidden,
  signed,
  uid,
  validateDiceExpression,
  type ModificationApplyMode,
  type ModificationRollScope,
  type SheetModification
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { ExpandableText } from '../../components/common/ExpandableText.js';

const SCOPE_OPTIONS: ReadonlyArray<{ value: ModificationRollScope; label: string }> = [
  { value: 'all', label: 'Todas as rolagens' },
  { value: 'attack', label: 'Ataque' },
  { value: 'damage', label: 'Dano' },
  { value: 'skill', label: 'Perícias' },
  { value: 'attribute', label: 'Atributos' },
  { value: 'save', label: 'Salvaguardas' }
];

const EMPTY_MOD = (): SheetModification => ({
  id: '',
  name: '',
  source: 'Melhoria',
  description: '',
  active: true,
  applyMode: 'auto',
  numericBonus: 0,
  diceExpression: '',
  rollScopes: ['all'],
  attachedTargets: []
});

export const ModificationsPanel: React.FC = () => {
  const { document: doc, store, readOnly } = useApp();
  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const modifications = useMemo(() => c.modifications || [], [c.modifications]);

  const [filterText, setFilterText] = useState('');
  const [filterState, setFilterState] = useState<'all' | 'active' | 'inactive'>('all');
  const [editingMod, setEditingMod] = useState<SheetModification | null>(null);
  const [formError, setFormError] = useState('');
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const label = (id: string, fallback: string) => displayName(c, appearance, id, fallback);

  const targetGroups = useMemo(() => {
    const weapons = c.library.weapons.map(w => ({
      id: `weapon:${w.id}`,
      label: `${w.name}${c.equipment.weaponId === w.id ? ' (equipada)' : ''}`
    }));
    const armors = c.library.armors.map(a => ({
      id: `armor:${a.id}`,
      label: a.name
    }));
    const general = [
      { id: 'global', label: 'Global (personagem inteiro)' },
      { id: 'metric:armor', label: displayName(c, appearance, 'metric:armor', 'Defesa / CA') },
      { id: 'metric:initiative', label: displayName(c, appearance, 'metric:initiative', 'Iniciativa') }
    ];
    const attrs = ABILITIES.filter(a => !isComponentHidden(c, appearance, `attribute:${a.key}`)).map(a => ({
      id: `attribute:${a.key}`,
      label: displayName(c, appearance, `attribute:${a.key}`, a.label)
    }));
    const saves = ABILITIES.filter(a => !isComponentHidden(c, appearance, `save:${a.key}`)).map(a => ({
      id: `save:${a.key}`,
      label: `Salvaguarda · ${displayName(c, appearance, `save:${a.key}`, a.label)}`
    }));
    const skills = activeSkills(c)
      .filter(s => !isComponentHidden(c, appearance, `skill:${s.key}`))
      .map(s => ({
        id: `skill:${s.key}`,
        label: displayName(c, appearance, `skill:${s.key}`, s.name)
      }));

    return [
      { title: 'Armas', items: weapons },
      { title: 'Armaduras', items: armors },
      { title: 'Geral & Defesas', items: general },
      { title: 'Perícias', items: skills },
      { title: 'Atributos', items: attrs },
      { title: 'Salvaguardas', items: saves }
    ].filter(g => g.items.length > 0);
  }, [c, appearance]);

  const targetNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const group of targetGroups) {
      for (const item of group.items) {
        map.set(item.id, item.label);
      }
    }
    return map;
  }, [targetGroups]);

  const filteredMods = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return modifications.filter(mod => {
      if (filterState === 'active' && !mod.active) return false;
      if (filterState === 'inactive' && mod.active) return false;
      if (!q) return true;
      return (
        mod.name.toLowerCase().includes(q) ||
        mod.source.toLowerCase().includes(q) ||
        mod.description.toLowerCase().includes(q)
      );
    });
  }, [modifications, filterText, filterState]);

  const openEditor = (mod: SheetModification | null) => {
    setFormError('');
    setEditingMod(mod ? structuredClone(mod) : EMPTY_MOD());
    requestAnimationFrame(() => {
      if (dialogRef.current && !dialogRef.current.open) {
        dialogRef.current.showModal();
      }
    });
  };

  const closeEditor = () => {
    if (dialogRef.current?.open) dialogRef.current.close();
    setEditingMod(null);
    setFormError('');
  };

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingMod) return;
    setFormError('');
    try {
      if (editingMod.diceExpression.trim()) {
        validateDiceExpression(editingMod.diceExpression, { allowEmpty: true });
      }
      store.dispatch('saveModification', {
        modification: {
          ...editingMod,
          id: editingMod.id || uid('mod')
        }
      });
      closeEditor();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Modificação inválida.');
    }
  };

  const toggleScope = (scope: ModificationRollScope) => {
    if (!editingMod) return;
    if (scope === 'all') {
      setEditingMod({ ...editingMod, rollScopes: ['all'] });
      return;
    }
    const withoutAll = editingMod.rollScopes.filter(s => s !== 'all');
    const exists = withoutAll.includes(scope);
    const next = exists ? withoutAll.filter(s => s !== scope) : [...withoutAll, scope];
    setEditingMod({
      ...editingMod,
      rollScopes: next.length > 0 ? next : ['all']
    });
  };

  const toggleTarget = (targetId: string) => {
    if (!editingMod) return;
    const exists = editingMod.attachedTargets.includes(targetId);
    setEditingMod({
      ...editingMod,
      attachedTargets: exists
        ? editingMod.attachedTargets.filter(t => t !== targetId)
        : [...editingMod.attachedTargets, targetId]
    });
  };

  let diceValidationErr = '';
  if (editingMod?.diceExpression.trim()) {
    try {
      validateDiceExpression(editingMod.diceExpression, { allowEmpty: true });
    } catch (err) {
      diceValidationErr = err instanceof Error ? err.message : 'Expressão de dados inválida.';
    }
  }

  return (
    <section
      className="panel codex-section modifications-panel"
      id="modifications"
      aria-label={label('section:modifications', 'Modificações anexáveis')}
    >
      <div className="panel__header">
        <div>
          <h2 className="panel__title">Modificações anexáveis</h2>
          <small className="roll-config-editor__hint">
            Encantamentos, melhorias, talentos, rituais ou efeitos anexados a armas, armaduras,
            perícias e rolagens.
          </small>
        </div>
        <button
          type="button"
          className="btn btn--primary btn--sm"
          id="btn-add-modification"
          disabled={readOnly}
          onClick={() => openEditor(null)}
        >
          + Nova modificação
        </button>
      </div>

      <div className="mod-toolbar">
        <input
          type="search"
          aria-label="Filtrar modificações"
          placeholder="Buscar por nome, origem ou descrição…"
          value={filterText}
          onChange={e => setFilterText(e.target.value)}
        />
        <select
          aria-label="Filtrar por estado"
          value={filterState}
          onChange={e => setFilterState(e.target.value as 'all' | 'active' | 'inactive')}
        >
          <option value="all">Todas ({modifications.length})</option>
          <option value="active">Ativas ({modifications.filter(m => m.active).length})</option>
          <option value="inactive">Inativas ({modifications.filter(m => !m.active).length})</option>
        </select>
      </div>

      {filteredMods.length === 0 ? (
        <div className="empty-hint">
          {modifications.length === 0
            ? 'Nenhuma modificação cadastrada ainda. Crie melhorias, encantamentos ou efeitos e anexe a armas, armaduras ou perícias.'
            : 'Nenhuma modificação corresponde ao filtro.'}
        </div>
      ) : (
        <div className="mod-grid" id="modifications-list">
          {filteredMods.map(mod => (
            <article
              key={mod.id}
              className={`mod-card${mod.active ? '' : ' is-inactive'}`}
              data-modification-id={mod.id}
            >
              <div className="mod-card__head">
                <div>
                  <span className="mod-card__source">{mod.source}</span>
                  <strong>{mod.name}</strong>
                </div>
                <div className="mod-card__controls">
                  <span className={`mod-badge mod-badge--${mod.applyMode}`}>
                    {mod.applyMode === 'auto' ? 'Automática' : 'Contextual'}
                  </span>
                  <button
                    type="button"
                    className={`btn btn--xs ${mod.active ? 'btn--ghost' : 'btn--primary'}`}
                    disabled={readOnly}
                    aria-pressed={mod.active}
                    onClick={() => store.dispatch('toggleModification', { id: mod.id })}
                  >
                    {mod.active ? 'Ativa' : 'Inativa'}
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--xs"
                    disabled={readOnly}
                    onClick={() => openEditor(mod)}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--xs"
                    disabled={readOnly}
                    onClick={() => store.dispatch('deleteModification', { id: mod.id })}
                  >
                    Excluir
                  </button>
                </div>
              </div>

              {mod.description && (
                <ExpandableText
                  text={mod.description}
                  maxLines={3}
                  className="mod-card__desc"
                />
              )}

              <div className="effect-tags">
                {mod.numericBonus !== 0 && <span>Bônus {signed(mod.numericBonus)}</span>}
                {mod.diceExpression && <span>Dados +{mod.diceExpression}</span>}
                {mod.armorClassBonus ? <span>CA {signed(mod.armorClassBonus)}</span> : null}
                <span>
                  Escopo:{' '}
                  {mod.rollScopes
                    .map(s => SCOPE_OPTIONS.find(o => o.value === s)?.label || s)
                    .join(', ')}
                </span>
              </div>

              <div className="mod-card__targets">
                <small>Anexada em:</small>
                {mod.attachedTargets.length === 0 ? (
                  <span className="mod-target-chip is-empty">Nenhum alvo anexado</span>
                ) : (
                  mod.attachedTargets.map(t => (
                    <span key={t} className="mod-target-chip">
                      {targetNameMap.get(t) || t}
                    </span>
                  ))
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <dialog
        ref={dialogRef}
        className="modal rules-dialog mod-dialog"
        id="modification-editor-dialog"
        aria-labelledby="mod-dialog-title"
        onClose={() => {
          setEditingMod(null);
          setFormError('');
        }}
        onClick={e => {
          if (e.target === e.currentTarget) closeEditor();
        }}
      >
        {editingMod && (
          <form className="equip-dialog-form" onSubmit={handleSave}>
            <header className="equip-dialog-header">
              <div className="equip-dialog-header__title">
                <span className="sheet-eyebrow">Equipamento · Modificação</span>
                <h2 id="mod-dialog-title">
                  {editingMod.id ? editingMod.name || 'Editar modificação' : 'Nova modificação'}
                </h2>
              </div>
              <button
                type="button"
                className="equip-dialog-close"
                aria-label="Fechar"
                onClick={closeEditor}
              >
                ×
              </button>
            </header>

            <div className="roll-auto-rule__row">
              <label>
                Nome
                <input
                  type="text"
                  required
                  maxLength={120}
                  placeholder="Ex.: Certeira, Lâmina Flamejante, Benção"
                  value={editingMod.name}
                  onChange={e => setEditingMod({ ...editingMod, name: e.target.value })}
                />
              </label>
              <label>
                Origem
                <input
                  type="text"
                  maxLength={80}
                  placeholder="Ex.: Encantamento, Melhoria, Talento, Ritual"
                  value={editingMod.source}
                  onChange={e => setEditingMod({ ...editingMod, source: e.target.value })}
                />
              </label>
            </div>

            <label>
              Descrição / efeito descritivo
              <textarea
                rows={3}
                maxLength={1000}
                placeholder="Descreva o efeito narrativo ou mecânico desta modificação..."
                value={editingMod.description}
                onChange={e => setEditingMod({ ...editingMod, description: e.target.value })}
              />
            </label>

            <div className="roll-auto-rule__row">
              <label>
                Bônus numérico
                <input
                  type="number"
                  step="any"
                  value={editingMod.numericBonus}
                  onChange={e =>
                    setEditingMod({ ...editingMod, numericBonus: Number(e.target.value) || 0 })
                  }
                />
              </label>
              <label>
                Dados adicionais (ex.: 1d6, 1d4 + 1)
                <input
                  type="text"
                  maxLength={120}
                  placeholder="Opcional — ex.: 1d6"
                  value={editingMod.diceExpression}
                  onChange={e => setEditingMod({ ...editingMod, diceExpression: e.target.value })}
                />
              </label>
              <label>
                Bônus de CA (opcional)
                <input
                  type="number"
                  step="any"
                  value={editingMod.armorClassBonus ?? 0}
                  onChange={e => {
                    const val = Number(e.target.value) || 0;
                    setEditingMod({
                      ...editingMod,
                      armorClassBonus: val !== 0 ? val : undefined
                    });
                  }}
                />
              </label>
            </div>

            {diceValidationErr && (
              <p className="rule-errors" role="alert">
                {diceValidationErr}
              </p>
            )}

            <div className="roll-auto-rule__row">
              <label>
                Modo de aplicação nas rolagens
                <select
                  value={editingMod.applyMode}
                  onChange={e =>
                    setEditingMod({
                      ...editingMod,
                      applyMode: e.target.value as ModificationApplyMode
                    })
                  }
                >
                  <option value="auto">Automática (aplica sempre nos alvos anexados)</option>
                  <option value="contextual">Contextual (escolher ao rolar)</option>
                </select>
              </label>
              <label className="component-checkbox mod-dialog__active-check">
                <input
                  type="checkbox"
                  checked={editingMod.active}
                  onChange={e => setEditingMod({ ...editingMod, active: e.target.checked })}
                />
                Modificação ativa
              </label>
            </div>

            <fieldset className="mod-fieldset">
              <legend>Tipos de rolagem afetados</legend>
              <div className="mod-checkbox-grid">
                {SCOPE_OPTIONS.map(opt => (
                  <label key={opt.value} className="component-checkbox">
                    <input
                      type="checkbox"
                      checked={editingMod.rollScopes.includes(opt.value)}
                      onChange={() => toggleScope(opt.value)}
                    />
                    {opt.label}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="mod-fieldset">
              <legend>Anexar a armas, armaduras, perícias e outros alvos</legend>
              <div className="mod-target-groups">
                {targetGroups.map(group => (
                  <div key={group.title} className="mod-target-group">
                    <strong>{group.title}</strong>
                    <div className="mod-checkbox-grid">
                      {group.items.map(item => (
                        <label key={item.id} className="component-checkbox">
                          <input
                            type="checkbox"
                            checked={editingMod.attachedTargets.includes(item.id)}
                            onChange={() => toggleTarget(item.id)}
                          />
                          {item.label}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </fieldset>

            {formError && (
              <p className="rule-errors" role="alert">
                {formError}
              </p>
            )}

            <footer className="equip-dialog-footer">
              <div className="equip-dialog-footer__left" />
              <div className="equip-dialog-footer__right">
                <button type="button" className="btn btn--ghost" onClick={closeEditor}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn--primary" disabled={Boolean(diceValidationErr)}>
                  Salvar modificação
                </button>
              </div>
            </footer>
          </form>
        )}
      </dialog>
    </section>
  );
};
