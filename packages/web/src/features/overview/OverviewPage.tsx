import React, { useState } from 'react';
import { ABILITIES, LAYOUT_SECTIONS, OVERVIEW_DEFAULT_ORDER } from '@cheets/core';
import { useApp } from '../../context/AppContext.js';
import { GuildCard } from './GuildCard.js';
import { AttributesPanel } from './AttributesPanel.js';
import { ResourcesPanel } from './ResourcesPanel.js';
import { CharacteristicsPanel } from './CharacteristicsPanel.js';

const MANDATORY_IDS = new Set(LAYOUT_SECTIONS.filter(s => s.mandatory).map(s => s.id));

export const OverviewPage: React.FC = () => {
  const { activePage, activeTheme, themeManager, document: doc } = useApp();
  const [localCollapsed, setLocalCollapsed] = useState<Record<string, boolean>>({});
  const appearance = doc.sheetAppearance;
  const attrsHidden =
    Boolean(appearance.components['section:attributes']?.hidden) ||
    ABILITIES.every(a => Boolean(appearance.components[`attribute:${a.key}`]?.hidden));
  const resHidden =
    Boolean(appearance.components['section:resources']?.hidden) ||
    doc.character.resources.every(r => Boolean(appearance.components[`resource:${r.id}`]?.hidden));
  const visibleGridCount = (attrsHidden ? 0 : 1) + (resHidden ? 0 : 1);

  const layout = activeTheme.layout;
  const placement = layout.sectionPlacement || {};
  const visualGroups = layout.visualGroups || [];
  const groupLabels = layout.groupLabels || {};

  const isDefaultOrder = JSON.stringify(layout.overviewOrder) === JSON.stringify(OVERVIEW_DEFAULT_ORDER);
  const hasCustomPlacement = Object.keys(placement).some(
    id =>
      (OVERVIEW_DEFAULT_ORDER as readonly string[]).includes(id) &&
      (placement[id]?.hidden ||
        placement[id]?.width !== 'auto' ||
        placement[id]?.area !== 'auto' ||
        placement[id]?.collapsed)
  );
  const isDefault =
    isDefaultOrder &&
    !hasCustomPlacement &&
    visualGroups.length === 0 &&
    layout.overviewColumns === '1fr 1.5fr';

  const layoutAttrsFor = (id: string): Record<string, string | undefined> => {
    const cfg = placement[id];
    const hidden = !MANDATORY_IDS.has(id) && Boolean(cfg?.hidden);
    return {
      'data-layout-hidden': hidden ? '' : undefined,
      'data-layout-width': cfg?.width && cfg.width !== 'auto' ? cfg.width : undefined,
      'data-layout-area': cfg?.area && cfg.area !== 'auto' ? cfg.area : undefined
    };
  };

  const renderSection = (id: string) => {
    const attrs = layoutAttrsFor(id);
    switch (id) {
      case 'guild-card':
        return <GuildCard key={id} layoutAttrs={attrs} />;
      case 'attributes':
        return <AttributesPanel key={id} layoutAttrs={attrs} />;
      case 'resources':
        return <ResourcesPanel key={id} layoutAttrs={attrs} />;
      case 'characteristics-panel':
        return <CharacteristicsPanel key={id} layoutAttrs={attrs} />;
      default:
        return null;
    }
  };

  if (isDefault) {
    return (
      <div
        className="sheet-page"
        id="page-guild-card"
        data-sheet-page="guild-card"
        aria-label="Visão geral"
        hidden={activePage !== 'guild-card'}
      >
        <GuildCard />
        <div
          className="sheet-grid"
          data-component-count={visibleGridCount}
          data-component-empty={visibleGridCount === 0 ? '' : undefined}
        >
          <AttributesPanel />
          <ResourcesPanel />
        </div>
        <CharacteristicsPanel />
      </div>
    );
  }

  const groupedIds = new Set(visualGroups.flatMap(g => g.sectionIds));
  const topSections: string[] = [];
  const gridSections: string[] = [];
  const bottomSections: string[] = [];

  for (const id of layout.overviewOrder) {
    if (groupedIds.has(id)) continue;
    const cfg = placement[id];
    const area =
      cfg?.area && cfg.area !== 'auto'
        ? cfg.area
        : id === 'guild-card'
          ? 'top'
          : id === 'characteristics-panel' && cfg?.width !== 'half'
            ? 'bottom'
            : 'grid';
    if (area === 'top') topSections.push(id);
    else if (area === 'bottom') bottomSections.push(id);
    else gridSections.push(id);
  }

  const handleToggleGroup = (groupId: string, currentCollapsed: boolean) => {
    const nextCollapsed = !currentCollapsed;
    setLocalCollapsed(prev => ({ ...prev, [groupId]: nextCollapsed }));
    if (activeTheme.origin !== 'builtin') {
      const updated = structuredClone(activeTheme);
      const group = updated.layout.visualGroups.find(g => g.id === groupId);
      if (group) {
        group.collapsed = nextCollapsed;
        themeManager.saveTheme(updated, { applyToCurrentSheet: false }).catch(() => {});
      }
    }
  };

  return (
    <div
      className="sheet-page"
      id="page-guild-card"
      data-sheet-page="guild-card"
      aria-label="Visão geral"
      hidden={activePage !== 'guild-card'}
    >
      <div id="overview-top" className="overview-slot" hidden={topSections.length === 0}>
        {topSections.map(renderSection)}
      </div>

      <div
        className="sheet-grid"
        style={{ '--overview-columns': layout.overviewColumns || '1fr 1.5fr' } as React.CSSProperties}
      >
        {gridSections.map(renderSection)}
        {visualGroups.map(group => {
          if (!group.sectionIds.length) return null;
          const collapsed = localCollapsed[group.id] ?? group.collapsed;
          const title = groupLabels[group.id] || group.title;
          return (
            <section className="theme-visual-group" data-visual-group-id={group.id} key={group.id}>
              <header className="theme-visual-group__header">
                <button
                  type="button"
                  className="theme-visual-group__toggle"
                  aria-expanded={!collapsed}
                  onClick={() => handleToggleGroup(group.id, collapsed)}
                >
                  <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M5 6l3 4 3-4" />
                  </svg>
                  <h3>{title}</h3>
                </button>
              </header>
              <div className="theme-visual-group__body" hidden={collapsed}>
                {group.sectionIds.map(renderSection)}
              </div>
            </section>
          );
        })}
      </div>

      <div id="overview-bottom" className="overview-slot" hidden={bottomSections.length === 0}>
        {bottomSections.map(renderSection)}
      </div>
    </div>
  );
};
