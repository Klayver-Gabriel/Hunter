import React, { useState } from 'react';
import { displayName, type TemporalEventKind } from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { ComponentRemoveButton } from '../../components/common/CalculableLabel.js';

export const TemporalEffectsPage: React.FC = () => {
  const { activePage, readOnly, document: doc, store, openEffectDialog } = useApp();
  const [error, setError] = useState('');
  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const isHidden = (id: string) => Boolean(appearance.components[id]?.hidden);
  const label = (id: string, fallback: string) => displayName(c, appearance, id, fallback);

  const targetName = (id: string): string => {
    if (id === 'spellcasting') return label('metric:dt', 'DT de magias');
    if (id.startsWith('characteristic:')) return label(`record:characteristics:${id.slice(15)}`, id.slice(15));
    return label(id, id);
  };

  const handleAdvance = (event: TemporalEventKind) => {
    try {
      store.dispatch('advanceEvent', { event });
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const eventLabels: Record<string, string> = {
    turn: 'por turno',
    round: 'por rodada',
    rest: 'por descanso'
  };

  return (
    <div
      className="sheet-page"
      id="page-temporal"
      data-sheet-page="temporal"
      hidden={activePage !== 'temporal'}
    >
      <section
        className="panel codex-section removable-component"
        id="temporal"
        aria-label={label('section:temporal', 'Efeitos temporais')}
        data-component-hidden={isHidden('section:temporal') ? '' : undefined}
      >
        <div className="panel__header">
          <h2 className="panel__title" data-component-label="section:temporal">
            {label('section:temporal', 'Efeitos temporais')}
          </h2>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            id="btn-effect-add"
            disabled={readOnly}
            onClick={() => openEffectDialog(null)}
          >
            + Efeito temporal
          </button>
        </div>

        <p>
          Cada ação aplica a recuperação ou o consumo e depois reduz a duração nessa unidade. Turnos
          e rodadas são independentes. Descanso dispara recursos, sem avançar turnos ou rodadas.
          Reabrir a ficha não dispara eventos.
        </p>

        <p id="event-counts" role="status">
          Turnos: {c.temporal.turn} · Rodadas: {c.temporal.round} · Descansos: {c.temporal.rest}
        </p>
        <p id="temporal-error" className="rule-errors" role="alert">
          {error}
        </p>

        <div className="event-actions">
          <button
            type="button"
            className="btn btn--ghost"
            data-event="turn"
            disabled={readOnly}
            onClick={() => handleAdvance('turn')}
          >
            Avançar turno
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            data-event="round"
            disabled={readOnly}
            onClick={() => handleAdvance('round')}
          >
            Avançar rodada
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            data-event="rest"
            disabled={readOnly}
            onClick={() => handleAdvance('rest')}
          >
            Aplicar descanso
          </button>
        </div>

        <div className="temporal-list" id="temporal-list">
          {c.temporal.effects.length === 0 ? (
            <p>Nenhum efeito temporal cadastrado.</p>
          ) : (
            c.temporal.effects.map(e => (
              <article key={e.id} className="temporal-card">
                <h3>{e.name}</h3>
                <p>
                  {targetName(e.target)}: {e.amount > 0 ? '+' : ''}
                  {e.amount} · {e.kind === 'bonus' ? 'bônus' : eventLabels[e.event || 'round']}
                </p>
                <small>
                  {e.active ? 'Ativo' : e.remaining === 0 ? 'Expirado' : 'Inativo'} ·{' '}
                  {e.durationUnit === 'unlimited'
                    ? 'Sem prazo'
                    : `${e.remaining} ${e.durationUnit === 'turn' ? 'turnos' : 'rodadas'} restantes`}
                </small>
                <div className="calculation-actions">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    data-effect-edit={e.id}
                    disabled={readOnly}
                    onClick={() => openEffectDialog(e)}
                  >
                    Editar efeito
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    data-effect-toggle={e.id}
                    disabled={readOnly}
                    onClick={() => {
                      try {
                        store.dispatch(e.active ? 'deactivateEffect' : 'activateEffect', { id: e.id });
                        setError('');
                      } catch (err) {
                        setError(err instanceof Error ? err.message : String(err));
                      }
                    }}
                  >
                    {e.active ? 'Desativar' : 'Ativar'}
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    data-effect-remove={e.id}
                    disabled={readOnly}
                    onClick={() => store.dispatch('removeEffect', { id: e.id })}
                  >
                    Remover efeito
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
        <ComponentRemoveButton componentId="section:temporal" fallback="Efeitos temporais" />
      </section>
    </div>
  );
};
