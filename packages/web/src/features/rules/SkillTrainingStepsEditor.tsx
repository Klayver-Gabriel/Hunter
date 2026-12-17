import React from 'react';
import {
  DICE_LIMITS,
  MAX_TRAINING_STEPS_PER_SKILL,
  signed,
  uid,
  type SkillTrainingStep
} from '@cheets/core';

interface SkillTrainingStepsEditorProps {
  skillKey: string;
  skillName: string;
  steps: SkillTrainingStep[];
  onChange: (nextSteps: SkillTrainingStep[]) => void;
  onApplyToAll?: (steps: SkillTrainingStep[]) => void;
}

export const SkillTrainingStepsEditor: React.FC<SkillTrainingStepsEditorProps> = ({
  skillKey,
  skillName,
  steps,
  onChange,
  onApplyToAll
}) => {
  const moveStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    const next = [...steps];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved!);
    onChange(next);
  };

  const summaryPreview = steps.length
    ? steps
        .map(
          step =>
            `${step.name || 'Sem nome'} ${signed(step.bonus)}${step.rollExpression ? ` · ${step.rollExpression}` : ''}`
        )
        .join(' · ')
    : 'Sem etapas (somente +0)';

  return (
    <details className="training-steps-editor" data-training-steps-editor={skillKey}>
      <summary>
        <span>Etapas de treinamento ({steps.length})</span>
        <span className="training-steps-editor__preview">{summaryPreview}</span>
      </summary>
      <div className="training-steps-editor__body">
        <p className="training-steps-editor__hint">
          Cada etapa vira uma bolinha clicável na ficha. Sem seleção equivale a +0. Você pode
          variar quantidade, nomes e bônus entre sistemas e entre perícias.
        </p>

        {steps.length === 0 ? (
          <p className="training-steps-editor__empty">
            Nenhuma etapa configurada para {skillName || 'esta perícia'}.
          </p>
        ) : (
          <div className="training-steps-editor__list">
            {steps.map((step, index) => (
              <div
                className="training-step-row"
                key={step.id}
                data-training-step-id={step.id}
              >
                <label>
                  Nome da etapa
                  <input
                    data-step-name=""
                    value={step.name}
                    maxLength={80}
                    required
                    onChange={e => {
                      const val = e.target.value;
                      onChange(steps.map((item, i) => (i === index ? { ...item, name: val } : item)));
                    }}
                  />
                </label>
                <label>
                  Bônus
                  <input
                    data-step-bonus=""
                    type="number"
                    step="any"
                    value={step.bonus}
                    required
                    onChange={e => {
                      const val = Number(e.target.value);
                      onChange(steps.map((item, i) => (i === index ? { ...item, bonus: val } : item)));
                    }}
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
                    onChange={e => {
                      const val = e.target.value;
                      onChange(
                        steps.map((item, i) =>
                          i === index ? { ...item, rollExpression: val } : item
                        )
                      );
                    }}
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
            ))}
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
          {onApplyToAll && (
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
    </details>
  );
};
