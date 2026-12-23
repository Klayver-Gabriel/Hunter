import React from 'react';
import {
  ABILITIES,
  DICE_LIMITS,
  displayName,
  evaluateAutoDiceQuantity,
  isComponentHidden,
  resolveLevelingConfig,
  resolveTargetRollPlan,
  uid,
  validateDiceExpression,
  type AbilityKey,
  type AutoDiceOperator,
  type AutoDiceRule,
  type AutoDiceSource,
  type Character,
  type DicePoolSelection,
  type RollConfig,
  type SheetAppearance,
  type ZeroDiceRule
} from '@cheets/core';
import { CriticalRuleEditor } from './CriticalRuleEditor.js';

interface RollConfigEditorProps {
  character: Character;
  appearance?: SheetAppearance;
  targetId: string;
  targetLabel: string;
  value: RollConfig;
  onChange: (next: RollConfig) => void;
  disabled?: boolean;
}

const OPERATOR_LABELS: Record<AutoDiceOperator, string> = {
  direct: 'Usar valor direto',
  add: 'Somar valor',
  multiply: 'Multiplicar por',
  divide_floor: 'Dividir por (arredondado p/ baixo)'
};

const SELECTION_LABELS: Record<DicePoolSelection, string> = {
  sum: 'Somar todos os dados',
  keep_highest: 'Pegar apenas o maior dado (ex.: Ordem / Vantagem)',
  keep_lowest: 'Pegar apenas o menor dado (Desvantagem)'
};

export const RollConfigEditor: React.FC<RollConfigEditorProps> = ({
  character,
  appearance,
  targetId,
  targetLabel,
  value,
  onChange,
  disabled = false
}) => {
  const isSkill = targetId.startsWith('skill:');
  const leveling = resolveLevelingConfig(character.calculations.leveling);
  const levelLabel = displayName(character, appearance, 'field:info.level', leveling.label);
  const profLabel = displayName(character, appearance, 'indicator:proficiency', 'Bônus de proficiência');
  const hideLevel = isComponentHidden(character, appearance, 'field:info.level');
  const hideProf = isComponentHidden(character, appearance, 'indicator:proficiency');
  const hideAttrMod = character.calculations.attributeModifier?.mode === 'none';

  const sourceLabels: Record<AutoDiceSource, string> = {
    attribute_score: 'Pontuação de atributo',
    attribute_mod: 'Modificador de atributo',
    skill_stage_index: 'Estágio de treinamento da perícia',
    level: `${levelLabel} do personagem`,
    proficiency: profLabel
  };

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
  const plan = resolveTargetRollPlan(previewCharacter, targetId, targetLabel, appearance);

  const autoRules = value.autoRules || [];
  const selection: DicePoolSelection = value.selection ?? 'sum';
  const zeroRule: ZeroDiceRule = value.zeroRule || {
    enabled: false,
    count: 2,
    sides: 20,
    selection: 'keep_lowest',
    extraPerNegative: true
  };

  const updateZeroRule = (patch: Partial<ZeroDiceRule>) => {
    const next: ZeroDiceRule = { ...zeroRule, ...patch };
    onChange({
      ...value,
      zeroRule: next.enabled ? next : undefined
    });
  };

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

          <label className="roll-config-editor__field">
            Seleção dos dados rolados
            <select
              data-roll-selection=""
              value={selection}
              onChange={e => {
                const nextSelection = e.target.value as DicePoolSelection;
                onChange({
                  ...value,
                  selection: nextSelection === 'sum' ? undefined : nextSelection
                });
              }}
            >
              {(Object.entries(SELECTION_LABELS) as Array<[DicePoolSelection, string]>).map(
                ([sel, text]) => (
                  <option key={sel} value={sel}>
                    {text}
                  </option>
                )
              )}
            </select>
          </label>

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
              const evalPreview = evaluateAutoDiceQuantity(previewCharacter, targetId, rule, appearance);
              const visibleSources = (Object.entries(sourceLabels) as Array<[AutoDiceSource, string]>).filter(
                ([src]) => {
                  if (src === rule.source) return true;
                  if (src === 'level' && hideLevel) return false;
                  if (src === 'proficiency' && hideProf) return false;
                  if (src === 'attribute_mod' && hideAttrMod) return false;
                  return true;
                }
              );
              const visibleAbilities = ABILITIES.filter(
                a => a.key === rule.attributeKey || !isComponentHidden(character, appearance, `attribute:${a.key}`)
              );
              return (
                <div className="roll-auto-rule" key={rule.id} data-auto-rule-id={rule.id}>
                  <div className="roll-auto-rule__row">
                    <label>
                      Variável
                      <select
                        value={rule.source}
                        onChange={e => updateRule(index, { source: e.target.value as AutoDiceSource })}
                      >
                        {visibleSources.map(([src, text]) => (
                          <option
                            key={src}
                            value={src}
                            disabled={src === 'skill_stage_index' && !isSkill}
                          >
                            {text}
                          </option>
                        ))}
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
                          {visibleAbilities.map(a => (
                            <option key={a.key} value={a.key}>
                              {displayName(character, appearance, `attribute:${a.key}`, a.label)}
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

            {autoRules.length > 0 && (
              <div className="roll-zero-rule">
                <label className="component-checkbox">
                  <input
                    type="checkbox"
                    data-roll-zero-enabled=""
                    checked={zeroRule.enabled}
                    onChange={e => updateZeroRule({ enabled: e.target.checked })}
                  />
                  Regra especial quando a quantidade automática for ≤ 0 (ex.: atributo 0 → rolar 2d20 e pegar o menor)
                </label>

                {zeroRule.enabled && (
                  <div className="roll-zero-rule__controls">
                    <div className="roll-auto-rule__row roll-auto-rule__row--dice">
                      <label>
                        Dados
                        <input
                          type="number"
                          min={1}
                          max={DICE_LIMITS.maxDicePerTerm}
                          step={1}
                          value={zeroRule.count}
                          onChange={e => updateZeroRule({ count: Math.max(1, Number(e.target.value) || 2) })}
                        />
                      </label>
                      <label>
                        Faces (dN)
                        <input
                          type="number"
                          min={DICE_LIMITS.minSides}
                          max={DICE_LIMITS.maxSides}
                          step={1}
                          value={zeroRule.sides}
                          onChange={e =>
                            updateZeroRule({
                              sides: Math.max(DICE_LIMITS.minSides, Number(e.target.value) || 20)
                            })
                          }
                        />
                      </label>
                      <label>
                        Seleção
                        <select
                          value={zeroRule.selection}
                          onChange={e =>
                            updateZeroRule({ selection: e.target.value as DicePoolSelection })
                          }
                        >
                          <option value="keep_lowest">Pegar o menor</option>
                          <option value="keep_highest">Pegar o maior</option>
                          <option value="sum">Somar todos</option>
                        </select>
                      </label>
                    </div>
                    <label className="component-checkbox">
                      <input
                        type="checkbox"
                        checked={Boolean(zeroRule.extraPerNegative)}
                        onChange={e => updateZeroRule({ extraPerNegative: e.target.checked })}
                      />
                      Adicionar +1 dado por ponto abaixo de 0 (ex.: atributo -1 → {zeroRule.count + 1}d{zeroRule.sides})
                    </label>
                  </div>
                )}
              </div>
            )}
          </div>

          <CriticalRuleEditor
            compact
            title="Condição de crítico desta rolagem (opcional)"
            value={value.criticalRule}
            onChange={next => onChange({ ...value, criticalRule: next })}
            disabled={disabled}
          />

          <div className="roll-config-preview" role="status">
            {plan.error ? (
              <span className="rule-errors">{plan.error}</span>
            ) : plan.canRoll ? (
              <span>
                Fórmula atual: <code>{plan.formula}</code>
                {plan.zeroRuleApplied && <> · regra para valor ≤ 0 ativa</>}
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
