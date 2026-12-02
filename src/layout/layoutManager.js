import { LAYOUT_SECTIONS, OVERVIEW_DEFAULT_ORDER } from '../domain/themeSchema.js';
import { escapeHTML } from './html.js';

const MANDATORY_IDS = new Set(LAYOUT_SECTIONS.filter(s => s.mandatory).map(s => s.id));

function ensureSectionMarkers() {
  const rulesLayout = document.querySelector('#dnd-rules .rules-layout');
  if (rulesLayout) {
    const first = rulesLayout.querySelector(':scope > div:not(.skills-column)');
    const skills = rulesLayout.querySelector(':scope > .skills-column');
    if (first && !first.dataset.layoutSection) first.dataset.layoutSection = 'rule-saves';
    if (skills && !skills.dataset.layoutSection) skills.dataset.layoutSection = 'rule-skills';
  }
  const equipLayout = document.querySelector('#equipment .equipment-layout');
  if (equipLayout) {
    const blocks = [...equipLayout.querySelectorAll(':scope > div')];
    if (blocks[0] && !blocks[0].dataset.layoutSection) blocks[0].dataset.layoutSection = 'equip-armor';
    if (blocks[1] && !blocks[1].dataset.layoutSection) blocks[1].dataset.layoutSection = 'equip-buffs';
  }
  for (const id of OVERVIEW_DEFAULT_ORDER) {
    const el = document.getElementById(id);
    if (el && !el.dataset.layoutSection) el.dataset.layoutSection = id;
  }
}

function getSectionElement(id) {
  return document.querySelector(`[data-layout-section="${CSS.escape(id)}"]`) || document.getElementById(id);
}

function clearElementLayout(el) {
  if (!el) return;
  el.removeAttribute('data-layout-hidden');
  el.removeAttribute('data-layout-width');
  el.removeAttribute('data-layout-area');
  el.removeAttribute('data-layout-collapsed');
}

export function createLayoutManager() {
  let activeLayout = null;
  let onToggleGroupCollapse = null;

  function applyPairLayout(containerSelector, order, columns, columnsVar, placement) {
    const container = document.querySelector(containerSelector);
    if (!container) return;
    if (columns) container.style.setProperty(columnsVar, columns);
    else container.style.removeProperty(columnsVar);

    for (const id of order) {
      const el = getSectionElement(id);
      if (!el) continue;
      const cfg = placement[id];
      const hidden = !MANDATORY_IDS.has(id) && Boolean(cfg?.hidden);
      el.toggleAttribute('data-layout-hidden', hidden);
      container.append(el);
    }
  }

  function applyOverviewLayout(layout) {
    const page = document.getElementById('page-guild-card');
    const sheetGrid = page?.querySelector('.sheet-grid');
    if (!page || !sheetGrid) return;

    const placement = layout.sectionPlacement || {};
    const visualGroups = layout.visualGroups || [];
    const groupLabels = layout.groupLabels || {};

    // Restore all overview sections before rearranging so existing wrappers can be removed cleanly.
    const sections = new Map();
    for (const id of OVERVIEW_DEFAULT_ORDER) {
      const el = getSectionElement(id);
      if (el) {
        clearElementLayout(el);
        sections.set(id, el);
        page.append(el);
      }
    }
    page.querySelectorAll('.theme-visual-group, #overview-top, #overview-bottom').forEach(node => node.remove());

    const isDefaultOrder = JSON.stringify(layout.overviewOrder) === JSON.stringify(OVERVIEW_DEFAULT_ORDER);
    const hasCustomPlacement = Object.keys(placement).some(id => OVERVIEW_DEFAULT_ORDER.includes(id)
      && (placement[id].hidden || placement[id].width !== 'auto' || placement[id].area !== 'auto' || placement[id].collapsed));
    const isDefault = isDefaultOrder && !hasCustomPlacement && visualGroups.length === 0 && layout.overviewColumns === '1fr 1.5fr';

    if (isDefault) {
      sheetGrid.style.removeProperty('--overview-columns');
      const guildCard = sections.get('guild-card');
      const attributes = sections.get('attributes');
      const resources = sections.get('resources');
      const characteristics = sections.get('characteristics-panel');
      if (guildCard) page.append(guildCard);
      page.append(sheetGrid);
      if (attributes) sheetGrid.append(attributes);
      if (resources) sheetGrid.append(resources);
      if (characteristics) page.append(characteristics);
      return;
    }

    sheetGrid.style.setProperty('--overview-columns', layout.overviewColumns || '1fr 1.5fr');
    const topSlot = document.createElement('div');
    topSlot.id = 'overview-top';
    topSlot.className = 'overview-slot';
    const bottomSlot = document.createElement('div');
    bottomSlot.id = 'overview-bottom';
    bottomSlot.className = 'overview-slot';

    page.append(topSlot, sheetGrid, bottomSlot);

    const groupedIds = new Set(visualGroups.flatMap(g => g.sectionIds));

    // Place ungrouped sections into top / grid / bottom slots in user-defined order.
    for (const id of layout.overviewOrder) {
      const el = sections.get(id);
      if (!el || groupedIds.has(id)) continue;
      const cfg = placement[id] || {};
      const hidden = !MANDATORY_IDS.has(id) && Boolean(cfg.hidden);
      el.toggleAttribute('data-layout-hidden', hidden);
      if (cfg.width && cfg.width !== 'auto') el.dataset.layoutWidth = cfg.width;
      if (cfg.area && cfg.area !== 'auto') el.dataset.layoutArea = cfg.area;

      const area = cfg.area || (id === 'guild-card' ? 'top' : id === 'characteristics-panel' && cfg.width !== 'half' ? 'bottom' : 'grid');
      if (area === 'top') topSlot.append(el);
      else if (area === 'bottom') bottomSlot.append(el);
      else sheetGrid.append(el);
    }

    // Build custom visual groups in bottomSlot (or spanning full width inside sheetGrid).
    for (const group of visualGroups) {
      const groupSections = group.sectionIds.map(id => sections.get(id)).filter(Boolean);
      if (!groupSections.length) continue;
      const wrapper = document.createElement('section');
      wrapper.className = 'theme-visual-group';
      wrapper.dataset.visualGroupId = group.id;
      const title = groupLabels[group.id] || group.title;
      wrapper.innerHTML = `
        <header class="theme-visual-group__header">
          <button type="button" class="theme-visual-group__toggle" aria-expanded="${String(!group.collapsed)}">
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5 6l3 4 3-4"/></svg>
            <h3>${escapeHTML(title)}</h3>
          </button>
        </header>
        <div class="theme-visual-group__body" ${group.collapsed ? 'hidden' : ''}></div>`;
      const body = wrapper.querySelector('.theme-visual-group__body');
      for (const el of groupSections) {
        const cfg = placement[el.dataset.layoutSection] || {};
        const hidden = !MANDATORY_IDS.has(el.dataset.layoutSection) && Boolean(cfg.hidden);
        el.toggleAttribute('data-layout-hidden', hidden);
        if (cfg.width && cfg.width !== 'auto') el.dataset.layoutWidth = cfg.width;
        body.append(el);
      }
      wrapper.querySelector('.theme-visual-group__toggle').addEventListener('click', () => {
        const nextCollapsed = !group.collapsed;
        group.collapsed = nextCollapsed;
        body.hidden = nextCollapsed;
        wrapper.querySelector('.theme-visual-group__toggle').setAttribute('aria-expanded', String(!nextCollapsed));
        onToggleGroupCollapse?.(group.id, nextCollapsed);
      });
      sheetGrid.append(wrapper);
    }

    topSlot.hidden = topSlot.children.length === 0;
    bottomSlot.hidden = bottomSlot.children.length === 0;
  }

  function apply(theme) {
    if (!theme?.layout) return;
    ensureSectionMarkers();
    activeLayout = structuredClone(theme.layout);

    applyOverviewLayout(activeLayout);
    applyPairLayout(
      '#dnd-rules .rules-layout',
      activeLayout.rulesOrder,
      activeLayout.rulesColumns,
      '--rules-columns',
      activeLayout.sectionPlacement || {}
    );
    applyPairLayout(
      '#equipment .equipment-layout',
      activeLayout.equipmentOrder,
      activeLayout.equipmentColumns,
      '--equipment-columns',
      activeLayout.sectionPlacement || {}
    );
  }

  return {
    apply,
    setOnToggleGroupCollapse(fn) { onToggleGroupCollapse = fn; },
    getActiveLayout: () => activeLayout
  };
}
