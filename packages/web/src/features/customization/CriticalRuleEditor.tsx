import React from 'react';
import {
  CRITICAL_VARIABLES_DOC,
  validateCriticalExpression,
  type CriticalRuleConfig
} from '@cheets/core';

interface CriticalRuleEditorProps {
  value?: CriticalRuleConfig | null;
  onChange: (next: CriticalRuleConfig | undefined) => void;
  disabled?: boolean;
  title?: string;
  compact?: boolean;
}

const PRESETS: ReadonlyArray<{
  label: string;
  config: CriticalRuleConfig;
}> = [
  {
    label: 'd20 clássico (20 / 1)',
    config: {
      enabled: true,
      successCondition: 'dado >= 20',
      failureCondition: 'dado == 1',
      successLabel: 'Sucesso Crítico',
      failureLabel: 'Falha Crítica'
    }
  },
  {
    label: 'Margem da arma',
    config: {
      enabled: true,
      successCondition: 'dado >= margem_critico',
      failureCondition: 'dado == 1',
      successLabel: 'Acerto Crítico',
      failureLabel: 'Erro Crítico'
    }
  },
  {
    label: '2+ dados no máximo',
    config: {
      enabled: true,
      successCondition: 'qtd_maximos >= 2',
      failureCondition: 'todos_minimos',
      successLabel: 'Crítico Extraordinário',
      failureLabel: 'Falha Catastrófica'
    }
  },
  {
    label: 'Qualquer máximo (dN)',
    config: {
      enabled: true,
      successCondition: 'algum_maximo',
      failureCondition: 'todos_minimos',
      successLabel: 'Sucesso Crítico',
      failureLabel: 'Falha Crítica'
    }
  }
];

export const CriticalRuleEditor: React.FC<CriticalRuleEditorProps> = ({
  value,
  onChange,
  disabled = false,
  title = 'Regras de sucesso e falha crítica',
  compact = false
}) => {
  const current: CriticalRuleConfig = value || {
    enabled: false,
    successCondition: 'dado >= 20',
    failureCondition: 'dado == 1',
    successLabel: 'Sucesso Crítico',
    failureLabel: 'Falha Crítica'
  };

  let successError = '';
  let failureError = '';
  if (current.enabled) {
    try {
      validateCriticalExpression(current.successCondition, { allowEmpty: false });
    } catch (err) {
      successError = err instanceof Error ? err.message : 'Condição de crítico inválida.';
    }
    try {
      validateCriticalExpression(current.failureCondition || '', { allowEmpty: true });
    } catch (err) {
      failureError = err instanceof Error ? err.message : 'Condição de falha crítica inválida.';
    }
  }

  const update = (patch: Partial<CriticalRuleConfig>) => {
    const next: CriticalRuleConfig = { ...current, ...patch };
    onChange(next.enabled ? next : undefined);
  };

  return (
    <fieldset className={`crit-rule-editor${compact ? ' is-compact' : ''}`} disabled={disabled}>
      <legend>{title}</legend>

      <label className="component-checkbox">
        <input
          type="checkbox"
          data-crit-enabled=""
          checked={current.enabled}
          onChange={e =>
            e.target.checked
              ? onChange({
                  enabled: true,
                  successCondition: current.successCondition || 'dado >= 20',
                  failureCondition: current.failureCondition ?? 'dado == 1',
                  successLabel: current.successLabel || 'Sucesso Crítico',
                  failureLabel: current.failureLabel || 'Falha Crítica'
                })
              : onChange(undefined)
          }
        />
        Avaliar condição declarativa de crítico nesta regra
      </label>

      {current.enabled && (
        <div className="crit-rule-editor__body">
          <div className="btn-row">
            {PRESETS.map(preset => (
              <button
                key={preset.label}
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={() => onChange({ ...preset.config })}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="roll-auto-rule__row">
            <label>
              Condição de sucesso crítico
              <input
                type="text"
                data-crit-success=""
                maxLength={240}
                placeholder="Ex.: dado >= 20 ou contar(6) >= 2"
                value={current.successCondition}
                onChange={e => update({ successCondition: e.target.value })}
              />
            </label>
            <label>
              Rótulo do sucesso crítico
              <input
                type="text"
                maxLength={60}
                placeholder="Sucesso Crítico"
                value={current.successLabel || ''}
                onChange={e => update({ successLabel: e.target.value })}
              />
            </label>
          </div>
          {successError && (
            <p className="rule-errors" role="alert">
              {successError}
            </p>
          )}

          <div className="roll-auto-rule__row">
            <label>
              Condição de falha crítica (opcional)
              <input
                type="text"
                data-crit-failure=""
                maxLength={240}
                placeholder="Ex.: dado == 1 ou todos_minimos"
                value={current.failureCondition || ''}
                onChange={e => update({ failureCondition: e.target.value })}
              />
            </label>
            <label>
              Rótulo da falha crítica
              <input
                type="text"
                maxLength={60}
                placeholder="Falha Crítica"
                value={current.failureLabel || ''}
                onChange={e => update({ failureLabel: e.target.value })}
              />
            </label>
          </div>
          {failureError && (
            <p className="rule-errors" role="alert">
              {failureError}
            </p>
          )}

          <details className="crit-docs">
            <summary>Variáveis e operadores aceitos (linguagem declarativa segura)</summary>
            <p className="roll-config-editor__hint">
              Operadores: <code>==</code>, <code>!=</code>, <code>&gt;=</code>, <code>&lt;=</code>,{' '}
              <code>&gt;</code>, <code>&lt;</code>, <code>e</code>/<code>and</code>/<code>&amp;&amp;</code>,{' '}
              <code>ou</code>/<code>or</code>/<code>||</code>, <code>nao</code>/<code>not</code>/<code>!</code>,{' '}
              <code>+ - * /</code>, parênteses e funções <code>contar(v)</code>, <code>contar_min(v)</code>,{' '}
              <code>contar_max(v)</code>, <code>contar_mantidos_min(v)</code>, <code>min()</code>, <code>max()</code>.
            </p>
            <div className="crit-vars-grid">
              {CRITICAL_VARIABLES_DOC.map(v => (
                <div key={v.name} className="crit-var-item">
                  <code>{v.name}</code>
                  <span>{v.description}</span>
                </div>
              ))}
            </div>
          </details>
        </div>
      )}
    </fieldset>
  );
};
