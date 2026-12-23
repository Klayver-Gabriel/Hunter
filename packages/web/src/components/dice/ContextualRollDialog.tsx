import React, { useEffect, useMemo, useRef, useState } from 'react';
import { resolveTargetRollPlan, signed } from '@cheets/core';
import { useApp } from '../../context/AppContext.js';

export const ContextualRollDialog: React.FC = () => {
  const { pendingContextualRoll, closeContextualRoll, rollTarget, document: doc } = useApp();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (pendingContextualRoll) {
      setSelectedIds([]);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [pendingContextualRoll]);

  const previewPlan = useMemo(() => {
    if (!pendingContextualRoll) return null;
    return resolveTargetRollPlan(
      doc.character,
      pendingContextualRoll.targetId,
      pendingContextualRoll.targetLabel,
      doc.sheetAppearance,
      { selectedModificationIds: selectedIds }
    );
  }, [pendingContextualRoll, doc, selectedIds]);

  const toggle = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  return (
    <dialog
      ref={dialogRef}
      className="modal contextual-roll-dialog"
      id="contextual-roll-dialog"
      aria-labelledby="contextual-roll-title"
      onClose={closeContextualRoll}
      onClick={e => {
        if (e.target === e.currentTarget) closeContextualRoll();
      }}
    >
      {pendingContextualRoll && (
        <form
          className="contextual-roll-dialog__form"
          onSubmit={e => {
            e.preventDefault();
            rollTarget(
              pendingContextualRoll.targetId,
              pendingContextualRoll.targetLabel,
              selectedIds
            );
          }}
        >
          <header className="contextual-roll-dialog__header">
            <div>
              <span className="sheet-eyebrow">Modificações da rolagem</span>
              <h2 id="contextual-roll-title">{pendingContextualRoll.targetLabel}</h2>
            </div>
            <button
              type="button"
              className="equip-dialog-close"
              aria-label="Fechar"
              onClick={closeContextualRoll}
            >
              ×
            </button>
          </header>

          <p className="contextual-roll-dialog__hint">
            Clique para ativar ou desativar efeitos extras nesta rolagem:
          </p>

          <div className="contextual-mod-list" role="group" aria-label="Modificações contextuais">
            {pendingContextualRoll.contextualMods.map(mod => {
              const active = selectedIds.includes(mod.id);
              return (
                <button
                  key={mod.id}
                  type="button"
                  aria-pressed={active}
                  title={mod.description || mod.source}
                  className={`contextual-mod-pill${active ? ' is-active' : ''}`}
                  onClick={() => toggle(mod.id)}
                >
                  <span className="toggle-glow-dot" aria-hidden="true" />
                  <span className="contextual-mod-pill__body">
                    <span className="contextual-mod-pill__head">
                      <strong>{mod.name}</strong>
                      <span className="contextual-mod-pill__stats">
                        {mod.numericBonus !== 0 && <em>{signed(mod.numericBonus)}</em>}
                        {mod.diceExpression && <em>+{mod.diceExpression}</em>}
                      </span>
                    </span>
                    <small>
                      {mod.source}
                      {mod.description ? ` · ${mod.description}` : ''}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>

          {previewPlan && (
            <div className="contextual-roll-dialog__preview" role="status">
              <span>Fórmula</span>
              <code>{previewPlan.formula || '—'}</code>
            </div>
          )}

          <footer className="contextual-roll-dialog__footer">
            <button type="button" className="btn btn--ghost btn--sm" onClick={closeContextualRoll}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary btn--sm">
              🎲 Rolar{selectedIds.length > 0 ? ` (+${selectedIds.length})` : ''}
            </button>
          </footer>
        </form>
      )}
    </dialog>
  );
};
