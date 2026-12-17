import React from 'react';
import {
  ATTRS,
  ATTR_LABELS,
  computeAttributeModifier,
  displayName,
  resolveTargetRollPlan,
  signed
} from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { CalculableLabel, ComponentRemoveButton } from '../../components/common/CalculableLabel.js';
import { ThemeSectionIcon } from '../../components/common/ThemeSectionIcon.js';

export const AttributesPanel: React.FC<{ layoutAttrs?: Record<string, string | undefined> }> = ({ layoutAttrs }) => {
  const { document: doc, calculated, store, readOnly, rollTarget } = useApp();
  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const sectionHidden = Boolean(appearance.components['section:attributes']?.hidden);
  const visibleCount = ATTRS.filter(key => !appearance.components[`attribute:${key}`]?.hidden).length;

  return (
    <section
      className="panel removable-component"
      id="attributes"
      data-layout-section="attributes"
      aria-label={displayName(c, appearance, 'section:attributes', 'Atributos')}
      data-component-hidden={sectionHidden ? '' : undefined}
      data-component-empty={visibleCount === 0 ? '' : undefined}
      {...layoutAttrs}
    >
      <div className="panel__header">
        <h2 className="panel__title" data-component-label="section:attributes">
          <ThemeSectionIcon category="attributes" />
          {displayName(c, appearance, 'section:attributes', 'Atributos')}
        </h2>
      </div>
      <div className="attr-grid" id="attr-grid" data-component-count={visibleCount}>
        {ATTRS.map(key => {
          const score = calculated.values[`attribute:${key}`];
          const rule = c.calculations.rules[`attribute:${key}`];
          const label = displayName(c, appearance, `attribute:${key}`, ATTR_LABELS[key]);
          const hideModifier = c.calculations.attributeModifier?.mode === 'none';
          const modVal = hideModifier ? null : computeAttributeModifier(score, c.calculations.attributeModifier);
          const tileHidden = Boolean(appearance.components[`attribute:${key}`]?.hidden);
          const isAuto = Boolean(rule && !['manual', 'default'].includes(rule.mode));
          const rollPlan = resolveTargetRollPlan(c, `attribute:${key}`, label);

          return (
            <div
              key={key}
              className="attr-tile removable-component component-removal-leaf"
              data-component-hidden={tileHidden ? '' : undefined}
            >
              <CalculableLabel componentId={`attribute:${key}`} fallback={ATTR_LABELS[key]} as="div" className="attr-tile__label" />
              <input
                className="attr-tile__score field-input mono"
                type="number"
                data-attr={key}
                aria-label={label}
                min={rule?.min}
                max={rule?.max}
                readOnly={readOnly || isAuto}
                value={score ?? ''}
                onChange={e => {
                  if (readOnly || isAuto) return;
                  const bonus = (calculated.values[`attribute:${key}`] ?? 0) - (calculated.baseValues[`attribute:${key}`] ?? 0);
                  store.dispatch('setAttribute', { key, value: Number(e.target.value) - bonus });
                }}
              />
              {!hideModifier && (
                <span className="attr-tile__mod" data-neg={modVal != null && modVal < 0}>
                  {score == null || modVal == null ? 'Erro' : signed(modVal)}
                </span>
              )}
              {rollPlan.canRoll && (
                <button
                  type="button"
                  className="roll-trigger-btn attr-tile__roll"
                  data-roll-target={`attribute:${key}`}
                  aria-label={`Rolar ${label}: ${rollPlan.formula}`}
                  title={`Rolar ${label} (${rollPlan.formula})`}
                  onClick={() => rollTarget(`attribute:${key}`, label)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 2 21 7v10l-9 5-9-5V7Z" />
                    <path d="M12 2v20M3 7l9 5 9-5" />
                  </svg>
                  <span>Rolar</span>
                </button>
              )}
              {calculated.errors[`attribute:${key}`] && (
                <small className="rule-errors">{calculated.errors[`attribute:${key}`]}</small>
              )}
              <ComponentRemoveButton componentId={`attribute:${key}`} fallback={ATTR_LABELS[key]} />
            </div>
          );
        })}
      </div>
      <ComponentRemoveButton componentId="section:attributes" fallback="Atributos" />
    </section>
  );
};
