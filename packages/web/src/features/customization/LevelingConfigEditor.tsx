import React from 'react';
import {
  computeEffectiveLevel,
  normalizeLevelingConfig,
  resolveLevelingConfig,
  type LevelingConfig,
  type LevelingMode
} from '@cheets/core';

interface LevelingConfigEditorProps {
  value?: LevelingConfig | null;
  onChange: (next: LevelingConfig) => void;
  disabled?: boolean;
}

const MODE_OPTIONS: Array<{
  mode: LevelingMode;
  title: string;
  description: string;
}> = [
  {
    mode: 'standard',
    title: 'Padrão (1 em 1)',
    description: 'Nível tradicional de 1 a 20, onde cada +1 sobe 1 nível de progressão.'
  },
  {
    mode: 'stepped',
    title: 'Por degraus / NEX',
    description: 'Sobe 1 nível de progressão a cada X pontos (ex.: Ordem Paranormal: +1 a cada 5% de NEX).'
  },
  {
    mode: 'none',
    title: 'Sem sistema de nível',
    description: 'Remove nível, rank e o brasão lateral da ficha para sistemas sem progressão por níveis.'
  }
];

export const ORDEM_NEX_LEVELING_PRESET: LevelingConfig = {
  mode: 'stepped',
  label: 'NEX',
  unit: '%',
  minValue: 0,
  maxValue: 99,
  step: 5,
  startValue: 5,
  maxEffectiveLevel: 20,
  showSeal: true,
  showRank: false
};

export const LevelingConfigEditor: React.FC<LevelingConfigEditorProps> = ({
  value,
  onChange,
  disabled = false
}) => {
  const resolved = resolveLevelingConfig(value);

  let validationError = '';
  try {
    normalizeLevelingConfig(resolved);
  } catch (err) {
    validationError = err instanceof Error ? err.message : 'Configuração de nível inválida.';
  }

  const update = (patch: Partial<LevelingConfig>) => {
    onChange({
      ...resolved,
      ...patch
    });
  };

  const handleModeChange = (nextMode: LevelingMode) => {
    if (nextMode === 'none') {
      onChange({
        mode: 'none',
        label: resolved.label,
        minValue: 1,
        maxValue: 1,
        step: 1,
        startValue: 1,
        maxEffectiveLevel: 1,
        showSeal: false,
        showRank: false
      });
      return;
    }
    if (nextMode === 'stepped') {
      onChange({
        ...ORDEM_NEX_LEVELING_PRESET,
        showSeal: resolved.mode === 'none' ? true : resolved.showSeal
      });
      return;
    }
    onChange({
      mode: 'standard',
      label: 'Nível',
      unit: '',
      minValue: 1,
      maxValue: 20,
      step: 1,
      startValue: 1,
      maxEffectiveLevel: 20,
      showSeal: true,
      showRank: true
    });
  };

  const samplePoints = React.useMemo(() => {
    if (resolved.mode !== 'stepped') return [];
    const points: number[] = [];
    if (resolved.minValue < resolved.startValue) points.push(resolved.minValue);
    for (let i = 0; i < 5; i++) {
      const candidate = resolved.startValue + i * resolved.step;
      if (candidate <= resolved.maxValue) points.push(candidate);
    }
    if (!points.includes(resolved.maxValue) && resolved.maxValue > resolved.startValue) {
      points.push(resolved.maxValue);
    }
    return points;
  }, [resolved]);

  return (
    <fieldset className="attr-mod-editor leveling-config-editor" disabled={disabled}>
      <legend>Sistema de nível, progressão e brasão</legend>

      <div className="attr-mod-editor__modes" role="radiogroup" aria-label="Modo de sistema de nível">
        {MODE_OPTIONS.map(option => {
          const active = resolved.mode === option.mode;
          return (
            <button
              key={option.mode}
              type="button"
              role="radio"
              aria-checked={active}
              className={`attr-mod-mode-card${active ? ' is-selected' : ''}`}
              data-leveling-mode={option.mode}
              onClick={() => handleModeChange(option.mode)}
            >
              <strong>{option.title}</strong>
              <small>{option.description}</small>
            </button>
          );
        })}
      </div>

      {resolved.mode !== 'none' && (
        <>
          <div className="roll-auto-rule__row">
            <label>
              Nome exibido
              <input
                type="text"
                data-leveling-label=""
                maxLength={40}
                value={resolved.label}
                placeholder="Ex.: Nível, NEX, Círculo"
                onChange={e => update({ label: e.target.value })}
              />
            </label>
            <label>
              Sufixo (opcional)
              <input
                type="text"
                data-leveling-unit=""
                maxLength={8}
                value={resolved.unit}
                placeholder="Ex.: %"
                onChange={e => update({ unit: e.target.value })}
              />
            </label>
            <label>
              Mínimo
              <input
                type="number"
                step={1}
                min={0}
                max={100000}
                value={resolved.minValue}
                onChange={e => update({ minValue: Number(e.target.value) })}
              />
            </label>
            <label>
              Máximo
              <input
                type="number"
                step={1}
                min={0}
                max={100000}
                value={resolved.maxValue}
                onChange={e => update({ maxValue: Number(e.target.value) })}
              />
            </label>
          </div>

          {resolved.mode === 'stepped' && (
            <div className="roll-auto-rule__row">
              <label>
                Sobe 1 nível a cada
                <input
                  type="number"
                  data-leveling-step=""
                  min={1}
                  max={10000}
                  step={1}
                  value={resolved.step}
                  onChange={e => update({ step: Math.max(1, Number(e.target.value) || 1) })}
                />
              </label>
              <label>
                Valor do 1º nível
                <input
                  type="number"
                  data-leveling-start=""
                  min={resolved.minValue}
                  max={resolved.maxValue}
                  step={1}
                  value={resolved.startValue}
                  onChange={e => update({ startValue: Number(e.target.value) })}
                />
              </label>
              <label>
                Máx. níveis efetivos
                <input
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={resolved.maxEffectiveLevel}
                  onChange={e =>
                    update({ maxEffectiveLevel: Math.max(1, Math.min(100, Number(e.target.value) || 20)) })
                  }
                />
              </label>
              <div className="leveling-preset-slot">
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => onChange({ ...ORDEM_NEX_LEVELING_PRESET })}
                >
                  Preset NEX (5 em 5%)
                </button>
              </div>
            </div>
          )}

          <div className="leveling-toggles">
            <label className="component-checkbox">
              <input
                type="checkbox"
                data-leveling-show-seal=""
                checked={resolved.showSeal}
                onChange={e => update({ showSeal: e.target.checked })}
              />
              Exibir brasão circular de nível na lateral da ficha
            </label>
            <label className="component-checkbox">
              <input
                type="checkbox"
                data-leveling-show-rank=""
                checked={resolved.showRank}
                onChange={e => update({ showRank: e.target.checked })}
              />
              Exibir Rank (Low Rank / High Rank / Master Rank)
            </label>
          </div>
        </>
      )}

      {validationError && (
        <p className="rule-errors" role="alert">
          {validationError}
        </p>
      )}

      <div className="attr-mod-editor__preview" aria-live="polite">
        {resolved.mode === 'none' ? (
          <span>
            Prévia: campo de nível, rank e brasão lateral ficam ocultos. Fórmulas com{' '}
            <code>NIVEL</code> usam valor base <code>1</code>.
          </span>
        ) : resolved.mode === 'stepped' ? (
          <span>
            Progressão por degraus (<code>NIVEL</code>):{' '}
            {samplePoints.map((pt, i) => (
              <React.Fragment key={pt}>
                {i > 0 && ' · '}
                <code>
                  {pt}
                  {resolved.unit} → Nv. {computeEffectiveLevel(pt, resolved)}
                </code>
              </React.Fragment>
            ))}
            {' · '}valor bruto disponível em <code>NIVEL_BRUTO</code>.
          </span>
        ) : (
          <span>
            Prévia: {resolved.label} de <code>{resolved.minValue}</code> até{' '}
            <code>{resolved.maxValue}</code> (cada +1 sobe 1 nível).{' '}
            {!resolved.showSeal && 'Brasão lateral oculto. '}
            {!resolved.showRank && 'Rank oculto.'}
          </span>
        )}
      </div>
    </fieldset>
  );
};
