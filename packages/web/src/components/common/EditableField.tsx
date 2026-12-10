import React, { useEffect, useRef } from 'react';

interface EditableFieldProps {
  as?: 'h1' | 'span';
  className?: string;
  fieldPath: string;
  ariaLabel: string;
  value: string;
  placeholder?: string;
  readOnly?: boolean;
  onCommit: (nextValue: string) => void;
}

export const EditableField: React.FC<EditableFieldProps> = ({
  as = 'span',
  className = 'field-input',
  fieldPath,
  ariaLabel,
  value,
  placeholder = '',
  readOnly = false,
  onCommit
}) => {
  const ref = useRef<HTMLElement | null>(null);
  const displayValue = value === '' || value == null ? placeholder : value;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (document.activeElement !== el && el.textContent !== displayValue) {
      el.textContent = displayValue;
    }
  }, [displayValue]);

  const handleBlur = () => {
    const el = ref.current;
    if (!el || readOnly) return;
    const text = (el.textContent || '').trim();
    if (text !== value) onCommit(text);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      ref.current?.blur();
    }
  };

  const Tag = as;
  return (
    <Tag
      ref={ref as React.RefObject<never>}
      className={className}
      contentEditable={!readOnly}
      suppressContentEditableWarning
      data-field={fieldPath}
      data-placeholder={placeholder || undefined}
      aria-label={ariaLabel}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    >
      {displayValue}
    </Tag>
  );
};
