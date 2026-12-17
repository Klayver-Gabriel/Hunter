import React from 'react';
import {
  computeAttributeModifier,
  normalizeAttributeModifier,
  signed,
  type AttributeModifierConfig,
  type AttributeModifierMode
} from '@cheets/core';

interface AttributeModifierEditorProps {
  value: AttributeModifierConfig;
  onChange: (next: AttributeModifierConfig) => void;
  sampleScores?: number[];
  disabled?: boolean;
}

const MODE_OPTIONS: Array<{
  mode: AttributeModifierMode;
  title: string;
  description: string;
}> = [
  {
    mode: 'dnd5e',
    title: 'Padrão D&D',
    description: 'floor((VALOR - 10) / 2) — ex.: 10 → +0, 14 → +2'
  },
  {
    mode: 'none',
    title: 'Sem modificador (ocultar)',
    description: 'Não soma modificador e não exibe nada no bloco do atributo (ex.: Ordem Paranormal)'
  },
  {
    mode: 'direct',
    title: 'Valor direto',
    description: 'O próprio valor do atributo entra como modificador — ex.: 3 → +3'
  },
  {
    mode: 'formula',
    title: 'Fórmula personalizada',
    description: 'Calcule usando a variável VALOR (ex.: floor(VALOR / 2) ou VALOR - 5)'
  }
];

export const AttributeModifierEditor: React.FC<AttributeModifierEditorProps> = ({
  value,
  onChange,
  sampleScores = [0, 1, 2, 10, 14, 18],
  disabled = false
}) => {
  const mode: AttributeModifierMode = value?.mode ?? 'dnd5e';
  const formula = value?.formula ?? 'floor((VALOR - 10) / 2)';

  let validationError = '';
  if (mode === 'formula') {
    try {
      normalizeAttributeModifier({ mode: 'formula', formula });
    } catch (err) {
      validationError = err instanceof Error ? err.message : 'Fórmula inválida.';
    }
  }

  const handleModeChange = (nextMode: AttributeModifierMode) => {
    if (nextMode === 'formula') {
      onChange({ mode: 'formula', formula: value?.formula?.trim() || 'floor(VALOR / 2)' });
    } else {
      onChange({ mode: nextMode });
    }
  };

  return (
    <fieldset className="attr-mod-editor" disabled={disabled}>
      <legend>Cálculo do modificador de atributos</legend>

      <div className="attr-mod-editor__modes" role="radiogroup" aria-label="Modo de modificador de atributos">
        {MODE_OPTIONS.map(option => {
          const active = mode === option.mode;
          return (
            <button
              key={option.mode}
              type="button"
              role="radio"
              aria-checked={active}
              className={`attr-mod-mode-card${active ? ' is-selected' : ''}`}
              data-attr-mod-mode={option.mode}
              onClick={() => handleModeChange(option.mode)}
            >
              <strong>{option.title}</strong>
              <small>{option.description}</small>
            </button>
          );
        })}
      </div>

      {mode === 'formula' && (
        <div className="attr-mod-editor__formula">
          <label>
            Fórmula do modificador (use <code>VALOR</code> para a pontuação do atributo)
            <input
              type="text"
              data-attr-mod-formula=""
              value={formula}
              maxLength={500}
              placeholder="floor((VALOR - 10) / 2)"
              onChange={e => onChange({ mode: 'formula', formula: e.target.value })}
            />
          </label>
          <small className="roll-config-editor__hint">
            Funções aceitas: <code>floor()</code>, <code>ceil()</code>, <code>round()</code>,{' '}
            <code>abs()</code>, <code>min()</code>, <code>max()</code>.
          </small>
          {validationError && (
            <p className="rule-errors" role="alert">
              {validationError}
            </p>
          )}
        </div>
      )}

      <div className="attr-mod-editor__preview" aria-live="polite">
        {mode === 'none' ? (
          <span>
            Prévia: nenhum modificador é exibido nos atributos (nem <code>+0</code>) e o atributo não
            soma bônus fixo nos testes.
          </span>
        ) : validationError ? (
          <span>Corrija a fórmula para ver a prévia.</span>
        ) : (
          <span>
            Prévia:{' '}
            {sampleScores.map((score, i) => {
              const out = computeAttributeModifier(score, { mode, formula });
              return (
                <React.Fragment key={score}>
                  {i > 0 && ' · '}
                  <code>
                    {score} → {out == null ? '—' : signed(out)}
                  </code>
                </React.Fragment>
              );
            })}
          </span>
        )}
      </div>
    </fieldset>
  );
};
