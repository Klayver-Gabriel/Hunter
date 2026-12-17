import React, { useMemo, useState } from 'react';
import {
  ABILITIES,
  activeSkills,
  displayName,
  resolveTargetRollPlan,
  type AttributeModifierConfig,
  type RollConfig
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { AttributeModifierEditor } from './AttributeModifierEditor.js';
import { RollConfigEditor } from './RollConfigEditor.js';

export const CalculationsPage: React.FC = () => {
  const {
    activePage,
    readOnly,
    document: doc,
    store,
    createCharacteristic,
    openComponentEditor,
    setNameEditorOpen,
    rollTarget
  } = useApp();
  const [error, setError] = useState('');
  const [attrModError, setAttrModError] = useState('');
  const [attrModFeedback, setAttrModFeedback] = useState('');
  const [rollError, setRollError] = useState('');
  const [rollFeedback, setRollFeedback] = useState('');
  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const label = (id: string, fallback: string) => displayName(c, appearance, id, fallback);

  const savedAttrMod: AttributeModifierConfig = c.calculations.attributeModifier || { mode: 'dnd5e' };
  const [draftAttrMod, setDraftAttrMod] = useState<AttributeModifierConfig>(savedAttrMod);
  const [attrModDirty, setAttrModDirty] = useState(false);
  const effectiveAttrMod = attrModDirty ? draftAttrMod : savedAttrMod;

  const handleSaveAttrMod = () => {
    try {
      store.dispatch('setAttributeModifier', { attributeModifier: effectiveAttrMod });
      setAttrModDirty(false);
      setAttrModError('');
      setAttrModFeedback('Regra de modificador de atributos salva.');
    } catch (err) {
      setAttrModError(err instanceof Error ? err.message : 'Regra de modificador inválida.');
      setAttrModFeedback('');
    }
  };

  const rollTargets = useMemo(() => {
    const attrTargets = ABILITIES.map(a => ({
      id: `attribute:${a.key}`,
      group: 'Atributos',
      label: displayName(c, appearance, `attribute:${a.key}`, a.label)
    }));
    const saveTargets = ABILITIES.map(a => ({
      id: `save:${a.key}`,
      group: 'Salvaguardas',
      label: `Salvaguarda · ${displayName(c, appearance, `save:${a.key}`, a.label)}`
    }));
    const skillTargets = activeSkills(c).map(skill => ({
      id: `skill:${skill.key}`,
      group: 'Perícias',
      label: displayName(c, appearance, `skill:${skill.key}`, skill.name)
    }));
    return [...skillTargets, ...attrTargets, ...saveTargets];
  }, [c, appearance]);

  const [selectedTargetId, setSelectedTargetId] = useState<string>(() => rollTargets[0]?.id || 'attribute:for');
  const effectiveTarget = rollTargets.find(t => t.id === selectedTargetId) || rollTargets[0];
  const currentRollConfig: RollConfig =
    (effectiveTarget && c.calculations.rolls?.[effectiveTarget.id]) || {
      enabled: false,
      expression: '1d20',
      includeTargetModifier: true,
      autoRules: []
    };
  const [draftRoll, setDraftRoll] = useState<RollConfig>(currentRollConfig);

  const handleSelectTarget = (nextId: string) => {
    setSelectedTargetId(nextId);
    const saved = c.calculations.rolls?.[nextId];
    setDraftRoll(
      saved
        ? structuredClone(saved)
        : { enabled: false, expression: '1d20', includeTargetModifier: true, autoRules: [] }
    );
    setRollError('');
    setRollFeedback('');
  };

  const handleSaveRoll = () => {
    if (!effectiveTarget) return;
    try {
      store.dispatch('setRollConfig', {
        target: effectiveTarget.id,
        roll: draftRoll.enabled ? draftRoll : null
      });
      setRollError('');
      setRollFeedback('Configuração de rolagem salva.');
    } catch (err) {
      setRollError(err instanceof Error ? err.message : 'Configuração de rolagem inválida.');
      setRollFeedback('');
    }
  };

  const activePlan = effectiveTarget
    ? resolveTargetRollPlan(c, effectiveTarget.id, effectiveTarget.label)
    : null;

  return (
    <div
      className="sheet-page"
      id="page-calculations"
      data-sheet-page="calculations"
      hidden={activePage !== 'calculations'}
    >
      <section className="panel codex-section" id="calculations" aria-label="Configurações gerais">
        <div className="panel__header">
          <h2 className="panel__title" data-component-label="section:calculations">
            {label('section:calculations', 'Configurações gerais')}
          </h2>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            id="btn-calculation-add"
            disabled={readOnly}
            onClick={createCharacteristic}
          >
            + Característica
          </button>
        </div>

        <p>
          Edite os cálculos com duplo clique no nome de um componente da ficha. Use o botão ✎ no
          celular ou Enter com o nome focado.
        </p>
        <p className="rule-errors" id="calculation-error" role="alert">
          {error}
        </p>

        <div id="characteristic-management">
          {c.calculations.characteristics.length === 0 ? (
            <p>Nenhuma característica personalizada.</p>
          ) : (
            c.calculations.characteristics.map(item => (
              <div key={item.id} className="calculation-actions">
                <span>{item.name}</span>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  data-stat-edit={item.id}
                  disabled={readOnly}
                  onClick={() => openComponentEditor(`characteristic:${item.id}`)}
                >
                  Editar
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  data-stat-delete={item.id}
                  disabled={readOnly}
                  onClick={() => {
                    try {
                      store.dispatch('removeCharacteristic', { id: item.id });
                      setError('');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
                    }
                  }}
                >
                  Excluir
                </button>
              </div>
            ))
          )}
        </div>

        <button
          type="button"
          className="btn btn--ghost"
          id="btn-manage-components"
          disabled={readOnly}
          onClick={() => setNameEditorOpen(true)}
        >
          Gerenciar nomes e componentes ocultos
        </button>
      </section>

      <section className="panel codex-section" id="attr-modifier-config" aria-label="Modificador de atributos">
        <div className="panel__header">
          <h2 className="panel__title">Modificador de atributos</h2>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            id="btn-save-attr-mod"
            disabled={readOnly}
            onClick={handleSaveAttrMod}
          >
            Salvar modificador
          </button>
        </div>
        <p>
          Defina como cada pontuação de atributo gera modificador nos testes — ou desative o
          modificador para sistemas baseados em quantidade de dados (como Ordem Paranormal), ocultando
          o valor de modificador nos blocos de atributo.
        </p>
        <AttributeModifierEditor
          value={effectiveAttrMod}
          onChange={next => {
            setDraftAttrMod(next);
            setAttrModDirty(true);
            setAttrModError('');
            setAttrModFeedback('');
          }}
          disabled={readOnly}
        />
        <p className="rule-errors" role="alert" hidden={!attrModError}>
          {attrModError}
        </p>
        <p className="share-dialog-status" role="status" hidden={!attrModFeedback}>
          {attrModFeedback}
        </p>
      </section>

      <section className="panel codex-section dice-config-panel" id="dice-roll-config" aria-label="Configuração de rolagens">
        <div className="panel__header">
          <h2 className="panel__title">Rolagem de dados &amp; regras automáticas</h2>
        </div>
        <p>
          Configure expressões livres de dados (como <code>1d4 + 1d6</code>, <code>1d5 - 1d2</code> ou{' '}
          <code>1d5 + 1</code>) e regras automáticas de quantidade de dados para qualquer perícia,
          atributo ou salvaguarda.
        </p>

        {effectiveTarget && (
          <>
            <div className="dice-config-selector">
              <label>
                Elemento da ficha
                <select
                  id="dice-config-target"
                  value={effectiveTarget.id}
                  onChange={e => handleSelectTarget(e.target.value)}
                >
                  {(['Perícias', 'Atributos', 'Salvaguardas'] as const).map(group => (
                    <optgroup key={group} label={group}>
                      {rollTargets
                        .filter(t => t.group === group)
                        .map(t => {
                          const configured = resolveTargetRollPlan(c, t.id, t.label).canRoll;
                          return (
                            <option key={t.id} value={t.id}>
                              {t.label}
                              {configured ? ' (rolagem ativa)' : ''}
                            </option>
                          );
                        })}
                    </optgroup>
                  ))}
                </select>
              </label>

              <button
                type="button"
                className="btn btn--primary btn--sm"
                id="btn-save-roll-config"
                disabled={readOnly}
                onClick={handleSaveRoll}
              >
                Salvar rolagem
              </button>

              {activePlan?.canRoll && (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => rollTarget(effectiveTarget.id, effectiveTarget.label)}
                >
                  Testar rolagem ({activePlan.formula})
                </button>
              )}
            </div>

            <RollConfigEditor
              character={c}
              targetId={effectiveTarget.id}
              targetLabel={effectiveTarget.label}
              value={draftRoll}
              onChange={setDraftRoll}
              disabled={readOnly}
            />

            <p className="rule-errors" role="alert" hidden={!rollError}>
              {rollError}
            </p>
            <p className="share-dialog-status" role="status" hidden={!rollFeedback}>
              {rollFeedback}
            </p>
          </>
        )}
      </section>
    </div>
  );
};
