import React, { useEffect, useRef, useState } from 'react';

interface ExpandableTextProps {
  text: string;
  maxLines?: number;
  className?: string;
  expandLabel?: string;
  collapseLabel?: string;
}

/**
 * Displays descriptive text safely contained within its card or modal box.
 * Clamps overflowing text to `maxLines` with an inline "Ver mais / Mostrar menos" toggle
 * so long descriptions never break layout or overflow out of containers.
 */
export const ExpandableText: React.FC<ExpandableTextProps> = ({
  text,
  maxLines = 3,
  className = '',
  expandLabel = 'Ver mais',
  collapseLabel = 'Mostrar menos'
}) => {
  const textRef = useRef<HTMLParagraphElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [isTruncated, setIsTruncated] = useState(false);

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;

    const measure = () => {
      if (expanded) return;
      // Detect vertical overflow against clamped box height
      setIsTruncated(el.scrollHeight > el.clientHeight + 2);
    };

    measure();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => observer.disconnect();
    }
    return undefined;
  }, [text, maxLines, expanded]);

  if (!text) return null;

  return (
    <div className={`expandable-text${expanded ? ' is-expanded' : ''}`}>
      <p
        ref={textRef}
        className={`expandable-text__body ${className}`.trim()}
        style={
          expanded
            ? undefined
            : ({ '--clamp-lines': maxLines } as React.CSSProperties)
        }
      >
        {text}
      </p>
      {(isTruncated || expanded) && (
        <button
          type="button"
          className="expandable-text__toggle"
          aria-expanded={expanded}
          onClick={e => {
            e.stopPropagation();
            setExpanded(prev => !prev);
          }}
        >
          {expanded ? `${collapseLabel} ▴` : `${expandLabel} ▾`}
        </button>
      )}
    </div>
  );
};
