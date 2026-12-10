import React, { useState } from 'react';
import { displayName, getCalculableComponents, percent } from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { CalculableLabel, ComponentRemoveButton } from '../../components/common/CalculableLabel.js';
import { ThemeSectionIcon } from '../../components/common/ThemeSectionIcon.js';

export const ResourcesPanel: React.FC<{ layoutAttrs?: Record<string, string | undefined> }> = ({ layoutAttrs }) => {
  const { document: doc, calculated, store, readOnly, selectPage } = useApp();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const c = doc.character;
  const appearance = doc.sheetAppearance;
  const components = getCalculableComponents(doc);
  const sectionHidden = Boolean(appearance.components['section:resources']?.hidden);
  const visibleCount = c.resources.filter(r => !appearance.components[`resource:${r.id}`]?.hidden).length;

  const updateResource = (id: string, key: 'current' | 'max', rawValue: string) => {
    if (readOnly) return;
    let value: string | number = rawValue;
    if (key === 'max') {
      const bonus = (calculated.values[`resource:${id}`] ?? 0) - (calculated.baseValues[`resource:${id}`] ?? 0);
      value = Number(rawValue) - bonus;
    }
    store.dispatch('setResource', { id, key, value });
  };

  const commitDraft = (id: string, key: 'current' | 'max', rawValue: string) => {
    const draftKey = `${key}:${id}`;
    setDrafts(prev => {
      if (!(draftKey in prev)) return prev;
      const next = { ...prev };
      delete next[draftKey];
      return next;
    });
    updateResource(id, key, rawValue);
  };

  return (
    <section
      className="panel removable-component"
      id="resources"
      data-layout-section="resources"
      aria-label={displayName(c, appearance, 'section:resources', 'Recursos')}
      data-component-hidden={sectionHidden ? '' : undefined}
      data-component-empty={visibleCount === 0 ? '' : undefined}
      {...layoutAttrs}
    >
      <div className="panel__header">
        <h2 className="panel__title" data-component-label="section:resources">
          <ThemeSectionIcon category="resources" />
          {displayName(c, appearance, 'section:resources', 'Recursos')}
        </h2>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          id="btn-add-resource"
          disabled={readOnly}
          onClick={() => store.dispatch('addResource')}
        >
          + Recurso
        </button>
      </div>

      <div className="resource-stack" id="resource-stack" data-component-count={visibleCount}>
        {c.resources.map(r => {
          const maximum = calculated.values[`resource:${r.id}`];
          const comp = components.find(item => item.id === `resource:${r.id}`);
          const automatic = !(comp?.inlineManual ?? true);
          const pct = percent(r.current, maximum ?? r.max);
          const typeClass = ['hp', 'atp', 'sanidade', 'evo'].includes(r.type)
            ? `resource--${r.type}`
            : 'resource--custom';
          const label = displayName(c, appearance, `resource:${r.id}`, r.name);
          const resHidden = Boolean(appearance.components[`resource:${r.id}`]?.hidden);
          const currentDraftKey = `current:${r.id}`;
          const maxDraftKey = `max:${r.id}`;
          const currentStr = currentDraftKey in drafts ? drafts[currentDraftKey]! : String(r.current);
          const maxStr = maxDraftKey in drafts ? drafts[maxDraftKey]! : (maximum == null ? '' : String(maximum));

          return (
            <div
              key={r.id}
              className={`resource ${typeClass} removable-component component-removal-leaf`}
              data-id={r.id}
              data-component-hidden={resHidden ? '' : undefined}
            >
              <div className="resource__head">
                <CalculableLabel
                  componentId={`resource:${r.id}`}
                  fallback={r.name}
                  as="span"
                  className="resource__name field-input"
                  dataResName={r.id}
                />
                <span className="resource__values">
                  <label className="resource-value">
                    <span className="resource-value__label">{label} atual</span>
                    <input
                      type="number"
                      className="field-input mono"
                      data-res-current={r.id}
                      readOnly={readOnly}
                      value={currentStr}
                      title={currentStr}
                      style={{ '--resource-value-width': `${Math.max(1, currentStr.length)}ch` } as React.CSSProperties}
                      onChange={e => {
                        if (readOnly) return;
                        setDrafts(prev => ({ ...prev, [currentDraftKey]: e.target.value }));
                      }}
                      onBlur={e => commitDraft(r.id, 'current', e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          commitDraft(r.id, 'current', e.currentTarget.value);
                        }
                      }}
                    />
                  </label>
                  <span>/</span>
                  <label className="resource-value">
                    <span className="resource-value__label">{label} máximo</span>
                    <input
                      type="number"
                      className="field-input mono"
                      data-res-max={r.id}
                      readOnly={readOnly || automatic}
                      title={automatic ? `Calculado automaticamente: ${maxStr}` : maxStr}
                      value={maxStr}
                      style={{ '--resource-value-width': `${Math.max(1, maxStr.length)}ch` } as React.CSSProperties}
                      onChange={e => {
                        if (readOnly || automatic) return;
                        setDrafts(prev => ({ ...prev, [maxDraftKey]: e.target.value }));
                      }}
                      onBlur={e => {
                        if (!automatic) commitDraft(r.id, 'max', e.target.value);
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && !automatic) {
                          commitDraft(r.id, 'max', e.currentTarget.value);
                        }
                      }}
                    />
                  </label>
                  {r.removable && (
                    <button
                      type="button"
                      className="resource__remove"
                      data-res-remove={r.id}
                      title="Remover"
                      disabled={readOnly}
                      onClick={() => {
                        try {
                          store.dispatch('removeResource', { id: r.id });
                        } catch (error) {
                          const errEl = document.getElementById('calculation-error');
                          if (errEl) errEl.textContent = error instanceof Error ? error.message : String(error);
                          selectPage('calculations', { focus: true, push: true });
                        }
                      }}
                    >
                      &times;
                    </button>
                  )}
                </span>
              </div>
              {calculated.errors[`resource:${r.id}`] && (
                <p className="rule-errors">{calculated.errors[`resource:${r.id}`]}</p>
              )}
              <div className="resource__track">
                <div className="resource__fill" style={{ width: `${pct}%` }} />
              </div>
              <ComponentRemoveButton componentId={`resource:${r.id}`} fallback={r.name} />
            </div>
          );
        })}
      </div>
      <ComponentRemoveButton componentId="section:resources" fallback="Recursos" />
    </section>
  );
};
