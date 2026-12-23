import React from 'react';
import {
  ABILITIES,
  SKILL_TEMPLATES,
  activeSkills,
  armorClassBreakdown,
  displayName,
  evaluateTrainingStepBonus,
  initiativeBreakdown,
  level,
  maxHpBreakdown,
  proficiency,
  resolveTargetRollPlan,
  saveBreakdown,
  signed,
  skillBreakdown
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { CalculableLabel, ComponentRemoveButton } from '../../components/common/CalculableLabel.js';
import { ThemeSectionIcon } from '../../components/common/ThemeSectionIcon.js';

export const RulesPage: React.FC = () => {
  const {
    activePage,
    mode,
    readOnly,
    document: doc,
    calculated,
    store,
    activeTheme,
    setSkillTemplateOpen,
    rollTarget
  } = useApp();

  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const isHidden = (id: string) => Boolean(appearance.components[id]?.hidden);
  const label = (id: string, fallback: string) => displayName(c, appearance, id, fallback);
  const hideAttrMod = c.calculations.attributeModifier?.mode === 'none';

  const ac = armorClassBreakdown(c);
  const initiative = initiativeBreakdown(c);
  const hp = maxHpBreakdown(c);
  const passive = calculated.values['metric:passive'];
  const vitality = c.dnd.vitality;

  const metrics = [
    {
      accent: 'armor',
      fallback: 'Classe de Armadura',
      value: Number.isFinite(ac.total) ? ac.total : 'Erro de cálculo',
      formula:
        ac.error ||
        (ac.configured
          ? 'Cálculo personalizado'
          : `${ac.base} base ${signed(ac.dex)} ${label('attribute:des', 'DES')} ${signed(ac.armor)} armadura ${signed(ac.shield)} escudo ${signed(ac.buffs)} buffs`)
    },
    {
      accent: 'initiative',
      fallback: 'Iniciativa',
      value: signed(initiative.total),
      formula:
        initiative.error ||
        (initiative.configured
          ? 'Cálculo personalizado'
          : `${label('attribute:des', 'DES')} ${signed(initiative.dex)} · buffs ${signed(initiative.buffs)} · talentos ${signed(initiative.feats)}`)
    },
    {
      accent: 'hp',
      fallback: 'Vida Máxima',
      value: hp.total ?? 'Erro',
      formula: hp.errors.length
        ? hp.errors.join(' · ')
        : hp.configured
          ? 'Cálculo personalizado · duplo clique para editar'
          : `1º nível ${hp.firstLevel} · ${Math.max(0, level(c) - 1)} × ${hp.laterPerLevel} ${signed(hp.feats)} talentos ${signed(hp.buffs)} buffs`
    },
    {
      accent: 'hitdie',
      fallback: 'Dados de Vida',
      value: vitality.hitDie,
      formula: `${vitality.hitDiceRemaining} restantes de ${level(c)}`
    },
    {
      accent: 'passive',
      fallback: 'Percepção Passiva',
      value: passive ?? 'Erro',
      formula: calculated.errors['metric:passive'] || '10 + Percepção'
    },
    {
      accent: 'dt',
      fallback: 'DT de magias',
      value: calculated.casting.value ?? 'Erro',
      formula: calculated.casting.error || 'Conjuração global'
    }
  ];

  const catalog = activeSkills(c);
  const currentId = mode === 'remote' ? c.systemId : c.skillTables.activeId;
  const profileTitle = store.getSystemProfiles().find(s => s.id === currentId)?.title;
  const templateTitle =
    profileTitle ||
    c.systemTitle ||
    SKILL_TEMPLATES.find(t => t.id === currentId)?.name ||
    currentId;

  const layout = activeTheme.layout;
  const placement = layout.sectionPlacement || {};
  const rulesOrder = layout.rulesOrder || ['rule-saves', 'rule-skills'];

  const savesBlock = (
    <div
      key="rule-saves"
      className="removable-component"
      data-layout-section="rule-saves"
      data-layout-hidden={placement['rule-saves']?.hidden ? '' : undefined}
      data-component-hidden={isHidden('subsection:saves') ? '' : undefined}
    >
      <h3 className="subsection-title" data-component-label="subsection:saves">
        {label('subsection:saves', 'Testes de Resistência')}
      </h3>
      <div className="save-grid" id="saving-throws">
        {ABILITIES.map(ability => {
          const result = saveBreakdown(c, ability.key);
          const saveLabel = label(`save:${ability.key}`, ability.label);
          const attrLabel = label(`attribute:${ability.key}`, ability.short);
          const rollPlan = resolveTargetRollPlan(c, `save:${ability.key}`, saveLabel);
          return (
            <div
              key={ability.key}
              className={`save-row removable-component component-removal-leaf${rollPlan.canRoll ? ' save-row--rollable' : ''}`}
              data-component-hidden={isHidden(`save:${ability.key}`) ? '' : undefined}
              title={
                hideAttrMod
                  ? `${saveLabel}: ${label('indicator:proficiency', 'proficiência')} ${signed(result.proficiency)}`
                  : `${saveLabel}: modificador ${signed(result.ability)} + ${label('indicator:proficiency', 'proficiência')} ${signed(result.proficiency)}`
              }
            >
              <input
                type="checkbox"
                aria-label={`${saveLabel}: proficiência`}
                data-save={ability.key}
                disabled={readOnly}
                checked={Boolean(c.dnd.saves[ability.key])}
                onChange={e => store.dispatch('setSave', { key: ability.key, value: e.target.checked })}
              />
              <CalculableLabel
                componentId={`save:${ability.key}`}
                fallback={attrLabel}
                as="span"
                className="save-row__ability"
              />
              <span className="save-row__parts">
                {result.configured
                  ? 'Cálculo personalizado'
                  : hideAttrMod
                    ? `${signed(result.proficiency)} ${label('indicator:proficiency', 'prof.')}`
                    : `${signed(result.ability)} atributo ${signed(result.proficiency)} ${label('indicator:proficiency', 'prof.')}`}
              </span>
              <strong>{signed(result.total)}</strong>
              {rollPlan.canRoll && (
                <button
                  type="button"
                  className="roll-trigger-btn"
                  data-roll-target={`save:${ability.key}`}
                  aria-label={`Rolar salvaguarda ${saveLabel}: ${rollPlan.formula}`}
                  title={`Rolar ${saveLabel} (${rollPlan.formula})`}
                  onClick={() => rollTarget(`save:${ability.key}`, `Salvaguarda · ${saveLabel}`)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 2 21 7v10l-9 5-9-5V7Z" />
                    <path d="M12 2v20M3 7l9 5 9-5" />
                  </svg>
                </button>
              )}
              {result.error && <small className="rule-errors calculation-row-error">{result.error}</small>}
              <ComponentRemoveButton componentId={`save:${ability.key}`} fallback={ability.label} />
            </div>
          );
        })}
      </div>
      <ComponentRemoveButton componentId="subsection:saves" fallback="Testes de Resistência" />
    </div>
  );

  const skillsBlock = (
    <div
      key="rule-skills"
      className="skills-column removable-component"
      data-layout-section="rule-skills"
      data-component-hidden={isHidden('subsection:skills') ? '' : undefined}
    >
      <h3 className="subsection-title" data-component-label="subsection:skills">
        {label('subsection:skills', 'Perícias')}
      </h3>
      <div className="skill-template-toolbar">
        <label id="skill-template-select-field" htmlFor="skill-template-select" hidden={mode === 'remote'}>
          Tabela de perícias{' '}
          <select
            id="skill-template-select"
            aria-describedby="skill-template-help"
            disabled={readOnly}
            value={c.skillTables.activeId}
            onChange={e => store.dispatch('switchSkillTemplate', { id: e.target.value })}
          >
            {SKILL_TEMPLATES.map(t => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          id="btn-edit-skill-template"
          disabled={readOnly}
          onClick={() => setSkillTemplateOpen(true)}
        >
          {mode === 'remote' ? 'Ajustar perícias' : 'Editar tabela'}
        </button>
      </div>
      <p className="skill-template-current" id="skill-template-current" aria-live="polite">
        Perícias de {templateTitle}
      </p>
      <p className="skill-template-help" id="skill-template-help">
        {mode === 'remote'
          ? 'O sistema define perícias e cálculos. Os ajustes desta tabela ficam apenas nesta ficha.'
          : 'Escolha uma tabela e personalize suas perícias, etapas de treinamento e bônus.'}
      </p>
      <div className="skill-legend">
        <span>● Treinamento</span>
        <span>Resultado</span>
      </div>
      <p id="skill-template-empty" hidden={catalog.length > 0}>
        Tabela vazia. Use Editar tabela para adicionar perícias.
      </p>
      <div className="skill-groups" id="skill-groups">
        {ABILITIES.map(ability => {
          const skills = catalog.filter(skill => skill.ability === ability.key);
          if (skills.length === 0) return null;
          const visibleSkills = skills.filter(s => !isHidden(`skill:${s.key}`)).length;
          return (
            <section
              key={ability.key}
              className="skill-group"
              data-component-empty={visibleSkills === 0 ? '' : undefined}
            >
              <h4>{label(`attribute:${ability.key}`, ability.label)}</h4>
              {skills.map(skill => {
                const state = c.dnd.skills[skill.key] || { trainingStepId: null };
                const steps = skill.trainingSteps || [];
                const activeIndex = state.trainingStepId
                  ? steps.findIndex(step => step.id === state.trainingStepId)
                  : -1;
                const activeStep = activeIndex >= 0 ? steps[activeIndex] : null;
                const result = skillBreakdown(c, skill);
                const totalBonus = result.external + result.mastery + result.manual;
                const skillLabel = label(`skill:${skill.key}`, skill.name);
                const trainingLabel = activeStep
                  ? `${activeStep.name} (${signed(result.training)})`
                  : `sem treinamento (${signed(result.training)})`;
                const rollPlan = resolveTargetRollPlan(c, `skill:${skill.key}`, skillLabel);
                return (
                  <div
                    key={skill.key}
                    className={`skill-row removable-component component-removal-leaf${rollPlan.canRoll ? ' skill-row--rollable' : ''}`}
                    data-component-hidden={isHidden(`skill:${skill.key}`) ? '' : undefined}
                    title={
                      hideAttrMod
                        ? `${skillLabel}: treinamento ${trainingLabel} + bônus manual ${signed(result.manual)} + bônus externo ${signed(result.external)} + maestria ${signed(result.mastery)}`
                        : `${skillLabel}: ${label(`attribute:${ability.key}`, ability.short)} ${signed(result.ability)} + treinamento ${trainingLabel} + bônus manual ${signed(result.manual)} + bônus externo ${signed(result.external)} + maestria ${signed(result.mastery)}`
                    }
                  >
                    <div
                      className="skill-training-dots"
                      role="group"
                      aria-label={`Etapas de treinamento de ${skillLabel}`}
                    >
                      {steps.length === 0 ? (
                        <span
                          className="skill-training-dots__none"
                          title="Sem etapas de treinamento configuradas"
                          aria-label={`${skillLabel}: sem etapas de treinamento configuradas`}
                        >
                          —
                        </span>
                      ) : (
                        steps.map((step, stepIndex) => {
                          const isSelected = activeIndex === stepIndex;
                          const isFilled = activeIndex >= 0 && stepIndex <= activeIndex;
                          const stepEval = evaluateTrainingStepBonus(c, step, stepIndex, skill.ability);
                          const stepBonusText = stepEval.isFormula
                            ? `${signed(stepEval.value)}${stepEval.replacesBase ? ' total' : ''} · ${step.bonusFormula}`
                            : signed(stepEval.value);
                          return (
                            <button
                              key={step.id}
                              type="button"
                              className={`training-dot${isFilled ? ' is-filled' : ''}${isSelected ? ' is-selected' : ''}`}
                              data-skill-step={skill.key}
                              data-step-id={step.id}
                              aria-pressed={isSelected}
                              aria-label={`${skillLabel}: ${step.name} (${stepBonusText})`}
                              title={`${step.name} (${stepBonusText})${isSelected ? ' — clique para desmarcar' : ''}`}
                              disabled={readOnly}
                              onClick={() =>
                                store.dispatch('setSkill', {
                                  key: skill.key,
                                  trainingStepId: isSelected ? null : step.id
                                })
                              }
                            >
                              <span aria-hidden="true">{isFilled ? '●' : '○'}</span>
                            </button>
                          );
                        })
                      )}
                    </div>
                    <CalculableLabel
                      componentId={`skill:${skill.key}`}
                      fallback={skill.name}
                      as="span"
                      className="skill-row__name"
                    />
                    <span className="skill-row__details">
                      <span className="skill-row__ability">
                        {label(`attribute:${ability.key}`, ability.short)}
                      </span>
                      {result.configured ? (
                        <span className="skill-row__external">Personalizado</span>
                      ) : totalBonus ? (
                        <span className="skill-row__external">{signed(totalBonus)} bônus</span>
                      ) : activeStep ? (
                        <span className="skill-row__stage" title={trainingLabel}>
                          {activeStep.name}
                        </span>
                      ) : (
                        <span />
                      )}
                    </span>
                    <strong>{signed(result.total)}</strong>
                    {rollPlan.canRoll && (
                      <button
                        type="button"
                        className="roll-trigger-btn"
                        data-roll-target={`skill:${skill.key}`}
                        aria-label={`Rolar ${skillLabel}: ${rollPlan.formula}`}
                        title={`Rolar ${skillLabel} (${rollPlan.formula})`}
                        onClick={() => rollTarget(`skill:${skill.key}`, skillLabel)}
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M12 2 21 7v10l-9 5-9-5V7Z" />
                          <path d="M12 2v20M3 7l9 5 9-5" />
                        </svg>
                      </button>
                    )}
                    {result.error && <small className="rule-errors calculation-row-error">{result.error}</small>}
                    <ComponentRemoveButton componentId={`skill:${skill.key}`} fallback={skill.name} />
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
      <ComponentRemoveButton componentId="subsection:skills" fallback="Perícias" />
    </div>
  );

  return (
    <div
      className="sheet-page"
      id="page-dnd-rules"
      data-sheet-page="dnd-rules"
      hidden={activePage !== 'dnd-rules'}
    >
      <section
        className="panel codex-section removable-component"
        id="dnd-rules"
        aria-label={label('section:dnd-rules', 'Perícias')}
        data-component-hidden={isHidden('section:dnd-rules') ? '' : undefined}
      >
        <div className="panel__header">
          <h2 className="panel__title" data-component-label="section:dnd-rules">
            <ThemeSectionIcon category="skills" />
            {label('section:dnd-rules', 'Perícias')}
          </h2>
          <div
            className="proficiency-badge removable-component component-removal-leaf"
            title="Calculado automaticamente pelo nível"
            data-component-hidden={isHidden('indicator:proficiency') ? '' : undefined}
          >
            <CalculableLabel componentId="indicator:proficiency" fallback="Proficiência" as="span" />{' '}
            <strong id="proficiency-value">{signed(proficiency(c))}</strong>
            <ComponentRemoveButton componentId="indicator:proficiency" fallback="Proficiência" />
          </div>
        </div>

        <div className="metric-grid" id="rule-metrics">
          {metrics.map(m => (
            <article
              key={m.accent}
              className={`metric-card metric-card--${m.accent} removable-component component-removal-leaf`}
              data-component-hidden={isHidden(`metric:${m.accent}`) ? '' : undefined}
            >
              <CalculableLabel
                componentId={`metric:${m.accent}`}
                fallback={m.fallback}
                as="span"
                className="metric-card__label"
              />
              <strong className="metric-card__value">{m.value}</strong>
              <span className="metric-card__formula">{m.formula}</span>
              <ComponentRemoveButton componentId={`metric:${m.accent}`} fallback={m.fallback} />
            </article>
          ))}
        </div>

        <div
          className="rules-layout"
          style={{ '--rules-columns': layout.rulesColumns || '0.72fr 1.6fr' } as React.CSSProperties}
        >
          {rulesOrder.map(id => (id === 'rule-saves' ? savesBlock : skillsBlock))}
        </div>
        <ComponentRemoveButton componentId="section:dnd-rules" fallback="Perícias" />
      </section>
    </div>
  );
};
