import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ABILITIES,
  SKILL_TEMPLATES,
  calculateCharacter,
  displayName,
  isComponentHidden,
  resolveLevelingConfig,
  signed,
  uid,
  type AbilityKey,
  type CalculationRule,
  type SkillTemplateRow,
  type SkillTrainingStep
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { ProficiencyRuleEditor } from '../customization/ProficiencyRuleEditor.js';
import { SkillTrainingStepsEditor } from './SkillTrainingStepsEditor.js';

export const SkillTemplateEditorDialog: React.FC = () => {
  const { skillTemplateOpen, setSkillTemplateOpen, document: doc, store } = useApp();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [editingId, setEditingId] = useState('dnd5e');
  const [systemTitle, setSystemTitle] = useState('Tabela 1');
  const [rows, setRows] = useState<SkillTemplateRow[]>([]);
  const [globalSteps, setGlobalSteps] = useState<SkillTrainingStep[]>([]);
  const [profRule, setProfRule] = useState<CalculationRule | undefined>(undefined);
  const [profDirty, setProfDirty] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (skillTemplateOpen && !dialog.open) {
      const c = doc.character;
      const activeId = c.skillTables.activeId;
      setEditingId(activeId);
      const profileTitle = store.getSystemProfiles().find(s => s.id === activeId)?.title;
      setSystemTitle(
        profileTitle ||
          c.systemTitle ||
          SKILL_TEMPLATES.find(t => t.id === activeId)?.name ||
          activeId
      );
      const list = (c.skillTables.templates[activeId] || []).map(skill => ({
        ...skill,
        name: displayName(c, doc.sheetAppearance, `skill:${skill.key}`, skill.name),
        trainingSteps: (skill.trainingSteps || []).map(step => ({ ...step }))
      }));
      setRows(list);
      setGlobalSteps((list[0]?.trainingSteps || []).map(step => ({ ...step })));
      const savedProf = c.calculations.rules['indicator:proficiency'];
      setProfRule(savedProf ? structuredClone(savedProf) : undefined);
      setProfDirty(false);
      setError('');
      dialog.showModal();
    } else if (!skillTemplateOpen && dialog.open) {
      dialog.close();
    }
  }, [skillTemplateOpen, doc, store]);

  const previewCharacter = useMemo(() => {
    if (!profDirty) return doc.character;
    const draft = structuredClone(doc.character);
    if (profRule && profRule.mode !== 'default') {
      draft.calculations.rules['indicator:proficiency'] = profRule;
    } else {
      delete draft.calculations.rules['indicator:proficiency'];
    }
    return draft;
  }, [doc.character, profDirty, profRule]);

  const currentProfPreview = useMemo(() => {
    try {
      const val = calculateCharacter(previewCharacter).values['indicator:proficiency'];
      return val != null && Number.isFinite(val) ? signed(val) : '—';
    } catch {
      return '—';
    }
  }, [previewCharacter]);

  const leveling = resolveLevelingConfig(doc.character.calculations.leveling);
  const levelLabel = displayName(doc.character, doc.sheetAppearance, 'field:info.level', leveling.label);
  const profLabel = displayName(doc.character, doc.sheetAppearance, 'indicator:proficiency', 'Proficiência');

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const skills = rows.map(row => ({
        key: row.key,
        name: row.name.trim(),
        ability: row.ability,
        bonus: Number(row.bonus),
        trainingSteps: (row.trainingSteps || []).map(step => ({
          id: step.id,
          name: step.name.trim(),
          bonus: Number(step.bonus) || 0,
          ...(step.bonusFormula?.trim() ? { bonusFormula: step.bonusFormula.trim() } : {}),
          ...(step.bonusFormula?.trim() && step.formulaScope === 'total'
            ? { formulaScope: 'total' as const }
            : {}),
          ...(step.rollExpression?.trim() ? { rollExpression: step.rollExpression.trim() } : {})
        }))
      }));
      if (profDirty) {
        store.dispatch('setCalculationRule', {
          target: 'indicator:proficiency',
          rule: profRule ?? { mode: 'default' }
        });
      }
      store.dispatch('saveSkillTemplate', { id: editingId, skills });
      setSkillTemplateOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="modal rules-dialog"
      id="skill-template-editor"
      aria-labelledby="skill-template-title"
      aria-describedby="skill-template-description"
      onClose={() => {
        setSkillTemplateOpen(false);
        document.getElementById('btn-edit-skill-template')?.focus();
      }}
    >
      <form id="skill-template-form" onSubmit={handleSubmit}>
        <h2 id="skill-template-title">Ajustar perícias — {systemTitle}</h2>
        <p id="skill-template-description">
          Personalize nomes, atributos, bônus, etapas de treinamento e o cálculo de {profLabel}.
          Cada etapa pode usar valor fixo, {profLabel}, metade do {levelLabel.toLowerCase()} ou o
          atributo da própria perícia.
        </p>

        <details className="prof-collapsible">
          <summary>
            <span>Cálculo de {profLabel}</span>
            <span className="prof-collapsible__badge">Atual: {currentProfPreview}</span>
          </summary>
          <div className="prof-collapsible__body">
            <ProficiencyRuleEditor
              compact
              value={profRule}
              levelLabel={levelLabel}
              proficiencyLabel={profLabel}
              onChange={next => {
                setProfRule(next);
                setProfDirty(true);
              }}
            />
          </div>
        </details>

        <SkillTrainingStepsEditor
          variant="global"
          skillKey="global"
          skillName={rows[0]?.name || 'Perícia'}
          sampleSkillName={rows[0]?.name || 'Perícia'}
          skillAbility={rows[0]?.ability || 'for'}
          steps={globalSteps}
          character={previewCharacter}
          appearance={doc.sheetAppearance}
          onChange={nextSteps => {
            setGlobalSteps(nextSteps);
            setRows(prev =>
              prev.map(r => ({
                ...r,
                trainingSteps: nextSteps.map(step => ({ ...step }))
              }))
            );
          }}
        />

        <div id="skill-template-rows">
          {rows.map((skill, index) => (
            <div className="skill-template-row" data-template-skill={skill.key} key={skill.key}>
              <label>
                Nome da perícia
                <input
                  data-skill-name=""
                  value={skill.name}
                  maxLength={120}
                  required
                  onChange={e => {
                    const val = e.target.value;
                    setRows(prev => prev.map((r, i) => (i === index ? { ...r, name: val } : r)));
                  }}
                />
              </label>
              <label>
                Atributo
                <select
                  data-skill-ability=""
                  value={skill.ability}
                  onChange={e => {
                    const val = e.target.value as AbilityKey;
                    setRows(prev => prev.map((r, i) => (i === index ? { ...r, ability: val } : r)));
                  }}
                >
                  {ABILITIES.filter(
                    a => a.key === skill.ability || !isComponentHidden(doc.character, doc.sheetAppearance, `attribute:${a.key}`)
                  ).map(a => (
                    <option key={a.key} value={a.key}>
                      {displayName(doc.character, doc.sheetAppearance, `attribute:${a.key}`, a.label)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Bônus manual
                <input
                  data-skill-bonus=""
                  type="number"
                  step="any"
                  value={skill.bonus}
                  required
                  onChange={e => {
                    const val = Number(e.target.value);
                    setRows(prev => prev.map((r, i) => (i === index ? { ...r, bonus: val } : r)));
                  }}
                />
              </label>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                data-remove-skill=""
                aria-label={`Remover perícia ${skill.name}`}
                onClick={() => setRows(prev => prev.filter((_, i) => i !== index))}
              >
                Remover
              </button>
              <SkillTrainingStepsEditor
                variant="skill"
                skillKey={skill.key}
                skillName={skill.name}
                skillAbility={skill.ability}
                steps={skill.trainingSteps || []}
                isCustomized={JSON.stringify(skill.trainingSteps || []) !== JSON.stringify(globalSteps)}
                character={previewCharacter}
                appearance={doc.sheetAppearance}
                onChange={nextSteps =>
                  setRows(prev =>
                    prev.map((r, i) => (i === index ? { ...r, trainingSteps: nextSteps } : r))
                  )
                }
                onApplyToAll={templateSteps => {
                  setGlobalSteps(templateSteps.map(step => ({ ...step })));
                  setRows(prev =>
                    prev.map(r => ({
                      ...r,
                      trainingSteps: templateSteps.map(step => ({ ...step }))
                    }))
                  );
                }}
              />
            </div>
          ))}
        </div>

        <button
          type="button"
          className="btn btn--ghost"
          id="skill-template-add"
          onClick={() =>
            setRows(prev => [
              ...prev,
              {
                key: uid(`custom_${editingId}`),
                name: 'Nova perícia',
                ability: 'int',
                bonus: 0,
                trainingSteps:
                  globalSteps.length > 0
                    ? globalSteps.map(step => ({ ...step }))
                    : [{ id: uid('step'), name: 'Treinado', bonus: 2 }]
              }
            ])
          }
        >
          + Adicionar perícia
        </button>

        <p className="rule-errors" id="skill-template-error" role="alert" hidden={!error}>
          {error}
        </p>

        <div className="modal__footer">
          <button
            type="button"
            className="btn btn--ghost"
            id="skill-template-cancel"
            onClick={() => setSkillTemplateOpen(false)}
          >
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary">
            Aplicar tabela
          </button>
        </div>
      </form>
    </dialog>
  );
};
