import React from 'react';
import { ATTRS, ATTR_LABELS, displayName, mod, modStr } from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { CalculableLabel, ComponentRemoveButton } from '../../components/common/CalculableLabel.js';
import { ThemeSectionIcon } from '../../components/common/ThemeSectionIcon.js';

export const AttributesPanel: React.FC<{ layoutAttrs?: Record<string, string | undefined> }> = ({ layoutAttrs }) => {
  const { document: doc, calculated, store, readOnly } = useApp();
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
          const modVal = mod(score ?? 10);
          const tileHidden = Boolean(appearance.components[`attribute:${key}`]?.hidden);
          const isAuto = Boolean(rule && !['manual', 'default'].includes(rule.mode));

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
              <span className="attr-tile__mod" data-neg={modVal < 0}>
                {score == null ? 'Erro' : modStr(score)}
              </span>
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
