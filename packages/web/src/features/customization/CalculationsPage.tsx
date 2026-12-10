import React, { useState } from 'react';
import { displayName } from '@cheets/core';
import { useApp } from '../../context/AppContext.js';

export const CalculationsPage: React.FC = () => {
  const {
    activePage,
    readOnly,
    document: doc,
    store,
    createCharacteristic,
    openComponentEditor,
    setNameEditorOpen
  } = useApp();
  const [error, setError] = useState('');
  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const label = (id: string, fallback: string) => displayName(c, appearance, id, fallback);

  return (
    <div
      className="sheet-page"
      id="page-calculations"
      data-sheet-page="calculations"
      hidden={activePage !== 'calculations'}
    >
      <section className="panel codex-section" id="calculations" aria-label="Configurações gerais">
        <div className="panel__header">
          <h2 className="panel__title" data-component-label="section:calculations">
            {label('section:calculations', 'Configurações gerais')}
          </h2>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            id="btn-calculation-add"
            disabled={readOnly}
            onClick={createCharacteristic}
          >
            + Característica
          </button>
        </div>

        <p>
          Edite os cálculos com duplo clique no nome de um componente da ficha. Use o botão ✎ no
          celular ou Enter com o nome focado.
        </p>
        <p className="rule-errors" id="calculation-error" role="alert">
          {error}
        </p>

        <div id="characteristic-management">
          {c.calculations.characteristics.length === 0 ? (
            <p>Nenhuma característica personalizada.</p>
          ) : (
            c.calculations.characteristics.map(item => (
              <div key={item.id} className="calculation-actions">
                <span>{item.name}</span>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  data-stat-edit={item.id}
                  disabled={readOnly}
                  onClick={() => openComponentEditor(`characteristic:${item.id}`)}
                >
                  Editar
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  data-stat-delete={item.id}
                  disabled={readOnly}
                  onClick={() => {
                    try {
                      store.dispatch('removeCharacteristic', { id: item.id });
                      setError('');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
                    }
                  }}
                >
                  Excluir
                </button>
              </div>
            ))
          )}
        </div>

        <button
          type="button"
          className="btn btn--ghost"
          id="btn-manage-components"
          disabled={readOnly}
          onClick={() => setNameEditorOpen(true)}
        >
          Gerenciar nomes e componentes ocultos
        </button>
      </section>
    </div>
  );
};
