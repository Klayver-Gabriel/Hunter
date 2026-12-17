import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ABILITIES,
  DEFAULT_DT,
  applyCommand,
  calculateCharacter,
  displayName,
  isComponentHidden,
  referenceFor,
  resolveLevelingConfig,
  targetIds
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';

export const RulesDialog: React.FC = () => {
  const { rulesDialog, closeRulesDialog, document: doc, store } = useApp();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const formulaInputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [selectedVar, setSelectedVar] = useState('NIVEL');

  // Spell state
  const [spellTitle, setSpellTitle] = useState('');
  const [spellLevel, setSpellLevel] = useState('');
  const [spellCircle, setSpellCircle] = useState('');
  const [spellSchool, setSpellSchool] = useState('');
  const [spellDesc, setSpellDesc] = useState('');
  const [spellMode, setSpellMode] = useState<'global' | 'formula' | 'fixed' | 'none'>('global');
  const [spellFormula, setSpellFormula] = useState(`${DEFAULT_DT} + CIRCULO + BONUS_MAGIA`);
  const [spellFixed, setSpellFixed] = useState('10');
  const [spellBonus, setSpellBonus] = useState('0');
  const [spellResistance, setSpellResistance] = useState('');

  // Effect state
  const [effName, setEffName] = useState('');
  const [effKind, setEffKind] = useState<'resource' | 'bonus'>('resource');
  const [effTarget, setEffTarget] = useState('resource:atp');
  const [effAmount, setEffAmount] = useState('2');
  const [effEvent, setEffEvent] = useState<'turn' | 'round' | 'rest'>('round');
  const [effDurUnit, setEffDurUnit] = useState<'turn' | 'round' | 'unlimited'>('round');
  const [effDuration, setEffDuration] = useState('3');
  const [effActive, setEffActive] = useState('true');

  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const label = (id: string, fallback: string) => displayName(c, appearance, id, fallback);

  const targetName = (id: string): string => {
    if (id === 'spellcasting') return label('metric:dt', 'DT de magias');
    if (id.startsWith('characteristic:')) return label(`record:characteristics:${id.slice(15)}`, id.slice(15));
    return label(id, id);
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!rulesDialog) {
      if (dialog.open) dialog.close();
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (target && target.isConnected) {
        requestAnimationFrame(() => target.focus({ preventScroll: true }));
      }
      return;
    }

    if (!dialog.open) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }

    if (rulesDialog.kind === 'spell') {
      const entry = rulesDialog.entry;
      const dt = entry?.dt || { mode: entry ? 'none' : 'global', bonus: 0, resistance: '' };
      setSpellTitle(entry?.title || '');
      setSpellLevel(entry?.level || '');
      setSpellCircle(entry?.circle == null ? '' : String(entry.circle));
      setSpellSchool(entry?.school || '');
      setSpellDesc(entry?.description || '');
      setSpellMode(dt.mode || 'none');
      setSpellFormula(dt.formula || `${DEFAULT_DT} + CIRCULO + BONUS_MAGIA`);
      setSpellFixed(String(dt.fixed ?? 10));
      setSpellBonus(String(dt.bonus ?? 0));
      setSpellResistance(dt.resistance || '');
    } else {
      const e = rulesDialog.effect || {
        name: '',
        kind: 'resource' as const,
        target: 'resource:atp',
        amount: 2,
        event: 'round' as const,
        durationUnit: 'round' as const,
        duration: 3,
        active: true
      };
      setEffName(e.name);
      setEffKind(e.kind);
      setEffTarget(e.target);
      setEffAmount(String(e.amount));
      setEffEvent(e.event || 'round');
      setEffDurUnit(e.durationUnit);
      setEffDuration(String(e.duration));
      setEffActive(String(e.active));
    }

    if (!dialog.open) {
      dialog.showModal();
      requestAnimationFrame(() => {
        const firstField = dialog.querySelector<HTMLElement>('input[name="title"], input[name="name"]');
        firstField?.focus();
      });
    }
  }, [rulesDialog]);

  const variables = useMemo(() => {
    const resolveLabel = (id: string, fallback: string) => displayName(c, appearance, id, fallback);
    const hidden = (id: string) => isComponentHidden(c, appearance, id);
    const leveling = resolveLevelingConfig(c.calculations.leveling);
    const levelLabel = resolveLabel('field:info.level', leveling.label);
    const hideAttrMods = c.calculations.attributeModifier?.mode === 'none';
    const resolveTargetName = (id: string): string => {
      if (id === 'spellcasting') return resolveLabel('metric:dt', 'DT de magias');
      if (id.startsWith('characteristic:')) return resolveLabel(`record:characteristics:${id.slice(15)}`, id.slice(15));
      return resolveLabel(id, id);
    };
    const result: Array<[string, string]> = [];
    if (!hidden('field:info.level')) {
      result.push(
        ['NIVEL', `${levelLabel} (efetivo)`],
        ['NIVEL_FINAL', `${levelLabel} final`],
        ['NIVEL_AVALIADO', `${levelLabel} avaliado na progressão`],
        ['NIVEL_BRUTO', `${levelLabel} (valor bruto)`]
      );
    }
    if (!hidden('indicator:proficiency')) {
      result.push(['PROFICIENCIA', resolveLabel('indicator:proficiency', 'Proficiência')]);
    }
    if (!hidden('spellcasting')) {
      if (!hideAttrMods) result.push(['MOD_CONJURACAO', 'Modificador de conjuração']);
      result.push(['BONUS_DT', `Bônus global (${resolveLabel('metric:dt', 'DT de magias')})`]);
    }
    for (const a of ABILITIES) {
      if (hidden(`attribute:${a.key}`)) continue;
      const n = resolveLabel(`attribute:${a.key}`, a.label);
      result.push([a.short, `${n}: valor`]);
      if (!hideAttrMods) result.push([`MOD_${a.short}`, `${n}: modificador`]);
    }
    for (const id of targetIds(c).filter(id => !id.startsWith('attribute:') && !hidden(id))) {
      result.push([referenceFor(id), `${resolveTargetName(id)}${id.startsWith('resource:') ? ': máximo' : ''}`]);
    }
    if (rulesDialog?.kind === 'spell') {
      result.push(['CIRCULO', 'Círculo numérico da magia'], ['BONUS_MAGIA', 'Bônus específico da magia']);
    }
    return result;
  }, [c, appearance, rulesDialog?.kind]);

  const previewState = useMemo(() => {
    if (!rulesDialog) return { valid: false, error: '', preview: '', command: null as null | { type: string; payload: Record<string, unknown> } };
    try {
      let command: { type: string; payload: Record<string, unknown> };
      if (rulesDialog.kind === 'spell') {
        if (!spellTitle.trim()) throw new Error('Informe o nome da magia.');
        const spell = {
          title: spellTitle.trim(),
          level: spellLevel,
          school: spellSchool,
          description: spellDesc,
          circle: spellCircle === '' ? null : Number(spellCircle),
          dt: {
            mode: spellMode,
            formula: spellFormula,
            fixed: Number(spellFixed),
            bonus: Number(spellBonus),
            resistance: spellMode === 'none' ? '' : spellResistance
          }
        };
        command = {
          type: 'saveEntry',
          payload: { list: 'spells', id: rulesDialog.entry?.id, data: spell }
        };
      } else {
        command = {
          type: 'saveEffect',
          payload: {
            id: rulesDialog.effect?.id,
            data: {
              name: effName,
              kind: effKind,
              target: effTarget,
              amount: Number(effAmount),
              event: effEvent,
              durationUnit: effDurUnit,
              duration: Number(effDuration),
              remaining: Number(effDuration),
              active: effActive === 'true'
            }
          }
        };
      }

      const draft = structuredClone(c);
      applyCommand(draft, command.type, command.payload);
      if (rulesDialog.kind === 'spell') {
        const res = calculateCharacter(draft);
        const id = rulesDialog.entry?.id || draft.spells.at(-1)?.id || '';
        const spellResult = res.spells[id];
        if (!spellResult) return { valid: true, error: '', preview: '', command };
        if (spellResult.error) return { valid: true, error: '', preview: spellResult.error, command };
        const varMap = new Map(variables);
        const lines = Object.entries(spellResult.variables || {}).map(
          ([k, v]) => `${varMap.get(k) || k} (${k}) = ${v}`
        );
        return {
          valid: true,
          error: '',
          preview: `Resultado: ${spellResult.value ?? 'sem DT'}\n${lines.join('\n')}`,
          command
        };
      }
      return {
        valid: true,
        error: '',
        preview: 'Efeito válido. Recursos só serão alterados por ações explícitas de turno, rodada ou descanso.',
        command
      };
    } catch (error) {
      return {
        valid: false,
        error: error instanceof Error ? error.message : String(error),
        preview: 'Corrija os campos para calcular.',
        command: null
      };
    }
  }, [
    rulesDialog,
    c,
    variables,
    spellTitle,
    spellLevel,
    spellCircle,
    spellSchool,
    spellDesc,
    spellMode,
    spellFormula,
    spellFixed,
    spellBonus,
    spellResistance,
    effName,
    effKind,
    effTarget,
    effAmount,
    effEvent,
    effDurUnit,
    effDuration,
    effActive
  ]);

  const handleInsertVar = () => {
    const el = formulaInputRef.current;
    if (!el) return;
    const start = el.selectionStart ?? spellFormula.length;
    const end = el.selectionEnd ?? spellFormula.length;
    const next = spellFormula.slice(0, start) + selectedVar + spellFormula.slice(end);
    setSpellFormula(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + selectedVar.length, start + selectedVar.length);
    });
  };

  return (
    <dialog
      ref={dialogRef}
      id="rules-dialog"
      className="modal rules-dialog"
      aria-labelledby="rules-title"
      onClose={closeRulesDialog}
    >
      {rulesDialog && (
        <form
          noValidate
          onSubmit={e => {
            e.preventDefault();
            if (!previewState.valid || !previewState.command) return;
            store.dispatch(previewState.command.type, previewState.command.payload);
            closeRulesDialog();
          }}
        >
          <h2 id="rules-title">
            {rulesDialog.kind === 'spell'
              ? rulesDialog.entry
                ? 'Editar magia'
                : 'Nova magia'
              : rulesDialog.effect
                ? 'Editar efeito temporal'
                : 'Novo efeito temporal'}
          </h2>

          {rulesDialog.kind === 'spell' ? (
            <>
              <label>
                Nome da magia
                <input
                  name="title"
                  type="text"
                  maxLength={120}
                  value={spellTitle}
                  onChange={e => setSpellTitle(e.target.value)}
                />
              </label>
              <label>
                Círculo / Nível (texto original)
                <input name="level" type="text" value={spellLevel} onChange={e => setSpellLevel(e.target.value)} />
              </label>
              <label>
                Círculo numérico para fórmulas (opcional)
                <input
                  name="circle"
                  type="number"
                  min={0}
                  step={1}
                  value={spellCircle}
                  onChange={e => setSpellCircle(e.target.value)}
                />
              </label>
              <label>
                Escola
                <input name="school" type="text" value={spellSchool} onChange={e => setSpellSchool(e.target.value)} />
              </label>
              <label>
                Descrição
                <textarea name="description" rows={3} value={spellDesc} onChange={e => setSpellDesc(e.target.value)} />
              </label>
              <label>
                DT desta magia
                <select
                  name="mode"
                  value={spellMode}
                  onChange={e => setSpellMode(e.target.value as typeof spellMode)}
                >
                  <option value="global">Herdar DT global</option>
                  <option value="formula">Usar fórmula própria</option>
                  <option value="fixed">Usar DT fixa</option>
                  <option value="none">Não utilizar DT</option>
                </select>
              </label>
              <div data-modes="formula" hidden={spellMode !== 'formula'}>
                <label>
                  Fórmula própria da DT
                  <input
                    ref={formulaInputRef}
                    name="formula"
                    type="text"
                    data-formula=""
                    maxLength={2000}
                    value={spellFormula}
                    onChange={e => setSpellFormula(e.target.value)}
                  />
                </label>
                <small>Inclua BONUS_MAGIA para somar o bônus específico na fórmula própria.</small>
              </div>
              <div data-modes="fixed" hidden={spellMode !== 'fixed'}>
                <label>
                  DT fixa
                  <input
                    name="fixed"
                    type="number"
                    step="any"
                    value={spellFixed}
                    onChange={e => setSpellFixed(e.target.value)}
                  />
                </label>
              </div>
              <div data-modes="global formula fixed" hidden={spellMode === 'none'}>
                <label>
                  Bônus específico da magia
                  <input
                    name="bonus"
                    type="number"
                    step="any"
                    value={spellBonus}
                    onChange={e => setSpellBonus(e.target.value)}
                  />
                </label>
                <label>
                  Resistência exigida
                  <select
                    name="resistance"
                    value={spellResistance}
                    onChange={e => setSpellResistance(e.target.value)}
                  >
                    <option value="">Nenhuma resistência definida</option>
                    {ABILITIES.filter(
                      a => a.key === spellResistance || !isComponentHidden(c, appearance, `save:${a.key}`)
                    ).map(a => (
                      <option key={a.key} value={a.key}>
                        {label(`save:${a.key}`, label(`attribute:${a.key}`, a.label))}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="formula-tools">
                <label>
                  Variável para inserir
                  <select
                    id="formula-variable"
                    value={selectedVar}
                    onChange={e => setSelectedVar(e.target.value)}
                  >
                    {variables.map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl} — {k}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="btn btn--ghost"
                  type="button"
                  id="insert-variable"
                  onClick={handleInsertVar}
                >
                  Inserir variável
                </button>
              </div>
              <small>
                Selecione um campo de fórmula antes de inserir. Use +, −, *, /, floor, ceil, round,
                abs, min e max.
              </small>
            </>
          ) : (
            <>
              <label>
                Nome do efeito
                <input
                  name="name"
                  type="text"
                  maxLength={120}
                  value={effName}
                  onChange={e => setEffName(e.target.value)}
                />
              </label>
              <label>
                Tipo de efeito
                <select
                  name="kind"
                  value={effKind}
                  onChange={e => setEffKind(e.target.value as 'resource' | 'bonus')}
                >
                  <option value="resource">Recuperação / consumo de recurso</option>
                  <option value="bonus">Bônus temporário de característica</option>
                </select>
              </label>
              <label>
                Característica afetada
                <select name="target" value={effTarget} onChange={e => setEffTarget(e.target.value)}>
                  {targetIds(c)
                    .filter(id => id === effTarget || !isComponentHidden(c, appearance, id))
                    .map(id => (
                      <option key={id} value={id}>
                        {targetName(id)}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Quantidade (negativa para consumo)
                <input
                  name="amount"
                  type="number"
                  step="any"
                  value={effAmount}
                  onChange={e => setEffAmount(e.target.value)}
                />
              </label>
              <label>
                Aplicar recurso no evento
                <select
                  name="event"
                  value={effEvent}
                  onChange={e => setEffEvent(e.target.value as 'turn' | 'round' | 'rest')}
                >
                  <option value="turn">Avançar turno</option>
                  <option value="round">Avançar rodada</option>
                  <option value="rest">Aplicar descanso</option>
                </select>
              </label>
              <label>
                Unidade da duração
                <select
                  name="durationUnit"
                  value={effDurUnit}
                  onChange={e => setEffDurUnit(e.target.value as 'turn' | 'round' | 'unlimited')}
                >
                  <option value="turn">Turnos</option>
                  <option value="round">Rodadas</option>
                  <option value="unlimited">Sem prazo</option>
                </select>
              </label>
              <label>
                Duração (quantidade de eventos)
                <input
                  name="duration"
                  type="number"
                  min={1}
                  step={1}
                  value={effDuration}
                  onChange={e => setEffDuration(e.target.value)}
                />
              </label>
              <label>
                Ativação
                <select name="active" value={effActive} onChange={e => setEffActive(e.target.value)}>
                  <option value="true">Ativo</option>
                  <option value="false">Inativo</option>
                </select>
              </label>
              <p>
                O bônus compõe o valor efetivo imediatamente enquanto ativo. Cada ação aplica os
                recursos primeiro e depois reduz a duração correspondente. Um turno não avança a
                rodada. Descanso não reduz durações. Editar reinicia a duração escolhida.
              </p>
            </>
          )}

          <p className="rule-errors" role="alert" id="rule-error">
            {previewState.error}
          </p>
          <output className="rule-preview" id="rule-preview" aria-live="polite">
            {previewState.preview}
          </output>

          <div className="modal__footer">
            {rulesDialog.kind === 'spell' && rulesDialog.entry && (
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  store.dispatch('deleteEntry', { list: 'spells', id: rulesDialog.entry!.id });
                  closeRulesDialog();
                }}
              >
                Excluir magia
              </button>
            )}
            <button type="button" className="btn btn--ghost" id="rule-cancel" onClick={closeRulesDialog}>
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              id="rule-save"
              disabled={!previewState.valid}
            >
              Salvar configuração
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
};
