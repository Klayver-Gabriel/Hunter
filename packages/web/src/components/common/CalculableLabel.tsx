import React from 'react';
import { displayName } from '@cheets/core';
import { useApp } from '../../context/AppContext.js';

interface CalculableLabelProps {
  componentId: string;
  fallback: string;
  as?: 'span' | 'label' | 'div' | 'h2' | 'h3';
  className?: string;
  prefix?: React.ReactNode;
  dataResName?: string;
}

export const CalculableLabel: React.FC<CalculableLabelProps> = ({
  componentId,
  fallback,
  as = 'span',
  className,
  prefix,
  dataResName
}) => {
  const { document: doc, calculableIds, openComponentEditor, readOnly } = useApp();
  const label = displayName(doc.character, doc.sheetAppearance, componentId, fallback);
  const isCalculable = calculableIds.has(componentId);

  const handleOpen = (event: React.SyntheticEvent) => {
    if (readOnly) return;
    event.preventDefault();
    event.stopPropagation();
    openComponentEditor(componentId);
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      handleOpen(event);
    }
  };

  const Tag = as;

  if (!isCalculable) {
    return (
      <Tag className={className} data-component-label={componentId} data-res-name={dataResName}>
        {prefix}
        {label}
      </Tag>
    );
  }

  return (
    <span className="calculation-caption">
      <Tag
        className={className}
        data-component-label={componentId}
        data-calculation-target={componentId}
        data-res-name={dataResName}
        tabIndex={0}
        role="button"
        aria-haspopup="dialog"
        title="Duplo clique ou Enter para configurar"
        onDoubleClick={handleOpen}
        onKeyDown={handleKeyDown}
      >
        {prefix}
        {label}
      </Tag>
      {!readOnly && (
        <button
          type="button"
          className="component-edit"
          data-edit-calculation={componentId}
          aria-label={`Configurar ${label}`}
          title={`Configurar ${label}`}
          onClick={handleOpen}
        />
      )}
    </span>
  );
};

export const ComponentRemoveButton: React.FC<{ componentId: string; fallback: string }> = ({
  componentId,
  fallback
}) => {
  const { document: doc, store, removingComponents, readOnly } = useApp();
  if (!removingComponents || readOnly) return null;
  const label = displayName(doc.character, doc.sheetAppearance, componentId, fallback);

  return (
    <button
      type="button"
      className="component-delete"
      data-remove-component={componentId}
      aria-label={`Remover ${label}`}
      title={`Remover ${label} da tela`}
      onClick={event => {
        event.preventDefault();
        event.stopPropagation();
        if (window.confirm(`Remover “${label}” da tela? Você poderá restaurar na central de componentes.`)) {
          store.setComponentHidden(componentId, true);
          document.getElementById('btn-remove-components')?.focus();
        }
      }}
    >
      ×
    </button>
  );
};
