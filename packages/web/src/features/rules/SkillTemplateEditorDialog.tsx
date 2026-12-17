import React, { useEffect, useRef, useState } from 'react';
import {
  ABILITIES,
  SKILL_TEMPLATES,
  displayName,
  isComponentHidden,
  uid,
  type AbilityKey,
  type SkillTemplateRow
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { SkillTrainingStepsEditor } from './SkillTrainingStepsEditor.js';

export const SkillTemplateEditorDialog: React.FC = () => {
  const { skillTemplateOpen, setSkillTemplateOpen, document: doc, store } = useApp();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [editingId, setEditingId] = useState('dnd5e');
  const [systemTitle, setSystemTitle] = useState('Tabela 1');
  const [rows, setRows] = useState<SkillTemplateRow[]>([]);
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
      setError('');
      dialog.showModal();
    } else if (!skillTemplateOpen && dialog.open) {
      dialog.close();
    }
  }, [skillTemplateOpen, doc, store]);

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
          bonus: Number(step.bonus),
          ...(step.rollExpression?.trim() ? { rollExpression: step.rollExpression.trim() } : {})
        }))
      }));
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
          Personalize nomes, atributos, bônus e etapas de treinamento. Cada perícia pode ter sua
          própria sequência de etapas e valores, variando livremente entre sistemas.
        </p>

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
                skillKey={skill.key}
                skillName={skill.name}
                steps={skill.trainingSteps || []}
                onChange={nextSteps =>
                  setRows(prev =>
                    prev.map((r, i) => (i === index ? { ...r, trainingSteps: nextSteps } : r))
                  )
                }
                onApplyToAll={templateSteps =>
                  setRows(prev =>
                    prev.map(r => ({
                      ...r,
                      trainingSteps: templateSteps.map(step => ({ ...step }))
                    }))
                  )
                }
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
                trainingSteps: [{ id: uid('step'), name: 'Treinado', bonus: 2 }]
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
