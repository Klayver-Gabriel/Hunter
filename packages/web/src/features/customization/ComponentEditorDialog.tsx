import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ABILITIES,
  calculateCharacter,
  currentResourceId,
  displayName,
  findCalculableComponent,
  getCalculableComponents,
  isComponentHidden,
  isRollableTarget,
  previewComponentConfiguration,
  referenceFor,
  resolveLevelingConfig,
  type CalculationMode,
  type CalculationRule,
  type ComponentConfigurationPatch,
  type ComponentFieldMeta,
  type ProgressionPolicy,
  type RollConfig
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { RollConfigEditor } from './RollConfigEditor.js';

export const ComponentEditorDialog: React.FC = () => {
  const { componentEditor, closeComponentEditor, document: doc, store } = useApp();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const focusedFormulaRef = useRef<'formula' | 'initial' | 'gain' | string>('formula');

  const [name, setName] = useState('');
  const [mode, setMode] = useState<CalculationMode>('default');
  const [manualValue, setManualValue] = useState('0');
  const [formula, setFormula] = useState('VALOR_PADRAO');
  const [nonNegative, setNonNegative] = useState(false);
  const [initialFormula, setInitialFormula] = useState('10 + MOD_CON');
  const [gainFormula, setGainFormula] = useState('5 + MOD_CON');
  const [policy, setPolicy] = useState<ProgressionPolicy>('current');
  const [bonusesText, setBonusesText] = useState('');
  const [minVal, setMinVal] = useState('');
  const [maxVal, setMaxVal] = useState('');
  const [params, setParams] = useState<Record<string, string | boolean>>({});
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [selectedVar, setSelectedVar] = useState('VALOR_PADRAO');
  const [rollConfig, setRollConfig] = useState<RollConfig>({
    enabled: false,
    expression: '1d20',
    includeTargetModifier: true,
    autoRules: []
  });
  const [submitError, setSubmitError] = useState('');

  const resolvedComponent = useMemo(() => {
    if (!componentEditor) return null;
    try {
      const working = componentEditor.createCharacteristic ? structuredClone(doc) : doc;
      if (componentEditor.createCharacteristic) {
        working.character.calculations.characteristics.push({
          id: componentEditor.createCharacteristic.id,
          name: 'Nova característica',
          base: 0
        });
      }
      return {
        working,
        component: findCalculableComponent(working, componentEditor.componentId)
      };
    } catch {
      return null;
    }
  }, [componentEditor, doc]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!componentEditor || !resolvedComponent) {
      if (dialog.open) dialog.close();
      return;
    }
    const { working, component } = resolvedComponent;
    const rule = component.calculation;
    const calc = calculateCharacter(working.character);
    const currentName = displayName(
      working.character,
      working.sheetAppearance,
      componentEditor.componentId,
      component.name
    );

    setName(currentName);
    setMode(rule.mode);
    setManualValue(String(calc.baseValues[component.id] ?? 0));
    setFormula(rule.formula || 'VALOR_PADRAO');
    setNonNegative(component.nonNegative);
    setInitialFormula(rule.initial || '10 + MOD_CON');
    setGainFormula(rule.gain || '5 + MOD_CON');
    setPolicy(rule.policy || 'current');
    setBonusesText((rule.bonuses || []).map(b => `${b.level} | ${b.formula}`).join('\n'));
    setMinVal(rule.min == null ? '' : String(rule.min));
    setMaxVal(rule.max == null ? '' : String(rule.max));
    const nextParams: Record<string, string | boolean> = {};
    for (const f of component.fields) {
      const raw = component.parameters[f.key];
      nextParams[f.key] = f.type === 'checkbox' ? Boolean(raw) : raw == null ? '' : String(raw);
    }
    setParams(nextParams);
    const existingRoll = working.character.calculations.rolls?.[component.id];
    setRollConfig(
      existingRoll
        ? structuredClone(existingRoll)
        : { enabled: false, expression: '1d20', includeTargetModifier: true, autoRules: [] }
    );
    setAdvancedOpen(rule.mode === 'progression');
    setSubmitError('');
    focusedFormulaRef.current = 'formula';

    if (!dialog.open) {
      dialog.showModal();
      requestAnimationFrame(() => nameInputRef.current?.focus());
    }
  }, [componentEditor, resolvedComponent]);

  const variables = useMemo(() => {
    if (!resolvedComponent) return [] as Array<[string, string]>;
    const { working, component } = resolvedComponent;
    const ch = working.character;
    const app = working.sheetAppearance;
    const hidden = (id: string) => isComponentHidden(ch, app, id);
    const leveling = resolveLevelingConfig(ch.calculations.leveling);
    const levelLabel = displayName(ch, app, 'field:info.level', leveling.label);
    const profLabel = displayName(ch, app, 'indicator:proficiency', 'Proficiência');
    const dtLabel = displayName(ch, app, 'metric:dt', 'DT de magias');
    const hideAttrMods = ch.calculations.attributeModifier?.mode === 'none';

    const result: Array<[string, string]> = [
      ['VALOR_PADRAO', 'Cálculo padrão deste componente']
    ];
    if (!hidden('field:info.level')) {
      result.push(
        ['NIVEL', `${levelLabel} (efetivo)`],
        ['NIVEL_FINAL', `${levelLabel} final`],
        ['NIVEL_AVALIADO', `${levelLabel} avaliado na progressão`],
        ['NIVEL_BRUTO', `${levelLabel} (valor bruto)`]
      );
    }
    if (!hidden('indicator:proficiency')) {
      result.push(['PROFICIENCIA', profLabel]);
    }
    if (!hidden('spellcasting')) {
      if (!hideAttrMods) result.push(['MOD_CONJURACAO', `Modificador de conjuração (${dtLabel})`]);
      result.push(['BONUS_DT', `Bônus global (${dtLabel})`]);
    }
    for (const a of ABILITIES) {
      if (hidden(`attribute:${a.key}`)) continue;
      const n = displayName(ch, app, `attribute:${a.key}`, a.label);
      result.push([a.short, `${n}: valor`]);
      if (!hideAttrMods) {
        result.push([`MOD_${a.short}`, `${n}: modificador`]);
      }
    }
    for (const c of getCalculableComponents(working)) {
      if (c.hidden) continue;
      if (c.id !== component.id) {
        result.push([referenceFor(c.id), `${c.name}${c.kind === 'resource' ? ': máximo' : ''}`]);
      }
      if (c.kind === 'resource' && c.id !== component.id) {
        result.push([referenceFor(currentResourceId(c.id)), `${c.name}: atual`]);
      }
    }
    if (component.id.startsWith('spell:')) {
      result.push(['CIRCULO', 'Círculo da magia'], ['BONUS_MAGIA', 'Bônus da magia']);
    }
    return result;
  }, [resolvedComponent]);

  const allVariableLabels = useMemo(() => {
    const map = new Map<string, string>(variables);
    if (!resolvedComponent) return map;
    const { working } = resolvedComponent;
    const ch = working.character;
    const app = working.sheetAppearance;
    const leveling = resolveLevelingConfig(ch.calculations.leveling);
    const levelLabel = displayName(ch, app, 'field:info.level', leveling.label);
    map.set('NIVEL', levelLabel);
    map.set('NIVEL_FINAL', `${levelLabel} final`);
    map.set('NIVEL_AVALIADO', `${levelLabel} avaliado`);
    map.set('NIVEL_BRUTO', `${levelLabel} bruto`);
    map.set('PROFICIENCIA', displayName(ch, app, 'indicator:proficiency', 'Proficiência'));
    for (const a of ABILITIES) {
      const n = displayName(ch, app, `attribute:${a.key}`, a.label);
      map.set(a.short, n);
      map.set(`MOD_${a.short}`, `Mod. ${n}`);
    }
    for (const c of getCalculableComponents(working)) {
      map.set(referenceFor(c.id), `${c.name}${c.kind === 'resource' ? ' (máx.)' : ''}`);
      if (c.kind === 'resource') {
        map.set(referenceFor(currentResourceId(c.id)), `${c.name} (atual)`);
      }
    }
    return map;
  }, [variables, resolvedComponent]);

  const preview = useMemo(() => {
    if (!componentEditor || !resolvedComponent) {
      return { valid: false, error: '', previewText: '', detailsText: '', patch: null as ComponentConfigurationPatch | null };
    }
    const { component } = resolvedComponent;
    try {
      const rule: CalculationRule = { mode };
      if (mode === 'formula') rule.formula = formula;
      if (mode === 'progression') {
        rule.initial = initialFormula;
        rule.gain = gainFormula;
        rule.policy = policy;
        rule.bonuses = bonusesText.trim()
          ? bonusesText
              .trim()
              .split('\n')
              .map(line => {
                const [lvl, ...expr] = line.split('|');
                return { level: Number(lvl), formula: expr.join('|').trim() };
              })
          : [];
      }
      if (minVal !== '') rule.min = Number(minVal);
      if (maxVal !== '') rule.max = Number(maxVal);
      if (mode === 'manual' && (manualValue === '' || !Number.isFinite(Number(manualValue)))) {
        throw new Error('Informe um valor manual válido.');
      }

      const patch: ComponentConfigurationPatch = {
        componentId: componentEditor.componentId,
        ...(componentEditor.createCharacteristic ? { createCharacteristic: componentEditor.createCharacteristic } : {}),
        name,
        rule,
        value: Number(manualValue),
        nonNegative,
        parameters: Object.fromEntries(
          component.fields.map(f => [
            f.key,
            f.type === 'checkbox' ? Boolean(params[f.key]) : String(params[f.key] ?? '')
          ])
        ),
        ...(isRollableTarget(componentEditor.componentId)
          ? { roll: rollConfig.enabled ? rollConfig : null }
          : {})
      };

      const { result } = previewComponentConfiguration(doc, patch);
      const detailsText = `Base: ${result.baseValues[component.id] ?? '—'}\n${(result.details[component.id] || [])
        .map(
          p =>
            `${p.label}: ${p.value}\n${Object.entries(p.variables || {})
              .map(([k, v]) => {
                const friendly = allVariableLabels.get(k);
                return friendly ? `${friendly} = ${v}` : `${k} = ${v}`;
              })
              .join('\n')}`
        )
        .join('\n')}`;

      return {
        valid: true,
        error: '',
        previewText: `Resultado: ${result.values[component.id] ?? 'sem DT'}`,
        detailsText,
        patch
      };
    } catch (error) {
      return {
        valid: false,
        error: error instanceof Error ? error.message : String(error),
        previewText: 'Corrija os campos para calcular.',
        detailsText: '',
        patch: null
      };
    }
  }, [
    componentEditor,
    resolvedComponent,
    doc,
    name,
    mode,
    manualValue,
    formula,
    nonNegative,
    rollConfig,
    initialFormula,
    gainFormula,
    policy,
    bonusesText,
    minVal,
    maxVal,
    params,
    allVariableLabels
  ]);

  const handleInsertVariable = () => {
    const target = focusedFormulaRef.current;
    if (target === 'formula') setFormula(prev => prev + selectedVar);
    else if (target === 'initial') setInitialFormula(prev => prev + selectedVar);
    else if (target === 'gain') setGainFormula(prev => prev + selectedVar);
    else if (target.startsWith('param:')) {
      const key = target.slice(6);
      setParams(prev => ({ ...prev, [key]: String(prev[key] ?? '') + selectedVar }));
    }
  };

  const renderParameterField = (field: ComponentFieldMeta) => {
    const paramName = `parameter:${field.key}`;
    const hidden = field.when ? String(params[field.when[0]] ?? '') !== field.when[1] : false;
    const val = params[field.key];

    if (field.type === 'checkbox') {
      return (
        <label key={field.key} className="component-checkbox" hidden={hidden}>
          <input
            name={paramName}
            type="checkbox"
            checked={Boolean(val)}
            onChange={e => {
              const checked = e.target.checked;
              setParams(prev => ({ ...prev, [field.key]: checked }));
            }}
          />
          {field.label}
        </label>
      );
    }

    if (field.type === 'select') {
      return (
        <label key={field.key} hidden={hidden}>
          {field.label}
          <select
            name={paramName}
            value={String(val ?? '')}
            onChange={e => setParams(prev => ({ ...prev, [field.key]: e.target.value }))}
          >
            {(field.options || []).map(o => (
              <option key={String(o.value)} value={String(o.value)}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      );
    }

    return (
      <div key={field.key} hidden={hidden}>
        <label>
          {field.label}
          <input
            name={paramName}
            type={field.type}
            step={field.type === 'number' ? field.step || 'any' : undefined}
            min={field.type === 'number' ? field.min : undefined}
            maxLength={field.type !== 'number' ? 2000 : undefined}
            data-formula={field.formula ? '' : undefined}
            value={String(val ?? '')}
            onFocus={() => {
              if (field.formula) focusedFormulaRef.current = `param:${field.key}`;
            }}
            onChange={e => setParams(prev => ({ ...prev, [field.key]: e.target.value }))}
          />
        </label>
      </div>
    );
  };

  const component = resolvedComponent?.component;

  return (
    <dialog
      ref={dialogRef}
      id="component-editor"
      className="modal rules-dialog component-editor"
      aria-labelledby="component-editor-title"
      onClose={() => {
        const prevId = componentEditor?.componentId;
        closeComponentEditor();
        if (prevId) {
          requestAnimationFrame(() => {
            const origin = document.querySelector<HTMLElement>(
              `[data-calculation-target="${CSS.escape(prevId)}"]`
            );
            if (origin && !origin.closest('[hidden]')) origin.focus({ preventScroll: true });
          });
        }
      }}
    >
      {component && (
        <form
          noValidate
          onSubmit={e => {
            e.preventDefault();
            if (!preview.valid || !preview.patch) return;
            try {
              store.configureComponent(preview.patch);
              closeComponentEditor();
            } catch (error) {
              setSubmitError(error instanceof Error ? error.message : String(error));
            }
          }}
        >
          <h2 id="component-editor-title">Configurar {name}</h2>

          <label>
            Nome
            <input
              ref={nameInputRef}
              name="name"
              maxLength={120}
              required
              value={name}
              onChange={e => setName(e.target.value)}
            />
          </label>

          <label>
            Cálculo
            <select
              name="mode"
              value={mode}
              onChange={e => {
                const next = e.target.value as CalculationMode;
                setMode(next);
                if (next === 'progression') setAdvancedOpen(true);
              }}
            >
              <option value="default">Padrão</option>
              <option value="manual">Manual</option>
              <option value="formula">Fórmula</option>
              <option value="progression">Progressão por nível</option>
            </select>
          </label>

          <p data-modes="default" className="component-help" hidden={mode !== 'default'}>
            Usa o cálculo padrão e os parâmetros deste componente.
          </p>

          <div data-modes="manual" hidden={mode !== 'manual'}>
            <label>
              Valor manual
              <input
                name="value"
                type="number"
                step="any"
                value={manualValue}
                onChange={e => setManualValue(e.target.value)}
              />
            </label>
          </div>

          <div data-modes="formula" hidden={mode !== 'formula'}>
            <label>
              Expressão
              <input
                name="formula"
                data-formula=""
                maxLength={2000}
                value={formula}
                onFocus={() => {
                  focusedFormulaRef.current = 'formula';
                }}
                onChange={e => setFormula(e.target.value)}
              />
            </label>
          </div>

          <label className="component-checkbox">
            <input
              type="checkbox"
              name="nonNegative"
              checked={nonNegative}
              onChange={e => setNonNegative(e.target.checked)}
            />
            Não negativo
          </label>

          {component.kind === 'resource' && (
            <small>
              Desativar permite saldo atual negativo. O máximo permanece maior ou igual a zero.
            </small>
          )}

          {(component.kind === 'skill' || component.kind === 'save') && (
            <div className="component-parameters">{component.fields.map(renderParameterField)}</div>
          )}

          {isRollableTarget(component.id) && (
            <RollConfigEditor
              character={doc.character}
              appearance={doc.sheetAppearance}
              targetId={component.id}
              targetLabel={name || component.name}
              value={rollConfig}
              onChange={setRollConfig}
            />
          )}

          <details
            id="component-advanced"
            open={advancedOpen}
            onToggle={e => setAdvancedOpen((e.currentTarget as HTMLDetailsElement).open)}
          >
            <summary>Opções avançadas</summary>
            <div data-modes="progression" hidden={mode !== 'progression'}>
              <label>
                Fórmula do 1º nível
                <input
                  name="initial"
                  data-formula=""
                  maxLength={2000}
                  value={initialFormula}
                  onFocus={() => {
                    focusedFormulaRef.current = 'initial';
                  }}
                  onChange={e => setInitialFormula(e.target.value)}
                />
              </label>
              <label>
                Ganho por nível seguinte
                <input
                  name="gain"
                  data-formula=""
                  maxLength={2000}
                  value={gainFormula}
                  onFocus={() => {
                    focusedFormulaRef.current = 'gain';
                  }}
                  onChange={e => setGainFormula(e.target.value)}
                />
              </label>
              <label>
                Atualização dos ganhos
                <select
                  name="policy"
                  value={policy}
                  onChange={e => setPolicy(e.target.value as ProgressionPolicy)}
                >
                  <option value="current">Recalcular com os valores atuais</option>
                  <option value="recorded">Registrar ganhos futuros</option>
                </select>
              </label>
              <label>
                Bônus por nível (nível | fórmula)
                <textarea
                  name="bonuses"
                  rows={2}
                  value={bonusesText}
                  onChange={e => setBonusesText(e.target.value)}
                />
              </label>
              <small>
                Ganhos registrados mantêm o histórico. Alterar a progressão estabelece um novo ponto
                inicial no nível atual.
              </small>
            </div>

            <label>
              Limite mínimo
              <input
                name="min"
                type="number"
                step="any"
                value={minVal}
                onChange={e => setMinVal(e.target.value)}
              />
            </label>
            <label>
              Limite máximo
              <input
                name="max"
                type="number"
                step="any"
                value={maxVal}
                onChange={e => setMaxVal(e.target.value)}
              />
            </label>

            {component.kind !== 'skill' && component.kind !== 'save' && (
              <div className="component-parameters">{component.fields.map(renderParameterField)}</div>
            )}

            <pre id="component-details" className="rule-preview">
              {preview.detailsText}
            </pre>
          </details>

          <div
            className="formula-tools"
            data-modes="formula progression"
            hidden={mode !== 'formula' && mode !== 'progression'}
          >
            <label>
              Usar outro valor
              <select
                id="component-variable"
                value={selectedVar}
                onChange={e => setSelectedVar(e.target.value)}
              >
                {variables.map(([val, lbl]) => (
                  <option key={val} value={val}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              id="component-insert"
              onClick={handleInsertVariable}
            >
              Inserir
            </button>
          </div>
          <small
            data-modes="formula progression"
            hidden={mode !== 'formula' && mode !== 'progression'}
          >
            Use +, −, *, /, floor, ceil, round, abs, min e max. VALOR_PADRAO permite ajustar a regra
            original.
          </small>

          <p id="component-error" className="rule-errors" role="alert">
            {submitError || preview.error}
          </p>
          <output id="component-preview" className="rule-preview" aria-live="polite">
            {preview.previewText}
          </output>

          <div className="modal__footer">
            <button
              type="button"
              className="btn btn--ghost"
              id="component-cancel"
              onClick={closeComponentEditor}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              id="component-save"
              disabled={!preview.valid}
            >
              Salvar
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
};
