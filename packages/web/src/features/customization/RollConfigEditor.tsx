import React from 'react';
import {
  ABILITIES,
  DICE_LIMITS,
  evaluateAutoDiceQuantity,
  resolveTargetRollPlan,
  uid,
  validateDiceExpression,
  type AbilityKey,
  type AutoDiceOperator,
  type AutoDiceRule,
  type AutoDiceSource,
  type Character,
  type RollConfig
} from '@cheets/core';

interface RollConfigEditorProps {
  character: Character;
  targetId: string;
  targetLabel: string;
  value: RollConfig;
  onChange: (next: RollConfig) => void;
  disabled?: boolean;
}

const SOURCE_LABELS: Record<AutoDiceSource, string> = {
  attribute_score: 'Pontuação de atributo',
  attribute_mod: 'Modificador de atributo',
  skill_stage_index: 'Estágio de treinamento da perícia',
  level: 'Nível do personagem',
  proficiency: 'Bônus de proficiência'
};

const OPERATOR_LABELS: Record<AutoDiceOperator, string> = {
  direct: 'Usar valor direto',
  add: 'Somar valor',
  multiply: 'Multiplicar por',
  divide_floor: 'Dividir por (arredondado p/ baixo)'
};

export const RollConfigEditor: React.FC<RollConfigEditorProps> = ({
  character,
  targetId,
  targetLabel,
  value,
  onChange,
  disabled = false
}) => {
  const isSkill = targetId.startsWith('skill:');

  let expressionError = '';
  try {
    validateDiceExpression(value.expression, { allowEmpty: true });
  } catch (err) {
    expressionError = err instanceof Error ? err.message : 'Expressão inválida.';
  }

  // Build live preview against a temporary clone with the edited roll config
  const previewCharacter = structuredClone(character);
  previewCharacter.calculations.rolls ??= {};
  previewCharacter.calculations.rolls[targetId] = value;
  const plan = resolveTargetRollPlan(previewCharacter, targetId, targetLabel);

  const autoRules = value.autoRules || [];

  const updateRule = (index: number, patch: Partial<AutoDiceRule>) => {
    const next = autoRules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule));
    onChange({ ...value, autoRules: next });
  };

  const addAutoRule = () => {
    if (autoRules.length >= DICE_LIMITS.maxAutoRules) return;
    const defaultSource: AutoDiceSource = isSkill ? 'skill_stage_index' : 'attribute_score';
    const nextRule: AutoDiceRule = {
      id: uid('autoroll'),
      enabled: true,
      source: defaultSource,
      operator: 'direct',
      parameter: 1,
      sides: 6,
      sign: 1,
      minDice: 1,
      maxDice: 10
    };
    onChange({ ...value, enabled: true, autoRules: [...autoRules, nextRule] });
  };

  return (
    <fieldset className="roll-config-editor" disabled={disabled}>
      <legend>Rolagem de dados</legend>

      <label className="component-checkbox">
        <input
          type="checkbox"
          data-roll-enabled=""
          checked={value.enabled}
          onChange={e => onChange({ ...value, enabled: e.target.checked })}
        />
        Permitir rolar dados para {targetLabel}
      </label>

      {value.enabled && (
        <div className="roll-config-editor__body">
          <label className="roll-config-editor__field">
            Expressão de dados (ex.: 1d20, 1d4 + 1d6, 1d5 - 1d2, 1d5 + 1)
            <input
              type="text"
              data-roll-expression=""
              maxLength={DICE_LIMITS.maxExpressionLength}
              placeholder="1d20"
              value={value.expression}
              onChange={e => onChange({ ...value, expression: e.target.value })}
            />
          </label>
          <small className="roll-config-editor__hint">
            Faces aceitas: {DICE_LIMITS.minSides} a {DICE_LIMITS.maxSides}. Limite seguro: até{' '}
            {DICE_LIMITS.maxDicePerTerm} dados por termo e {DICE_LIMITS.maxTotalDice} no total.
            Expressões como 1d0 ou 1d1 são rejeitadas.
          </small>

          {expressionError && (
            <p className="rule-errors" role="alert">
              {expressionError}
            </p>
          )}

          <label className="component-checkbox">
            <input
              type="checkbox"
              data-roll-include-mod=""
              checked={value.includeTargetModifier}
              onChange={e => onChange({ ...value, includeTargetModifier: e.target.checked })}
            />
            Somar o modificador/bônus calculado da ficha uma única vez
          </label>

          <div className="roll-auto-section">
            <div className="roll-auto-section__head">
              <div>
                <strong>Quantidade automática de dados</strong>
                <small>
                  Calcula quantos dados rolar com base em atributo, estágio da perícia, nível ou
                  proficiência. Múltiplas regras são somadas em sequência.
                </small>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                data-add-auto-roll=""
                disabled={autoRules.length >= DICE_LIMITS.maxAutoRules}
                onClick={addAutoRule}
              >
                + Regra automática
              </button>
            </div>

            {autoRules.map((rule, index) => {
              const needsAttr =
                rule.source === 'attribute_score' || rule.source === 'attribute_mod';
              const needsParam = rule.operator !== 'direct';
              const evalPreview = evaluateAutoDiceQuantity(previewCharacter, targetId, rule);
              return (
                <div className="roll-auto-rule" key={rule.id} data-auto-rule-id={rule.id}>
                  <div className="roll-auto-rule__row">
                    <label>
                      Variável
                      <select
                        value={rule.source}
                        onChange={e => updateRule(index, { source: e.target.value as AutoDiceSource })}
                      >
                        {(Object.entries(SOURCE_LABELS) as Array<[AutoDiceSource, string]>).map(
                          ([src, text]) => (
                            <option
                              key={src}
                              value={src}
                              disabled={src === 'skill_stage_index' && !isSkill}
                            >
                              {text}
                            </option>
                          )
                        )}
                      </select>
                    </label>

                    {needsAttr && (
                      <label>
                        Atributo
                        <select
                          value={rule.attributeKey || ''}
                          onChange={e =>
                            updateRule(index, {
                              attributeKey: (e.target.value || undefined) as AbilityKey | undefined
                            })
                          }
                        >
                          <option value="">Atributo do próprio teste</option>
                          {ABILITIES.map(a => (
                            <option key={a.key} value={a.key}>
                              {a.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label>
                      Relação
                      <select
                        value={rule.operator}
                        onChange={e =>
                          updateRule(index, { operator: e.target.value as AutoDiceOperator })
                        }
                      >
                        {(Object.entries(OPERATOR_LABELS) as Array<[AutoDiceOperator, string]>).map(
                          ([op, text]) => (
                            <option key={op} value={op}>
                              {text}
                            </option>
                          )
                        )}
                      </select>
                    </label>

                    {needsParam && (
                      <label>
                        Valor
                        <input
                          type="number"
                          step="any"
                          value={rule.parameter}
                          onChange={e => updateRule(index, { parameter: Number(e.target.value) })}
                        />
                      </label>
                    )}
                  </div>

                  <div className="roll-auto-rule__row roll-auto-rule__row--dice">
                    <label>
                      Sinal
                      <select
                        value={rule.sign === -1 ? '-1' : '1'}
                        onChange={e => updateRule(index, { sign: e.target.value === '-1' ? -1 : 1 })}
                      >
                        <option value="1">Somar (+)</option>
                        <option value="-1">Subtrair (-)</option>
                      </select>
                    </label>
                    <label>
                      Faces (dN)
                      <input
                        type="number"
                        min={DICE_LIMITS.minSides}
                        max={DICE_LIMITS.maxSides}
                        step={1}
                        value={rule.sides}
                        onChange={e => updateRule(index, { sides: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      Mín. dados
                      <input
                        type="number"
                        min={0}
                        max={DICE_LIMITS.maxDicePerTerm}
                        step={1}
                        value={rule.minDice}
                        onChange={e => updateRule(index, { minDice: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      Máx. dados
                      <input
                        type="number"
                        min={0}
                        max={DICE_LIMITS.maxDicePerTerm}
                        step={1}
                        value={rule.maxDice}
                        onChange={e => updateRule(index, { maxDice: Number(e.target.value) })}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() =>
                        onChange({
                          ...value,
                          autoRules: autoRules.filter((_, i) => i !== index)
                        })
                      }
                    >
                      Remover
                    </button>
                  </div>
                  <p className="roll-auto-rule__summary">{evalPreview.summary}</p>
                </div>
              );
            })}
          </div>

          <div className="roll-config-preview" role="status">
            {plan.error ? (
              <span className="rule-errors">{plan.error}</span>
            ) : plan.canRoll ? (
              <span>
                Fórmula atual: <code>{plan.formula}</code>
                {plan.stageExpression && (
                  <> · inclui dados do estágio atual (<code>{plan.stageExpression}</code>)</>
                )}
              </span>
            ) : (
              <span>Informe uma expressão ou ative uma regra automática para habilitar o botão de rolagem.</span>
            )}
          </div>
        </div>
      )}
    </fieldset>
  );
};
