import React from 'react';
import { displayName } from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { CalculableLabel, ComponentRemoveButton } from '../../components/common/CalculableLabel.js';

export const CharacteristicsPanel: React.FC<{ layoutAttrs?: Record<string, string | undefined> }> = ({
  layoutAttrs
}) => {
  const { document: doc, calculated } = useApp();
  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const list = c.calculations.characteristics;
  const sectionHidden = Boolean(appearance.components['section:characteristics']?.hidden);

  return (
    <section
      className="panel codex-section removable-component"
      id="characteristics-panel"
      data-layout-section="characteristics-panel"
      hidden={!list.length}
      data-component-hidden={sectionHidden ? '' : undefined}
      {...layoutAttrs}
    >
      <div className="panel__header">
        <h2 className="panel__title" data-component-label="section:characteristics">
          {displayName(c, appearance, 'section:characteristics', 'Características')}
        </h2>
      </div>
      <div className="calculation-list" id="characteristic-values">
        {list.map(item => {
          const id = `characteristic:${item.id}`;
          const labelId = `record:characteristics:${item.id}`;
          const cardHidden = Boolean(appearance.components[labelId]?.hidden);
          return (
            <article
              key={item.id}
              className="calculation-card removable-component component-removal-leaf"
              data-component-hidden={cardHidden ? '' : undefined}
            >
              <CalculableLabel componentId={labelId} fallback={item.name} as="h3" />
              <strong>{calculated.values[id] ?? 'Erro de cálculo'}</strong>
              {calculated.errors[id] && <p className="rule-errors">{calculated.errors[id]}</p>}
              <ComponentRemoveButton componentId={labelId} fallback={item.name} />
            </article>
          );
        })}
      </div>
      <ComponentRemoveButton componentId="section:characteristics" fallback="Características" />
    </section>
  );
};
