import React, { useState } from 'react';
import {
  ABILITIES,
  evaluate,
  uid,
  type AbilityKey,
  type CalculationMode,
  type CalculationPreset,
  type CalculationRule
} from '@cheets/core';

export interface PresetTargetOption {
  id: string;
  label: string;
}

export interface PresetAttributeOption {
  key: AbilityKey;
  short: string;
  label: string;
  score: number;
  mod: number | null;
}

interface CalculationPresetsEditorProps {
  presets: CalculationPreset[];
  activePresetId?: string | null;
  targetOptions: PresetTargetOption[];
  attributeOptions?: PresetAttributeOption[];
  usesAttributeMods?: boolean;
  currentCustomRuleLabels?: string[];
  disabled?: boolean;
  canCaptureFromCurrent?: boolean;
  syncToSystem?: boolean;
  syncSystemTitle?: string;
  onToggleSyncToSystem?: (next: boolean) => void;
  onSavePreset: (preset: CalculationPreset) => void | Promise<void>;
  onCaptureCurrent?: (input: { name: string; className?: string; description?: string }) => void | Promise<void>;
  onApplyPreset?: (id: string) => void;
  onDeletePreset: (id: string) => void | Promise<void>;
}

interface DraftRuleRow {
  rowKey: string;
  targetId: string;
  editorMode: 'guided' | 'advanced';
  // Guided fields
  baseInitial: string;
  baseGain: string;
  attrToken: string; // '' | 'FOR' | 'MOD_FOR' | 'CON' | 'MOD_CON' ...
  addAttrOnGain: boolean;
  // Advanced fields
  mode: CalculationMode;
  initial: string;
  gain: string;
  formula: string;
  value: string;
}

function summarizeRule(rule: CalculationRule): string {
  if (rule.mode === 'progression') {
    return `${rule.initial || '0'} (1º) · +${rule.gain || '0'}/nível`;
  }
  if (rule.mode === 'formula') {
    return rule.formula || '—';
  }
  if (rule.mode === 'manual') {
    return String(rule.value ?? 0);
  }
  return 'Padrão';
}

function composeGuidedFormula(baseText: string, attrToken: string): string {
  const num = Number(baseText);
  const base = Number.isFinite(num) ? String(num) : '0';
  if (!attrToken) return base;
  if (base === '0') return attrToken;
  return `${base} + ${attrToken}`;
}

function parseGuidedFromRule(rule: CalculationRule): {
  canGuide: boolean;
  baseInitial: string;
  baseGain: string;
  attrToken: string;
  addAttrOnGain: boolean;
} {
  if (rule.mode !== 'progression') {
    return { canGuide: false, baseInitial: '10', baseGain: '6', attrToken: '', addAttrOnGain: true };
  }
  const simpleExpr = /^\s*(\d+(?:\.\d+)?)\s*(?:\+\s*((?:MOD_)?(?:FOR|DES|CON|INT|SAB|CAR)))?\s*$/i;
  const initMatch = (rule.initial || '').match(simpleExpr);
  const gainMatch = (rule.gain || '').match(simpleExpr);
  if (!initMatch || !gainMatch) {
    return { canGuide: false, baseInitial: '10', baseGain: '6', attrToken: '', addAttrOnGain: true };
  }
  const initAttr = (initMatch[2] || '').toUpperCase();
  const gainAttr = (gainMatch[2] || '').toUpperCase();
  if (initAttr && gainAttr && initAttr !== gainAttr) {
    return { canGuide: false, baseInitial: '10', baseGain: '6', attrToken: '', addAttrOnGain: true };
  }
  return {
    canGuide: true,
    baseInitial: initMatch[1] || '0',
    baseGain: gainMatch[1] || '0',
    attrToken: initAttr || gainAttr,
    addAttrOnGain: Boolean(gainAttr)
  };
}

function toDraftRows(rules: Record<string, CalculationRule>): DraftRuleRow[] {
  return Object.entries(rules).map(([targetId, rule]) => {
    const parsed = parseGuidedFromRule(rule);
    return {
      rowKey: uid('pr'),
      targetId,
      editorMode: parsed.canGuide ? 'guided' : 'advanced',
      baseInitial: parsed.baseInitial,
      baseGain: parsed.baseGain,
      attrToken: parsed.attrToken,
      addAttrOnGain: parsed.addAttrOnGain,
      mode: rule.mode,
      initial: rule.initial || '10',
      gain: rule.gain || '4',
      formula: rule.formula || 'VALOR_PADRAO',
      value: String(rule.value ?? 10)
    };
  });
}

export const CalculationPresetsEditor: React.FC<CalculationPresetsEditorProps> = ({
  presets,
  activePresetId,
  targetOptions,
  attributeOptions,
  usesAttributeMods = true,
  currentCustomRuleLabels = [],
  disabled = false,
  canCaptureFromCurrent = false,
  syncToSystem = false,
  syncSystemTitle,
  onToggleSyncToSystem,
  onSavePreset,
  onCaptureCurrent,
  onApplyPreset,
  onDeletePreset
}) => {
  const [captureName, setCaptureName] = useState('');
  const [captureClass, setCaptureClass] = useState('');
  const [editing, setEditing] = useState<boolean>(false);
  const [draftId, setDraftId] = useState<string>('');
  const [draftName, setDraftName] = useState('');
  const [draftClass, setDraftClass] = useState('');
  const [draftDesc, setDraftDesc] = useState('');
  const [draftRows, setDraftRows] = useState<DraftRuleRow[]>([]);
  const [localError, setLocalError] = useState('');

  const resolvedAttrs: PresetAttributeOption[] =
    attributeOptions ||
    ABILITIES.map(a => ({
      key: a.key,
      short: a.short,
      label: a.label,
      score: usesAttributeMods ? 14 : 2,
      mod: usesAttributeMods ? 2 : null
    }));

  const defaultAttrToken = usesAttributeMods ? 'MOD_CON' : 'CON';

  const attrTokenChoices: Array<{ token: string; label: string }> = [
    { token: '', label: 'Nenhum atributo' },
    ...resolvedAttrs.flatMap(a =>
      usesAttributeMods
        ? [
            { token: `MOD_${a.short}`, label: `${a.label} (modificador)` },
            { token: a.short, label: `${a.label} (valor bruto)` }
          ]
        : [{ token: a.short, label: `${a.label} (valor)` }]
    )
  ];

  const labelForTarget = (id: string, fallbackNames?: Record<string, string>) =>
    targetOptions.find(opt => opt.id === id)?.label || fallbackNames?.[id] || id;

  const previewRowValues = (row: DraftRuleRow): string | null => {
    const vars: Record<string, number> = { NIVEL: 1, NIVEL_FINAL: 1, NIVEL_AVALIADO: 1, NIVEL_BRUTO: 1 };
    for (const a of resolvedAttrs) {
      vars[a.short] = a.score;
      vars[`MOD_${a.short}`] = a.mod ?? 0;
    }
    try {
      if (row.editorMode === 'guided') {
        const initExpr = composeGuidedFormula(row.baseInitial, row.attrToken);
        const gainExpr = composeGuidedFormula(row.baseGain, row.addAttrOnGain ? row.attrToken : '');
        const lvl1 = Math.floor(evaluate(initExpr, vars));
        const gain = Math.floor(evaluate(gainExpr, vars));
        const lvl5 = lvl1 + 4 * gain;
        return `Fórmula: ${initExpr} no 1º nível, +${gainExpr} por nível → Nv. 1 = ${lvl1} · Nv. 5 = ${lvl5}`;
      }
      if (row.mode === 'progression') {
        const lvl1 = Math.floor(evaluate(row.initial, vars));
        const gain = Math.floor(evaluate(row.gain, vars));
        return `Prévia: Nv. 1 = ${lvl1} · Nv. 5 = ${lvl1 + 4 * gain}`;
      }
      if (row.mode === 'formula') {
        const val = evaluate(row.formula, vars);
        return `Prévia atual = ${val}`;
      }
      return null;
    } catch {
      return null;
    }
  };

  const startNewPreset = () => {
    const hpOption = targetOptions.find(opt => opt.id === 'resource:hp');
    const firstTarget = hpOption?.id || targetOptions[0]?.id || 'resource:hp';
    const isHp = firstTarget === 'resource:hp';
    const initialAttr = isHp ? defaultAttrToken : '';
    setDraftId(uid('preset'));
    setDraftName('');
    setDraftClass('');
    setDraftDesc('');
    setDraftRows([
      {
        rowKey: uid('pr'),
        targetId: firstTarget,
        editorMode: 'guided',
        baseInitial: isHp ? (usesAttributeMods ? '10' : '20') : '10',
        baseGain: isHp ? (usesAttributeMods ? '6' : '4') : '4',
        attrToken: initialAttr,
        addAttrOnGain: isHp,
        mode: 'progression',
        initial: isHp ? (usesAttributeMods ? '10 + MOD_CON' : '20 + CON') : '10',
        gain: isHp ? (usesAttributeMods ? '6 + MOD_CON' : '4 + CON') : '4',
        formula: 'VALOR_PADRAO',
        value: '10'
      }
    ]);
    setLocalError('');
    setEditing(true);
  };

  const startEditPreset = (preset: CalculationPreset) => {
    setDraftId(preset.id);
    setDraftName(preset.name);
    setDraftClass(preset.className || '');
    setDraftDesc(preset.description || '');
    const rows = toDraftRows(preset.rules);
    setDraftRows(
      rows.length > 0
        ? rows
        : [
            {
              rowKey: uid('pr'),
              targetId: targetOptions.find(opt => opt.id === 'resource:hp')?.id || targetOptions[0]?.id || 'resource:hp',
              editorMode: 'guided',
              baseInitial: '10',
              baseGain: '6',
              attrToken: defaultAttrToken,
              addAttrOnGain: true,
              mode: 'progression',
              initial: preset.vitality?.firstLevelFormula || '10',
              gain: preset.vitality?.laterLevelFormula || '6',
              formula: 'VALOR_PADRAO',
              value: '10'
            }
          ]
    );
    setLocalError('');
    setEditing(true);
  };

  const handleSaveManual = async () => {
    setLocalError('');
    if (!draftName.trim()) {
      setLocalError('Informe um nome para o preset (ex.: Guerreiro, Mago, Combatente).');
      return;
    }
    if (draftRows.length === 0) {
      setLocalError('Adicione pelo menos um cálculo ao preset.');
      return;
    }
    const rules: Record<string, CalculationRule> = {};
    const targetNames: Record<string, string> = {};
    for (const row of draftRows) {
      if (!row.targetId) continue;
      targetNames[row.targetId] = labelForTarget(row.targetId);

      if (row.editorMode === 'guided') {
        const initExpr = composeGuidedFormula(row.baseInitial, row.attrToken);
        const gainExpr = composeGuidedFormula(row.baseGain, row.addAttrOnGain ? row.attrToken : '');
        rules[row.targetId] = {
          mode: 'progression',
          initial: initExpr,
          gain: gainExpr,
          policy: 'current',
          bonuses: []
        };
      } else if (row.mode === 'default') {
        rules[row.targetId] = { mode: 'default' };
      } else if (row.mode === 'progression') {
        if (!row.initial.trim() || !row.gain.trim()) {
          setLocalError(`Preencha as fórmulas de 1º nível e ganho por nível em ${labelForTarget(row.targetId)}.`);
          return;
        }
        rules[row.targetId] = {
          mode: 'progression',
          initial: row.initial.trim(),
          gain: row.gain.trim(),
          policy: 'current',
          bonuses: []
        };
      } else if (row.mode === 'formula') {
        if (!row.formula.trim()) {
          setLocalError(`Informe uma fórmula válida em ${labelForTarget(row.targetId)}.`);
          return;
        }
        rules[row.targetId] = {
          mode: 'formula',
          formula: row.formula.trim()
        };
      } else {
        const numeric = Number(row.value);
        if (!Number.isFinite(numeric)) {
          setLocalError(`Informe um valor numérico válido em ${labelForTarget(row.targetId)}.`);
          return;
        }
        rules[row.targetId] = {
          mode: 'manual',
          value: numeric
        };
      }
    }

    try {
      await onSavePreset({
        id: draftId || uid('preset'),
        name: draftName.trim(),
        className: draftClass.trim() || draftName.trim(),
        ...(draftDesc.trim() ? { description: draftDesc.trim() } : {}),
        rules,
        targetNames
      });
      setEditing(false);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Erro ao salvar preset.');
    }
  };

  const addDraftRow = () => {
    const used = new Set(draftRows.map(r => r.targetId));
    const nextTarget =
      targetOptions.find(opt => !used.has(opt.id))?.id || targetOptions[0]?.id || 'resource:hp';
    setDraftRows(prev => [
      ...prev,
      {
        rowKey: uid('pr'),
        targetId: nextTarget,
        editorMode: 'guided',
        baseInitial: '10',
        baseGain: '4',
        attrToken: '',
        addAttrOnGain: false,
        mode: 'progression',
        initial: '10',
        gain: '4',
        formula: 'VALOR_PADRAO',
        value: '10'
      }
    ]);
  };

  return (
    <div className="presets-editor">
      <div className="presets-howto">
        <span>
          <strong>Como usar:</strong> 1) Crie um preset de classe (ex.: <em>Guerreiro</em>) definindo quanto ganha de Vida, Mana, Sanidade etc.
          {' '}2) Ele fica disponível em <strong>todas as fichas</strong> deste sistema.
          {' '}3) Em qualquer ficha, escolha o preset no painel de <strong>Recursos</strong> e clique em <strong>Aplicar</strong>.
        </span>
      </div>

      {syncSystemTitle && onToggleSyncToSystem && (
        <label className="component-checkbox presets-sync-toggle">
          <input
            type="checkbox"
            checked={syncToSystem}
            disabled={disabled}
            onChange={e => onToggleSyncToSystem(e.target.checked)}
          />
          Sincronizar presets automaticamente com o sistema <strong>{syncSystemTitle}</strong> (aparece em todas as fichas desse sistema)
        </label>
      )}

      <div className="presets-list-head">
        <strong>Presets de classe ({presets.length})</strong>
        <button
          type="button"
          className="btn btn--primary btn--sm"
          data-preset-new=""
          disabled={disabled}
          onClick={startNewPreset}
        >
          + Novo preset de classe
        </button>
      </div>

      {editing && (
        <div className="preset-form-box">
          <h4>{presets.some(p => p.id === draftId) ? `Editar preset: ${draftName}` : 'Criar preset de classe'}</h4>
          <div className="roll-auto-rule__row">
            <label>
              Nome do preset / classe
              <input
                type="text"
                maxLength={120}
                placeholder="Ex.: Guerreiro, Mago, Combatente"
                value={draftName}
                onChange={e => setDraftName(e.target.value)}
              />
            </label>
            <label>
              Texto preenchido em &ldquo;Classe&rdquo; (opcional)
              <input
                type="text"
                maxLength={120}
                placeholder="Igual ao nome se vazio"
                value={draftClass}
                onChange={e => setDraftClass(e.target.value)}
              />
            </label>
            <label>
              Resumo (opcional)
              <input
                type="text"
                maxLength={300}
                placeholder="Ex.: PV alto por nível"
                value={draftDesc}
                onChange={e => setDraftDesc(e.target.value)}
              />
            </label>
          </div>

          <div className="preset-form-rows">
            {draftRows.map((row, idx) => {
              const rowPreview = previewRowValues(row);
              return (
                <div className="roll-auto-rule" key={row.rowKey}>
                  <div className="roll-auto-rule__row">
                    <label>
                      Recurso / componente
                      <select
                        value={row.targetId}
                        onChange={e =>
                          setDraftRows(prev =>
                            prev.map((r, i) => (i === idx ? { ...r, targetId: e.target.value } : r))
                          )
                        }
                      >
                        {targetOptions.map(opt => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Modo de edição
                      <select
                        value={row.editorMode}
                        onChange={e => {
                          const nextEditorMode = e.target.value as 'guided' | 'advanced';
                          setDraftRows(prev =>
                            prev.map((r, i) => {
                              if (i !== idx) return r;
                              if (nextEditorMode === 'advanced') {
                                return {
                                  ...r,
                                  editorMode: 'advanced',
                                  mode: 'progression',
                                  initial: composeGuidedFormula(r.baseInitial, r.attrToken),
                                  gain: composeGuidedFormula(r.baseGain, r.addAttrOnGain ? r.attrToken : '')
                                };
                              }
                              return { ...r, editorMode: 'guided' };
                            })
                          );
                        }}
                      >
                        <option value="guided">Guiado (simples)</option>
                        <option value="advanced">Fórmula livre</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      disabled={draftRows.length <= 1}
                      onClick={() => setDraftRows(prev => prev.filter((_, i) => i !== idx))}
                    >
                      Remover
                    </button>
                  </div>

                  {row.editorMode === 'guided' ? (
                    <>
                      <div className="roll-auto-rule__row">
                        <label>
                          Valor base no 1º nível
                          <input
                            type="number"
                            step="any"
                            value={row.baseInitial}
                            onChange={e =>
                              setDraftRows(prev =>
                                prev.map((r, i) => (i === idx ? { ...r, baseInitial: e.target.value } : r))
                              )
                            }
                          />
                        </label>
                        <label>
                          Ganho base por nível seguinte
                          <input
                            type="number"
                            step="any"
                            value={row.baseGain}
                            onChange={e =>
                              setDraftRows(prev =>
                                prev.map((r, i) => (i === idx ? { ...r, baseGain: e.target.value } : r))
                              )
                            }
                          />
                        </label>
                        <label>
                          Somar atributo
                          <select
                            value={row.attrToken}
                            onChange={e =>
                              setDraftRows(prev =>
                                prev.map((r, i) => (i === idx ? { ...r, attrToken: e.target.value } : r))
                              )
                            }
                          >
                            {attrTokenChoices.map(opt => (
                              <option key={opt.token || 'none'} value={opt.token}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      {row.attrToken && (
                        <label className="component-checkbox">
                          <input
                            type="checkbox"
                            checked={row.addAttrOnGain}
                            onChange={e =>
                              setDraftRows(prev =>
                                prev.map((r, i) => (i === idx ? { ...r, addAttrOnGain: e.target.checked } : r))
                              )
                            }
                          />
                          Somar esse atributo também a cada novo nível
                        </label>
                      )}
                    </>
                  ) : (
                    <div className="roll-auto-rule__row">
                      <label>
                        Tipo
                        <select
                          value={row.mode}
                          onChange={e =>
                            setDraftRows(prev =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, mode: e.target.value as CalculationMode } : r
                              )
                            )
                          }
                        >
                          <option value="progression">Progressão por nível</option>
                          <option value="formula">Fórmula direta</option>
                          <option value="manual">Valor fixo</option>
                          <option value="default">Padrão (restaurar cálculo padrão)</option>
                        </select>
                      </label>

                      {row.mode === 'progression' && (
                        <>
                          <label>
                            1º nível
                            <input
                              type="text"
                              placeholder="Ex.: 20 + CON ou 10 + MOD_CON"
                              value={row.initial}
                              onChange={e =>
                                setDraftRows(prev =>
                                  prev.map((r, i) => (i === idx ? { ...r, initial: e.target.value } : r))
                                )
                              }
                            />
                          </label>
                          <label>
                            Ganho por nível seguinte
                            <input
                              type="text"
                              placeholder="Ex.: 4 + CON ou 6 + MOD_CON"
                              value={row.gain}
                              onChange={e =>
                                setDraftRows(prev =>
                                  prev.map((r, i) => (i === idx ? { ...r, gain: e.target.value } : r))
                                )
                              }
                            />
                          </label>
                        </>
                      )}

                      {row.mode === 'formula' && (
                        <label>
                          Fórmula
                          <input
                            type="text"
                            placeholder="Ex.: 10 + DES + NIVEL"
                            value={row.formula}
                            onChange={e =>
                              setDraftRows(prev =>
                                prev.map((r, i) => (i === idx ? { ...r, formula: e.target.value } : r))
                              )
                            }
                          />
                        </label>
                      )}

                      {row.mode === 'manual' && (
                        <label>
                          Valor fixo
                          <input
                            type="number"
                            step="any"
                            value={row.value}
                            onChange={e =>
                              setDraftRows(prev =>
                                prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r))
                              )
                            }
                          />
                        </label>
                      )}

                      {row.mode === 'default' && (
                        <small className="roll-config-editor__hint">
                          Restaura este componente para o cálculo padrão da ficha ao aplicar o preset.
                        </small>
                      )}
                    </div>
                  )}

                  {rowPreview && <p className="roll-auto-rule__summary">{rowPreview}</p>}
                </div>
              );
            })}
          </div>

          <div className="btn-row">
            <button type="button" className="btn btn--ghost btn--sm" onClick={addDraftRow}>
              + Adicionar outro recurso / cálculo
            </button>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => void handleSaveManual()}
            >
              Salvar preset
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => {
                setEditing(false);
                setLocalError('');
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {presets.length === 0 ? (
        <p className="builder-empty-hint">
          Nenhum preset cadastrado ainda. Clique em <strong>+ Novo preset de classe</strong> acima para criar o primeiro (ex.: Guerreiro, Mago, Combatente).
        </p>
      ) : (
        <div className="presets-grid">
          {presets.map(preset => {
            const isActive = activePresetId === preset.id;
            const ruleEntries = Object.entries(preset.rules || {});
            return (
              <article
                key={preset.id}
                className={`preset-card${isActive ? ' is-active' : ''}`}
                data-preset-id={preset.id}
              >
                <div className="preset-card__head">
                  <div>
                    <strong>{preset.name}</strong>
                    {preset.className && preset.className !== preset.name && (
                      <span className="preset-card__class">Classe: {preset.className}</span>
                    )}
                    {isActive && <span className="preset-card__badge">Ativo nesta ficha</span>}
                  </div>
                  <div className="btn-row">
                    {onApplyPreset && (
                      <button
                        type="button"
                        className="btn btn--primary btn--xs"
                        data-preset-apply={preset.id}
                        disabled={disabled}
                        onClick={() => onApplyPreset(preset.id)}
                      >
                        Aplicar
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn--ghost btn--xs"
                      disabled={disabled}
                      onClick={() => startEditPreset(preset)}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--xs"
                      disabled={disabled}
                      onClick={() => void onDeletePreset(preset.id)}
                    >
                      Excluir
                    </button>
                  </div>
                </div>
                {preset.description && <p className="preset-card__desc">{preset.description}</p>}
                <div className="preset-card__rules">
                  {ruleEntries.map(([targetId, rule]) => (
                    <span key={targetId} className="preset-rule-chip">
                      <b>{labelForTarget(targetId, preset.targetNames)}:</b> <code>{summarizeRule(rule)}</code>
                    </span>
                  ))}
                  {preset.vitality && !preset.rules['resource:hp'] && (
                    <span className="preset-rule-chip">
                      <b>Vitalidade:</b>{' '}
                      <code>
                        {preset.vitality.hitDie || 'd8'} · {preset.vitality.firstLevelFormula || 'padrão'} /{' '}
                        {preset.vitality.laterLevelFormula || 'padrão'}
                      </code>
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {canCaptureFromCurrent && onCaptureCurrent && currentCustomRuleLabels.length > 0 && (
        <div className="presets-capture-box">
          <strong>Ou capturar os cálculos já personalizados nesta ficha</strong>
          <small className="roll-config-editor__hint">
            Cálculos detectados nesta ficha: {currentCustomRuleLabels.join(', ')}.
          </small>
          <div className="presets-capture-row">
            <input
              type="text"
              data-preset-capture-name=""
              maxLength={120}
              placeholder="Nome do preset (ex.: Guerreiro)"
              disabled={disabled}
              value={captureName}
              onChange={e => setCaptureName(e.target.value)}
            />
            <input
              type="text"
              data-preset-capture-class=""
              maxLength={120}
              placeholder="Classe vinculada (opcional)"
              disabled={disabled}
              value={captureClass}
              onChange={e => setCaptureClass(e.target.value)}
            />
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              data-preset-capture-save=""
              disabled={disabled || !captureName.trim()}
              onClick={() => {
                setLocalError('');
                void Promise.resolve(
                  onCaptureCurrent({
                    name: captureName.trim(),
                    className: captureClass.trim() || captureName.trim()
                  })
                )
                  .then(() => {
                    setCaptureName('');
                    setCaptureClass('');
                  })
                  .catch(err => {
                    setLocalError(err instanceof Error ? err.message : 'Não foi possível capturar o preset.');
                  });
              }}
            >
              Capturar cálculos atuais
            </button>
          </div>
        </div>
      )}

      {localError && (
        <p className="rule-errors" role="alert">
          {localError}
        </p>
      )}
    </div>
  );
};
