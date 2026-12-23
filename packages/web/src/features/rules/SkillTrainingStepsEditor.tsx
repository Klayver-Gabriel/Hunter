import React from 'react';
import {
  DICE_LIMITS,
  MAX_TRAINING_STEPS_PER_SKILL,
  MAX_TRAINING_STEP_FORMULA_LENGTH,
  calculateCharacter,
  displayName,
  effectiveAttributeModifier,
  evaluateTrainingStepBonus,
  resolveLevelingConfig,
  signed,
  uid,
  validateTrainingStepFormula,
  type AbilityKey,
  type Character,
  type SheetAppearance,
  type SkillTrainingStep
} from '@cheets/core';

interface SkillTrainingStepsEditorProps {
  skillKey: string;
  skillName: string;
  skillAbility?: AbilityKey;
  steps: SkillTrainingStep[];
  character?: Character;
  appearance?: SheetAppearance;
  /** 'global' renders as an always-open section that controls ALL skills at once; 'skill' is a collapsed per-skill override. */
  variant?: 'global' | 'skill';
  /** Shown on 'skill' variant when it differs from global stages. */
  isCustomized?: boolean;
  /** Sample skill name shown in live preview for global mode (e.g. "Atletismo"). */
  sampleSkillName?: string;
  onChange: (nextSteps: SkillTrainingStep[]) => void;
  onApplyToAll?: (steps: SkillTrainingStep[]) => void;
}

const PLAIN_NUMBER_RE = /^[+-]?\d+(?:\.\d+)?$/;

function stepExpressionText(step: SkillTrainingStep): string {
  if (step.bonusFormula !== undefined) return step.bonusFormula;
  return String(step.bonus ?? 0);
}

function applyExpressionInput(
  step: SkillTrainingStep,
  rawText: string,
  forceTotalScope?: boolean
): SkillTrainingStep {
  const trimmed = rawText.trim();
  if (trimmed === '') {
    return { ...step, bonus: 0, bonusFormula: '', formulaScope: undefined };
  }
  if (PLAIN_NUMBER_RE.test(trimmed)) {
    return {
      ...step,
      bonus: Number(trimmed),
      bonusFormula: undefined,
      formulaScope: undefined
    };
  }
  return {
    ...step,
    bonusFormula: rawText,
    ...(forceTotalScope !== undefined
      ? { formulaScope: forceTotalScope ? 'total' : undefined }
      : {})
  };
}

interface ModularChip {
  label: string;
  token: string;
  kind: 'component' | 'op';
  usesAttribute?: boolean;
}

export const SkillTrainingStepsEditor: React.FC<SkillTrainingStepsEditorProps> = ({
  skillKey,
  skillName,
  skillAbility = 'for',
  steps,
  character,
  appearance,
  variant = 'skill',
  isCustomized = false,
  sampleSkillName,
  onChange,
  onApplyToAll
}) => {
  const leveling = character ? resolveLevelingConfig(character.calculations.leveling) : null;
  const levelLabel =
    character && leveling
      ? displayName(character, appearance, 'field:info.level', leveling.label)
      : 'Nível';
  const profLabel = character
    ? displayName(character, appearance, 'indicator:proficiency', 'Proficiência')
    : 'Proficiência';

  const sampleAttrMod = (() => {
    if (!character) return 0;
    const calc = calculateCharacter(character);
    const score = Number(
      calc.values[`attribute:${skillAbility}`] ?? character.attributes[skillAbility] ?? 10
    );
    return effectiveAttributeModifier(score, character.calculations?.attributeModifier);
  })();

  const chips: ModularChip[] = [
    { label: '+ Mod. Atributo', token: 'MOD_ATRIBUTO', kind: 'component', usesAttribute: true },
    { label: '+ Valor Atributo', token: 'ATRIBUTO', kind: 'component', usesAttribute: true },
    { label: `+ ${profLabel}`, token: 'PROFICIENCIA', kind: 'component' },
    { label: `+ ½ ${levelLabel}`, token: 'floor(NIVEL / 2)', kind: 'component' },
    { label: `+ ${levelLabel}`, token: 'NIVEL', kind: 'component' },
    { label: '+ 2', token: '2', kind: 'component' },
    { label: '+ 5', token: '5', kind: 'component' },
    { label: '× 2', token: '* 2', kind: 'op' }
  ];

  const moveStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    const next = [...steps];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved!);
    onChange(next);
  };

  const updateStep = (index: number, updater: (prev: SkillTrainingStep) => SkillTrainingStep) => {
    onChange(steps.map((item, i) => (i === index ? updater(item) : item)));
  };

  const appendChip = (index: number, chip: ModularChip) => {
    updateStep(index, prev => {
      const currentRaw = stepExpressionText(prev).trim();
      const isZeroDefault = currentRaw === '' || currentRaw === '0';
      let nextExpr: string;
      if (chip.kind === 'op') {
        if (isZeroDefault) return prev;
        const needsParens = /[+-]/.test(currentRaw.replace(/^[+-]/, ''));
        nextExpr = needsParens ? `(${currentRaw}) ${chip.token}` : `${currentRaw} ${chip.token}`;
      } else if (isZeroDefault) {
        nextExpr = chip.token;
      } else {
        nextExpr = `${currentRaw} + ${chip.token}`;
      }
      // If user clicks + Mod. Atributo or + Valor Atributo, default to replacing base attribute so it won't double-count!
      const autoReplaceBase = chip.usesAttribute ? true : prev.formulaScope === 'total';
      return applyExpressionInput(prev, nextExpr, autoReplaceBase);
    });
  };

  const summaryPreview = steps.length
    ? steps
        .map((step, idx) => {
          const hasFormula = Boolean(step.bonusFormula?.trim());
          let labelText: string;
          if (hasFormula && character) {
            const ev = evaluateTrainingStepBonus(character, step, idx, skillAbility);
            labelText = ev.error
              ? `⚠ ${step.bonusFormula}`
              : `${signed(ev.value)}${ev.replacesBase ? ' total' : ''}`;
          } else if (hasFormula) {
            labelText = `=${step.bonusFormula}`;
          } else {
            labelText = signed(step.bonus);
          }
          return `${step.name || 'Sem nome'} ${labelText}${step.rollExpression ? ` · ${step.rollExpression}` : ''}`;
        })
        .join(' · ')
    : 'Sem etapas (somente +0)';

  const content = (
    <div className="training-steps-editor__body">
      <p className="training-steps-editor__hint">
        {variant === 'global'
          ? 'Configure aqui as etapas aplicadas a todas as perícias. Digite um número fixo (ex.: 5) ou monte uma fórmula clicando nos componentes — MOD_ATRIBUTO e ATRIBUTO usam automaticamente o atributo de cada perícia.'
          : 'Sobrescreva as etapas somente para esta perícia, se ela seguir uma regra diferente das demais.'}
      </p>

      {steps.length === 0 ? (
        <p className="training-steps-editor__empty">
          Nenhuma etapa configurada{variant === 'skill' && skillName ? ` para ${skillName}` : ''}.
        </p>
      ) : (
        <div className="training-steps-editor__list">
          {steps.map((step, index) => {
            const exprText = stepExpressionText(step);
            const hasFormula = step.bonusFormula !== undefined;
            const replacesBase = step.formulaScope === 'total';
            let formulaError = '';
            let liveValue: number | null = null;
            let liveTotal: number | null = null;

            if (hasFormula) {
              const trimmed = step.bonusFormula?.trim() || '';
              if (!trimmed) {
                formulaError = 'Informe um número ou fórmula (ex.: 0, 5 ou floor(NIVEL / 2)).';
              } else {
                try {
                  validateTrainingStepFormula(trimmed);
                  if (character) {
                    const ev = evaluateTrainingStepBonus(character, step, index, skillAbility);
                    if (ev.error) formulaError = ev.error;
                    else {
                      liveValue = ev.value;
                      liveTotal = ev.replacesBase ? ev.value : sampleAttrMod + ev.value;
                    }
                  }
                } catch (err) {
                  formulaError = err instanceof Error ? err.message : 'Fórmula inválida.';
                }
              }
            } else if (character) {
              liveValue = Number(step.bonus) || 0;
              liveTotal = sampleAttrMod + liveValue;
            }

            return (
              <div
                className={`training-step-item${hasFormula ? ' is-formula' : ''}`}
                key={step.id}
                data-training-step-id={step.id}
              >
                <div className="training-step-row training-step-row--free">
                  <label>
                    Nome da etapa
                    <input
                      data-step-name=""
                      value={step.name}
                      maxLength={80}
                      required
                      onChange={e => updateStep(index, prev => ({ ...prev, name: e.target.value }))}
                    />
                  </label>

                  <label className="training-step-formula-field">
                    Fórmula ou valor do bônus
                    <input
                      data-step-formula=""
                      type="text"
                      maxLength={MAX_TRAINING_STEP_FORMULA_LENGTH}
                      placeholder="Ex.: 5, PROFICIENCIA, floor(NIVEL / 2) + 2"
                      value={exprText}
                      required
                      onChange={e =>
                        updateStep(index, prev => applyExpressionInput(prev, e.target.value))
                      }
                    />
                  </label>

                  <label>
                    Dados (opcional)
                    <input
                      data-step-roll=""
                      type="text"
                      maxLength={DICE_LIMITS.maxExpressionLength}
                      placeholder="Ex.: 1d4"
                      value={step.rollExpression || ''}
                      onChange={e =>
                        updateStep(index, prev => ({ ...prev, rollExpression: e.target.value }))
                      }
                    />
                  </label>

                  <div className="training-step-row__actions">
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      data-step-move-up=""
                      disabled={index === 0}
                      aria-label={`Mover etapa ${step.name || index + 1} para cima`}
                      title="Mover para cima"
                      onClick={() => moveStep(index, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      data-step-move-down=""
                      disabled={index === steps.length - 1}
                      aria-label={`Mover etapa ${step.name || index + 1} para baixo`}
                      title="Mover para baixo"
                      onClick={() => moveStep(index, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      data-step-remove=""
                      aria-label={`Remover etapa ${step.name || index + 1}`}
                      onClick={() => onChange(steps.filter((_, i) => i !== index))}
                    >
                      Remover
                    </button>
                  </div>
                </div>

                {/* Clickable modular component chips + scope toggle + live preview */}
                <div className="training-step-builder-bar">
                  <div className="training-step-presets" aria-label="Adicionar componentes à fórmula">
                    {chips.map(chip => (
                      <button
                        key={chip.label}
                        type="button"
                        className={`step-preset-chip${chip.usesAttribute ? ' is-attr' : ''}`}
                        onClick={() => appendChip(index, chip)}
                      >
                        {chip.label}
                      </button>
                    ))}
                    {exprText !== '0' && exprText !== '' && (
                      <button
                        type="button"
                        className="step-preset-chip is-clear"
                        title="Voltar para 0"
                        onClick={() =>
                          updateStep(index, prev => ({
                            ...prev,
                            bonus: 0,
                            bonusFormula: undefined,
                            formulaScope: undefined
                          }))
                        }
                      >
                        Limpar
                      </button>
                    )}
                  </div>

                  <div className="training-step-builder-meta">
                    {hasFormula && (
                      <label
                        className="component-checkbox step-scope-toggle"
                        title="Quando ativo, a fórmula substitui o atributo padrão da perícia para evitar somar o atributo duas vezes."
                      >
                        <input
                          type="checkbox"
                          checked={replacesBase}
                          onChange={e =>
                            updateStep(index, prev => ({
                              ...prev,
                              formulaScope: e.target.checked ? 'total' : undefined
                            }))
                          }
                        />
                        Substitui atributo base
                      </label>
                    )}

                    {formulaError ? (
                      <span className="rule-errors training-step-formula-status" role="alert">
                        {formulaError}
                      </span>
                    ) : liveValue !== null && liveTotal !== null ? (
                      <span className="step-live-pill">
                        {replacesBase
                          ? `${sampleSkillName || skillName || 'Total'}: ${signed(liveTotal)}`
                          : `${signed(liveValue)} (${sampleSkillName || skillName || 'total'}: ${signed(liveTotal)})`}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="training-steps-editor__footer">
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          data-step-add=""
          disabled={steps.length >= MAX_TRAINING_STEPS_PER_SKILL}
          onClick={() =>
            onChange([
              ...steps,
              { id: uid('step'), name: `Etapa ${steps.length + 1}`, bonus: 0 }
            ])
          }
        >
          + Adicionar etapa
        </button>
        {variant === 'skill' && onApplyToAll && (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            data-step-apply-all=""
            onClick={() => onApplyToAll(steps.map(step => ({ ...step })))}
          >
            Aplicar a todas as perícias
          </button>
        )}
      </div>
    </div>
  );

  if (variant === 'global') {
    return (
      <section className="global-training-steps" data-global-training-steps="">
        <div className="global-training-steps__head">
          <div>
            <h3>Etapas de treinamento (todas as perícias)</h3>
            <span className="training-steps-editor__preview">{summaryPreview}</span>
          </div>
        </div>
        {content}
      </section>
    );
  }

  return (
    <details className="training-steps-editor" data-training-steps-editor={skillKey}>
      <summary>
        <span>
          Personalizar etapas só desta perícia
          {isCustomized ? ' · personalizada' : ''}
        </span>
        <span className="training-steps-editor__preview">{summaryPreview}</span>
      </summary>
      {content}
    </details>
  );
};
