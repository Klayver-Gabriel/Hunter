import React, { useMemo, useState } from 'react';
import {
  ABILITIES,
  activeSkills,
  calculateCharacter,
  computeAttributeModifier,
  displayName,
  getCalculableComponents,
  isComponentHidden,
  resolveLevelingConfig,
  resolveTargetRollPlan,
  type AttributeModifierConfig,
  type CalculationPreset,
  type CalculationRule,
  type CriticalRuleConfig,
  type LevelingConfig,
  type PromoteToSystemOptions,
  type RollConfig
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { AttributeModifierEditor } from './AttributeModifierEditor.js';
import { CalculationPresetsEditor } from './CalculationPresetsEditor.js';
import { CriticalRuleEditor } from './CriticalRuleEditor.js';
import { LevelingConfigEditor } from './LevelingConfigEditor.js';
import { ProficiencyRuleEditor } from './ProficiencyRuleEditor.js';
import { RollConfigEditor } from './RollConfigEditor.js';

export const CalculationsPage: React.FC = () => {
  const {
    activePage,
    mode,
    readOnly,
    document: doc,
    store,
    remoteSystems,
    createCharacteristic,
    openComponentEditor,
    setNameEditorOpen,
    rollTarget,
    promoteSheetToSystem,
    exportCurrentSheetAsSystemTemplate,
    syncPresetsToSystem
  } = useApp();
  const [error, setError] = useState('');
  const [attrModError, setAttrModError] = useState('');
  const [attrModFeedback, setAttrModFeedback] = useState('');
  const [levelingError, setLevelingError] = useState('');
  const [levelingFeedback, setLevelingFeedback] = useState('');
  const [rollError, setRollError] = useState('');
  const [rollFeedback, setRollFeedback] = useState('');
  const [critError, setCritError] = useState('');
  const [critFeedback, setCritFeedback] = useState('');
  const [profError, setProfError] = useState('');
  const [profFeedback, setProfFeedback] = useState('');
  const [templateTargetId, setTemplateTargetId] = useState('');
  const [newSystemTitle, setNewSystemTitle] = useState('');
  const [templateBusy, setTemplateBusy] = useState(false);
  const [templateError, setTemplateError] = useState('');
  const [templateFeedback, setTemplateFeedback] = useState('');
  const [presetError, setPresetError] = useState('');
  const [presetFeedback, setPresetFeedback] = useState('');
  const [autoSyncPresets, setAutoSyncPresets] = useState(true);
  const [templateOpts, setTemplateOpts] = useState<Required<PromoteToSystemOptions>>({
    includeAppearance: true,
    includeCalculations: true,
    includeSkills: true,
    includeAttributes: true,
    includeResources: true
  });
  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const label = (id: string, fallback: string) => displayName(c, appearance, id, fallback);

  const savedAttrMod: AttributeModifierConfig = c.calculations.attributeModifier || { mode: 'dnd5e' };
  const [draftAttrMod, setDraftAttrMod] = useState<AttributeModifierConfig>(savedAttrMod);
  const [attrModDirty, setAttrModDirty] = useState(false);
  const effectiveAttrMod = attrModDirty ? draftAttrMod : savedAttrMod;

  const savedLeveling: LevelingConfig = resolveLevelingConfig(c.calculations.leveling);
  const [draftLeveling, setDraftLeveling] = useState<LevelingConfig>(savedLeveling);
  const [levelingDirty, setLevelingDirty] = useState(false);
  const effectiveLeveling = levelingDirty ? draftLeveling : savedLeveling;

  const savedCritical: CriticalRuleConfig | undefined = c.calculations.criticalRule;
  const [draftCritical, setDraftCritical] = useState<CriticalRuleConfig | undefined>(savedCritical);
  const [critDirty, setCritDirty] = useState(false);
  const effectiveCritical = critDirty ? draftCritical : savedCritical;

  const savedProfRule: CalculationRule | undefined = c.calculations.rules['indicator:proficiency'];
  const [draftProfRule, setDraftProfRule] = useState<CalculationRule | undefined>(savedProfRule);
  const [profDirty, setProfDirty] = useState(false);
  const effectiveProfRule = profDirty ? draftProfRule : savedProfRule;

  const handleSaveProficiency = () => {
    try {
      store.dispatch('setCalculationRule', {
        target: 'indicator:proficiency',
        rule: effectiveProfRule ?? { mode: 'default' }
      });
      setProfDirty(false);
      setProfError('');
      setProfFeedback('Cálculo de proficiência salvo.');
    } catch (err) {
      setProfError(err instanceof Error ? err.message : 'Regra de proficiência inválida.');
      setProfFeedback('');
    }
  };

  const handleSaveCritical = () => {
    try {
      store.dispatch('setCriticalRule', { criticalRule: effectiveCritical ?? null });
      setCritDirty(false);
      setCritError('');
      setCritFeedback('Regra padrão de crítico salva.');
    } catch (err) {
      setCritError(err instanceof Error ? err.message : 'Regra de crítico inválida.');
      setCritFeedback('');
    }
  };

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

  const handleSaveLeveling = () => {
    try {
      store.dispatch('setLevelingConfig', { leveling: effectiveLeveling });
      setLevelingDirty(false);
      setLevelingError('');
      setLevelingFeedback('Sistema de nível e progressão salvo.');
    } catch (err) {
      setLevelingError(err instanceof Error ? err.message : 'Configuração de nível inválida.');
      setLevelingFeedback('');
    }
  };

  const rollTargets = useMemo(() => {
    const attrTargets = ABILITIES.filter(a => !isComponentHidden(c, appearance, `attribute:${a.key}`)).map(a => ({
      id: `attribute:${a.key}`,
      group: 'Atributos',
      label: displayName(c, appearance, `attribute:${a.key}`, a.label)
    }));
    const saveTargets = ABILITIES.filter(a => !isComponentHidden(c, appearance, `save:${a.key}`)).map(a => ({
      id: `save:${a.key}`,
      group: 'Salvaguardas',
      label: `${displayName(c, appearance, 'subsection:saves', 'Salvaguarda')} · ${displayName(c, appearance, `save:${a.key}`, a.label)}`
    }));
    const skillTargets = activeSkills(c)
      .filter(skill => !isComponentHidden(c, appearance, `skill:${skill.key}`))
      .map(skill => ({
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

  const presetTargetOptions = useMemo(() => {
    const components = getCalculableComponents(doc);
    return components
      .filter(comp => !comp.hidden && !comp.id.startsWith('spell:'))
      .sort((a, b) => {
        const order = (kind: string) => (kind === 'resource' ? 0 : kind === 'metric' ? 1 : kind === 'indicator' ? 2 : 3);
        return order(a.kind) - order(b.kind);
      })
      .map(comp => ({ id: comp.id, label: comp.name }));
  }, [doc]);

  const linkedSystem = remoteSystems.find(s => s.id === c.systemId);

  const presetAttributeOptions = useMemo(() => {
    const calc = calculateCharacter(c);
    return ABILITIES.filter(a => !isComponentHidden(c, appearance, `attribute:${a.key}`)).map(a => {
      const score = Number(calc.values[`attribute:${a.key}`] ?? c.attributes[a.key] ?? 10);
      return {
        key: a.key,
        short: a.short,
        label: displayName(c, appearance, `attribute:${a.key}`, a.label),
        score,
        mod: computeAttributeModifier(score, c.calculations.attributeModifier)
      };
    });
  }, [c, appearance]);

  const currentCustomRuleLabels = useMemo(() => {
    const labels: string[] = [];
    for (const [targetId, rule] of Object.entries(c.calculations.rules || {})) {
      if (targetId.startsWith('spell:') || rule.mode === 'default') continue;
      labels.push(displayName(c, appearance, targetId, targetId));
    }
    return labels;
  }, [c, appearance]);

  const syncIfEnabled = async (baseMessage: string) => {
    if (mode === 'remote' && autoSyncPresets && linkedSystem) {
      const latestPresets = store.getState().calculations.presets || [];
      const res = await syncPresetsToSystem(latestPresets);
      if (res.synced) {
        setPresetFeedback(`${baseMessage} Sincronizado com o sistema "${res.systemTitle}" (disponível em todas as fichas).`);
        return;
      }
    }
    setPresetFeedback(baseMessage);
  };

  const handleSavePreset = async (preset: CalculationPreset) => {
    try {
      store.dispatch('saveCalculationPreset', { preset });
      setPresetError('');
      await syncIfEnabled(`Preset "${preset.name}" salvo.`);
    } catch (err) {
      setPresetError(err instanceof Error ? err.message : 'Erro ao salvar preset.');
      setPresetFeedback('');
    }
  };

  const handleCapturePreset = async (input: { name: string; className?: string; description?: string }) => {
    try {
      store.dispatch('saveCalculationPreset', {
        captureFromCurrent: true,
        name: input.name,
        className: input.className,
        description: input.description
      });
      setPresetError('');
      await syncIfEnabled(`Preset "${input.name}" capturado dos cálculos desta ficha.`);
    } catch (err) {
      setPresetError(err instanceof Error ? err.message : 'Erro ao salvar preset.');
      setPresetFeedback('');
    }
  };

  const handleApplyPreset = (id: string) => {
    try {
      const beforeCalc = calculateCharacter(store.getState());
      const beforeResources = new Map(
        store.getState().resources.map(r => [r.id, beforeCalc.values[`resource:${r.id}`] ?? r.max])
      );
      store.dispatch('applyCalculationPreset', { id });
      const afterState = store.getState();
      const afterCalc = calculateCharacter(afterState);
      const changes: string[] = [];
      for (const r of afterState.resources) {
        const prevVal = beforeResources.get(r.id);
        const nextVal = afterCalc.values[`resource:${r.id}`] ?? r.max;
        if (prevVal !== nextVal) {
          changes.push(`${displayName(afterState, appearance, `resource:${r.id}`, r.name)}: ${prevVal} → ${nextVal}`);
        }
      }
      const applied = (afterState.calculations.presets || []).find(p => p.id === id);
      setPresetError('');
      setPresetFeedback(
        `Preset "${applied?.name || id}" aplicado!${changes.length > 0 ? ` (${changes.join(' · ')})` : ''}`
      );
    } catch (err) {
      setPresetError(err instanceof Error ? err.message : 'Erro ao aplicar preset.');
      setPresetFeedback('');
    }
  };

  const handleDeletePreset = async (id: string) => {
    try {
      store.dispatch('deleteCalculationPreset', { id });
      setPresetError('');
      await syncIfEnabled('Preset removido.');
    } catch (err) {
      setPresetError(err instanceof Error ? err.message : 'Erro ao remover preset.');
      setPresetFeedback('');
    }
  };

  const activePlan = effectiveTarget
    ? resolveTargetRollPlan(c, effectiveTarget.id, effectiveTarget.label)
    : null;

  const effectiveTargetSystemId =
    (templateTargetId && remoteSystems.some(s => s.id === templateTargetId) ? templateTargetId : '') ||
    (remoteSystems.some(s => s.id === c.systemId) ? c.systemId : remoteSystems[0]?.id || '');

  const customizationSummary = useMemo(() => {
    const entries = Object.values(appearance.components || {});
    const renamedCount = entries.filter(e => Boolean(e?.label?.trim())).length;
    const hiddenCount = entries.filter(e => Boolean(e?.hidden)).length;
    const rollCount = Object.values(c.calculations.rolls || {}).filter(r => r?.enabled).length;
    const skillsCount = activeSkills(c).length;
    return { renamedCount, hiddenCount, rollCount, skillsCount };
  }, [appearance.components, c]);

  const handleUpdateSystemTemplate = async () => {
    if (!effectiveTargetSystemId || templateBusy) return;
    setTemplateBusy(true);
    setTemplateError('');
    setTemplateFeedback('');
    try {
      const res = await promoteSheetToSystem({
        targetSystemId: effectiveTargetSystemId,
        options: templateOpts
      });
      setTemplateFeedback(
        `Personalizações salvas como padrão do sistema "${res.title}". Novas fichas e fichas vinculadas usarão esse template.`
      );
    } catch (err) {
      setTemplateError(err instanceof Error ? err.message : 'Não foi possível salvar no padrão do sistema.');
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleCreateSystemFromSheet = async () => {
    const trimmed = newSystemTitle.trim();
    if (!trimmed || templateBusy) {
      setTemplateError('Informe um nome para o novo sistema.');
      return;
    }
    setTemplateBusy(true);
    setTemplateError('');
    setTemplateFeedback('');
    try {
      const res = await promoteSheetToSystem({
        newSystemTitle: trimmed,
        options: templateOpts
      });
      setNewSystemTitle('');
      setTemplateFeedback(`Novo sistema "${res.title}" criado na sua conta com as personalizações desta ficha.`);
    } catch (err) {
      setTemplateError(err instanceof Error ? err.message : 'Não foi possível criar o novo sistema.');
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleExportTemplateFile = () => {
    try {
      const selectedSys = remoteSystems.find(s => s.id === effectiveTargetSystemId);
      exportCurrentSheetAsSystemTemplate(newSystemTitle.trim() || selectedSys?.title, templateOpts);
      setTemplateError('');
      setTemplateFeedback('Arquivo de template do sistema (.json) exportado.');
    } catch (err) {
      setTemplateError(err instanceof Error ? err.message : 'Não foi possível exportar o template.');
    }
  };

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

      <section
        className="panel codex-section system-template-sync"
        id="system-template-sync"
        aria-label="Salvar e exportar personalizações para o sistema"
      >
        <div className="panel__header">
          <h2 className="panel__title">Padrão do sistema &amp; exportar template</h2>
        </div>
        <p>
          Salve as personalizações desta ficha (nomes renomeados, itens ocultos, modificadores, nível/NEX,
          cálculos, perícias, recursos e rolagens) diretamente no padrão de um sistema da conta, crie um
          novo sistema a partir dela ou exporte um arquivo <code>.json</code> de template.
        </p>

        <div className="template-sync-summary">
          <span>
            <strong>{customizationSummary.renamedCount}</strong> renomeado{customizationSummary.renamedCount === 1 ? '' : 's'}
          </span>
          <span>
            <strong>{customizationSummary.hiddenCount}</strong> oculto{customizationSummary.hiddenCount === 1 ? '' : 's'}
          </span>
          <span>
            <strong>{customizationSummary.skillsCount}</strong> perícia{customizationSummary.skillsCount === 1 ? '' : 's'}
          </span>
          <span>
            <strong>{customizationSummary.rollCount}</strong> rolagem{customizationSummary.rollCount === 1 ? '' : 'ns'}
          </span>
        </div>

        <fieldset className="template-sync-options">
          <legend>O que enviar para o template do sistema</legend>
          <label className="component-checkbox">
            <input
              type="checkbox"
              checked={templateOpts.includeAppearance}
              onChange={e => setTemplateOpts(prev => ({ ...prev, includeAppearance: e.target.checked }))}
            />
            Nomes renomeados, componentes ocultos e layout
          </label>
          <label className="component-checkbox">
            <input
              type="checkbox"
              checked={templateOpts.includeCalculations}
              onChange={e => setTemplateOpts(prev => ({ ...prev, includeCalculations: e.target.checked }))}
            />
            Cálculos, modificadores de atributo, nível/NEX e rolagens
          </label>
          <label className="component-checkbox">
            <input
              type="checkbox"
              checked={templateOpts.includeSkills}
              onChange={e => setTemplateOpts(prev => ({ ...prev, includeSkills: e.target.checked }))}
            />
            Perícias e etapas de treinamento
          </label>
          <label className="component-checkbox">
            <input
              type="checkbox"
              checked={templateOpts.includeAttributes}
              onChange={e => setTemplateOpts(prev => ({ ...prev, includeAttributes: e.target.checked }))}
            />
            Atributos padrão e nomes
          </label>
          <label className="component-checkbox">
            <input
              type="checkbox"
              checked={templateOpts.includeResources}
              onChange={e => setTemplateOpts(prev => ({ ...prev, includeResources: e.target.checked }))}
            />
            Recursos (nomes e máximos iniciais)
          </label>
        </fieldset>

        {mode === 'remote' && remoteSystems.length > 0 && (
          <div className="template-sync-actions">
            <div className="template-sync-row">
              <label>
                Atualizar padrão de um sistema da conta
                <select
                  id="template-target-system"
                  value={effectiveTargetSystemId}
                  onChange={e => setTemplateTargetId(e.target.value)}
                >
                  {remoteSystems.map(sys => (
                    <option key={sys.id} value={sys.id}>
                      {sys.title}
                      {sys.id === c.systemId ? ' (sistema desta ficha)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn btn--primary btn--sm"
                id="btn-save-to-system-default"
                disabled={templateBusy || !effectiveTargetSystemId}
                onClick={() => void handleUpdateSystemTemplate()}
              >
                {templateBusy ? 'Salvando…' : 'Salvar no padrão do sistema'}
              </button>
            </div>

            <div className="template-sync-row">
              <label>
                Ou criar novo sistema na conta com esta ficha
                <input
                  type="text"
                  id="template-new-system-title"
                  maxLength={120}
                  placeholder="Ex.: Meu Ordem Paranormal Custom"
                  value={newSystemTitle}
                  onChange={e => setNewSystemTitle(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                id="btn-create-system-from-sheet"
                disabled={templateBusy || !newSystemTitle.trim()}
                onClick={() => void handleCreateSystemFromSheet()}
              >
                Criar novo sistema
              </button>
            </div>
          </div>
        )}

        <div className="btn-row">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            id="btn-export-system-template"
            onClick={handleExportTemplateFile}
          >
            Exportar template do sistema (.json)
          </button>
        </div>

        <p className="rule-errors" role="alert" hidden={!templateError}>
          {templateError}
        </p>
        <p className="share-dialog-status" role="status" hidden={!templateFeedback}>
          {templateFeedback}
        </p>
      </section>

      <section
        className="panel codex-section"
        id="calculation-presets"
        aria-label="Presets de cálculo por classe"
      >
        <div className="panel__header">
          <h2 className="panel__title">Presets de cálculo (classes &amp; arquétipos)</h2>
        </div>
        <p>
          Salve conjuntos de cálculos de Vida, Mana, Sanidade, PE, CA e outros componentes para cada
          classe (ex.: <strong>Guerreiro</strong>, <strong>Mago</strong>, <strong>Combatente</strong>).
          Ao criar ou alternar personagens, aplique o preset em 1 clique — e salve no padrão do sistema acima
          para reutilizar em todas as fichas.
        </p>

        <CalculationPresetsEditor
          presets={c.calculations.presets || []}
          activePresetId={c.calculations.activePresetId}
          targetOptions={presetTargetOptions}
          attributeOptions={presetAttributeOptions}
          usesAttributeMods={c.calculations.attributeModifier?.mode !== 'none'}
          currentCustomRuleLabels={currentCustomRuleLabels}
          disabled={readOnly}
          canCaptureFromCurrent
          syncToSystem={autoSyncPresets}
          syncSystemTitle={mode === 'remote' && linkedSystem ? linkedSystem.title : undefined}
          onToggleSyncToSystem={setAutoSyncPresets}
          onSavePreset={handleSavePreset}
          onCaptureCurrent={handleCapturePreset}
          onApplyPreset={handleApplyPreset}
          onDeletePreset={handleDeletePreset}
        />

        <p className="rule-errors" role="alert" hidden={!presetError}>
          {presetError}
        </p>
        <p className="share-dialog-status" role="status" hidden={!presetFeedback}>
          {presetFeedback}
        </p>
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

      <section className="panel codex-section" id="proficiency-config" aria-label="Cálculo de proficiência">
        <div className="panel__header">
          <h2 className="panel__title">
            Cálculo de {label('indicator:proficiency', 'Proficiência')}
          </h2>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            id="btn-save-proficiency-rule"
            disabled={readOnly}
            onClick={handleSaveProficiency}
          >
            Salvar {label('indicator:proficiency', 'proficiência').toLowerCase()}
          </button>
        </div>
        <p>
          Configure como o bônus de {label('indicator:proficiency', 'proficiência')} escala com o{' '}
          {label('field:info.level', savedLeveling.label).toLowerCase()} (ex.: padrão D&amp;D, metade
          do nível, valor fixo ou fórmula personalizada). Esse valor alimenta salvaguardas, ataques e
          etapas de perícias que usam <code>PROFICIENCIA</code>.
        </p>
        <ProficiencyRuleEditor
          value={effectiveProfRule}
          levelLabel={label('field:info.level', savedLeveling.label)}
          proficiencyLabel={label('indicator:proficiency', 'Proficiência')}
          onChange={next => {
            setDraftProfRule(next);
            setProfDirty(true);
            setProfError('');
            setProfFeedback('');
          }}
          disabled={readOnly}
        />
        <p className="rule-errors" role="alert" hidden={!profError}>
          {profError}
        </p>
        <p className="share-dialog-status" role="status" hidden={!profFeedback}>
          {profFeedback}
        </p>
      </section>

      <section className="panel codex-section" id="leveling-config" aria-label="Sistema de nível e progressão">
        <div className="panel__header">
          <h2 className="panel__title">Sistema de nível, NEX &amp; brasão</h2>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            id="btn-save-leveling"
            disabled={readOnly}
            onClick={handleSaveLeveling}
          >
            Salvar progressão
          </button>
        </div>
        <p>
          Escolha se a ficha usa níveis tradicionais, degraus como <strong>NEX</strong> (subindo 1 nível
          de cálculo a cada 5%), ou nenhum sistema de nível/rank. Você também pode ocultar o brasão
          lateral e o campo de Rank aqui ou usando &ldquo;Remover componentes&rdquo;.
        </p>
        <LevelingConfigEditor
          value={effectiveLeveling}
          onChange={next => {
            setDraftLeveling(next);
            setLevelingDirty(true);
            setLevelingError('');
            setLevelingFeedback('');
          }}
          disabled={readOnly}
        />
        <p className="rule-errors" role="alert" hidden={!levelingError}>
          {levelingError}
        </p>
        <p className="share-dialog-status" role="status" hidden={!levelingFeedback}>
          {levelingFeedback}
        </p>
      </section>

      <section className="panel codex-section" id="critical-rule-config" aria-label="Condições de crítico">
        <div className="panel__header">
          <h2 className="panel__title">Condições de sucesso &amp; falha crítica</h2>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            id="btn-save-critical-rule"
            disabled={readOnly}
            onClick={handleSaveCritical}
          >
            Salvar regra de crítico
          </button>
        </div>
        <p>
          Defina a regra padrão de crítico desta ficha usando expressões declarativas seguras (ex.:{' '}
          <code>dado &gt;= 20</code>, <code>dado &gt;= margem_critico</code> ou{' '}
          <code>contar(6) &gt;= 2</code>). Rolagens individuais e armas podem sobrescrever esta regra.
        </p>
        <CriticalRuleEditor
          title="Regra padrão da ficha"
          value={effectiveCritical}
          onChange={next => {
            setDraftCritical(next);
            setCritDirty(true);
            setCritError('');
            setCritFeedback('');
          }}
          disabled={readOnly}
        />
        <p className="rule-errors" role="alert" hidden={!critError}>
          {critError}
        </p>
        <p className="share-dialog-status" role="status" hidden={!critFeedback}>
          {critFeedback}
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
              appearance={appearance}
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
