import React from 'react';
import { THEME_ICONS, type IconCategoryKey, type ThemeIconId } from '@cheets/core';
import { useApp } from '../../context/AppContext.js';

export const ThemeSectionIcon: React.FC<{ category?: IconCategoryKey; iconId?: ThemeIconId; className?: string }> = ({
  category,
  iconId,
  className = 'theme-section-icon'
}) => {
  const { activeTheme } = useApp();
  const resolvedId = iconId ?? (category ? activeTheme.decorations.icons[category] : 'none');
  const spec = THEME_ICONS[resolvedId];
  if (!spec || !spec.paths) return null;

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      dangerouslySetInnerHTML={{ __html: spec.paths }}
    />
  );
};
