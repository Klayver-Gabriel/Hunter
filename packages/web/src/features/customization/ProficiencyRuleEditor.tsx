import React from 'react';
import {
  evaluate,
  proficiencyBonus,
  signed,
  type CalculationRule
} from '@cheets/core';

interface ProficiencyRuleEditorProps {
  value?: CalculationRule | null;
  onChange: (next: CalculationRule | undefined) => void;
  levelLabel?: string;
  proficiencyLabel?: string;
  disabled?: boolean;
  compact?: boolean;
}

type ProficiencyPresetId =
  | 'default'
  | 'half_level'
  | 'half_level_plus_2'
  | 'equal_level'
  | 'fixed'
  | 'formula';

const PRESET_CARDS: ReadonlyArray<{
  id: ProficiencyPresetId;
  title: string;
  hint: string;
}> = [
  { id: 'default', title: 'Padrão (D&D)', hint: '+2 a +6 a cada 4 níveis' },
  { id: 'half_level', title: '½ Nível', hint: 'floor(NIVEL / 2)' },
  { id: 'half_level_plus_2', title: '½ Nível + 2', hint: 'floor(NIVEL / 2) + 2' },
  { id: 'equal_level', title: 'Igual ao Nível', hint: 'NIVEL' },
  { id: 'fixed', title: 'Valor fixo', hint: 'Ex.: +0, +2 ou +5' },
  { id: 'formula', title: 'Fórmula livre', hint: 'Expressão personalizada' }
];

function detectPreset(rule?: CalculationRule | null): ProficiencyPresetId {
  if (!rule || rule.mode === 'default') return 'default';
  if (rule.mode === 'manual') return 'fixed';
  if (rule.mode === 'formula') {
    const expr = (rule.formula || '').replace(/\s+/g, '').toUpperCase();
    if (expr === 'FLOOR(NIVEL/2)') return 'half_level';
    if (expr === 'FLOOR(NIVEL/2)+2') return 'half_level_plus_2';
    if (expr === 'NIVEL') return 'equal_level';
    return 'formula';
  }
  return 'formula';
}

function previewAtLevel(rule: CalculationRule | null | undefined, lvl: number): string {
  if (!rule || rule.mode === 'default') return signed(proficiencyBonus(lvl));
  if (rule.mode === 'manual') return signed(Number(rule.value) || 0);
  if (rule.mode === 'formula') {
    try {
      const val = evaluate(rule.formula || '', {
        NIVEL: lvl,
        NIVEL_FINAL: lvl,
        NIVEL_AVALIADO: lvl,
        NIVEL_BRUTO: lvl
      });
      return signed(val);
    } catch {
      return '—';
    }
  }
  return '—';
}

export const ProficiencyRuleEditor: React.FC<ProficiencyRuleEditorProps> = ({
  value,
  onChange,
  levelLabel = 'Nível',
  proficiencyLabel = 'Proficiência',
  disabled = false,
  compact = false
}) => {
  const activePreset = detectPreset(value);
  const currentFixed = value?.mode === 'manual' ? Number(value.value ?? 2) : 2;
  const currentFormula =
    value?.mode === 'formula' ? value.formula || 'floor(NIVEL / 2)' : '2 + floor((NIVEL - 1) / 4)';

  let formulaError = '';
  if (value?.mode === 'formula') {
    try {
      evaluate(value.formula || '', {
        NIVEL: 5,
        NIVEL_FINAL: 5,
        NIVEL_AVALIADO: 5,
        NIVEL_BRUTO: 5
      });
    } catch (err) {
      formulaError = err instanceof Error ? err.message : 'Fórmula inválida.';
    }
  }

  const selectPreset = (id: ProficiencyPresetId) => {
    switch (id) {
      case 'default':
        onChange(undefined);
        break;
      case 'half_level':
        onChange({ mode: 'formula', formula: 'floor(NIVEL / 2)' });
        break;
      case 'half_level_plus_2':
        onChange({ mode: 'formula', formula: 'floor(NIVEL / 2) + 2' });
        break;
      case 'equal_level':
        onChange({ mode: 'formula', formula: 'NIVEL' });
        break;
      case 'fixed':
        onChange({ mode: 'manual', value: currentFixed });
        break;
      case 'formula':
        onChange({ mode: 'formula', formula: currentFormula });
        break;
    }
  };

  const sampleLevels = [1, 4, 5, 9, 13, 17];

  return (
    <fieldset
      className={`prof-rule-editor${compact ? ' is-compact' : ''}`}
      disabled={disabled}
    >
      <legend>Cálculo de {proficiencyLabel}</legend>

      <div className="prof-rule-editor__grid" role="radiogroup" aria-label={`Cálculo de ${proficiencyLabel}`}>
        {PRESET_CARDS.map(card => {
          const active = activePreset === card.id;
          return (
            <button
              key={card.id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`prof-preset-card${active ? ' is-selected' : ''}`}
              data-prof-preset={card.id}
              onClick={() => selectPreset(card.id)}
            >
              <strong>{card.title.replace('Nível', levelLabel)}</strong>
              <small>{card.hint}</small>
            </button>
          );
        })}
      </div>

      {activePreset === 'fixed' && (
        <label className="prof-rule-editor__input">
          Valor fixo de {proficiencyLabel}
          <input
            type="number"
            step="any"
            data-prof-fixed=""
            value={currentFixed}
            onChange={e => onChange({ mode: 'manual', value: Number(e.target.value) || 0 })}
          />
        </label>
      )}

      {activePreset === 'formula' && (
        <div className="prof-rule-editor__formula">
          <label className="prof-rule-editor__input">
            Fórmula de {proficiencyLabel} (use <code>NIVEL</code> ou <code>NIVEL_BRUTO</code>)
            <input
              type="text"
              maxLength={240}
              data-prof-formula=""
              placeholder="Ex.: 2 + floor((NIVEL - 1) / 4) ou floor(NIVEL / 2) + 1"
              value={value?.mode === 'formula' ? value.formula || '' : ''}
              onChange={e => onChange({ mode: 'formula', formula: e.target.value })}
            />
          </label>
          {formulaError && (
            <p className="rule-errors" role="alert">
              {formulaError}
            </p>
          )}
        </div>
      )}

      <div className="prof-rule-editor__preview" aria-live="polite">
        {sampleLevels.map(lvl => (
          <span key={lvl} className="prof-preview-chip">
            <small>
              {levelLabel} {lvl}
            </small>
            <strong>{previewAtLevel(value, lvl)}</strong>
          </span>
        ))}
      </div>
    </fieldset>
  );
};
