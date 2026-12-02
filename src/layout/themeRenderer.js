import { createIconSVG } from '../domain/themeIcons.js';
import {
  BODY_FONTS,
  DISPLAY_FONTS,
  MONO_FONTS,
  validateThemeBackgroundImage
} from '../domain/themeSchema.js';

const MANAGED_VARS = [
  '--void', '--void-deep', '--iron-panel', '--iron-panel-lt', '--iron-line', '--iron-line-lt',
  '--parchment', '--parchment-dim', '--parchment-faint', '--guild-gold', '--guild-gold-br',
  '--guild-gold-dim', '--on-gold', '--accent-cyan', '--accent-cyan-dim', '--surface-recessed',
  '--surface-hover', '--shadow-focus', '--font-display', '--font-body', '--font-mono',
  '--theme-font-size', '--theme-heading-weight', '--theme-letter-spacing', '--theme-radius',
  '--theme-border-style', '--theme-shadow', '--theme-density-pad', '--theme-density-gap',
  '--theme-page-bg', '--theme-surface-opacity', '--theme-state-focus', '--theme-state-selected',
  '--theme-state-disabled', '--theme-overlay-alpha'
];

const RADIUS_MAP = { sharp: '2px', soft: '8px', rounded: '14px', pill: '20px' };
const SPACING_MAP = { tight: '-0.015em', normal: '0em', wide: '0.055em' };
const SHADOW_MAP = {
  none: 'none',
  subtle: '0 8px 22px rgb(0 0 0 / 16%)',
  elevated: '0 16px 38px rgb(0 0 0 / 28%)',
  glow: '0 0 0 1px color-mix(in srgb, var(--accent-cyan) 28%, transparent), 0 14px 34px rgb(0 0 0 / 32%)'
};
const DENSITY_PAD = { compact: '12px', comfortable: '24px', spacious: '32px' };
const DENSITY_GAP = { compact: '10px', comfortable: '20px', spacious: '28px' };

const ICON_SLOTS = [
  { category: 'attributes', selector: '#attributes .panel__title' },
  { category: 'resources', selector: '#resources .panel__title' },
  { category: 'skills', selector: '#dnd-rules .panel__title' },
  { category: 'weapons', selector: '#armory .panel__title' },
  { category: 'powers', selector: '#tab-btn-powers' },
  { category: 'spells', selector: '#tab-btn-spells' },
  { category: 'journal', selector: '#tab-btn-journal' }
];

function contrastOnHex(hex) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.56 ? '#111a24' : '#fffdf6';
}

function ensureBackdrop() {
  let backdrop = document.getElementById('theme-backdrop');
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'theme-backdrop';
    backdrop.className = 'theme-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.hidden = true;
    document.body.prepend(backdrop);
  }
  return backdrop;
}

export function createThemeRenderer({ root = document.documentElement } = {}) {
  function clearCustomStyles() {
    for (const name of MANAGED_VARS) root.style.removeProperty(name);
    for (const attr of [
      'themeCustom', 'themeHeadingStyle', 'themeNumericStyle', 'themeSurface',
      'themeBorderStyle', 'themeAttrStyle', 'themeAttrIndicator', 'themeSkillStyle',
      'themeResourceBar', 'themeRecordStyle', 'themeTexture', 'themeOrnament'
    ]) {
      delete root.dataset[attr];
    }
    const backdrop = document.getElementById('theme-backdrop');
    if (backdrop) {
      backdrop.hidden = true;
      backdrop.style.removeProperty('background-image');
    }
  }

  function renderIcons(icons = {}) {
    document.querySelectorAll('.theme-section-icon').forEach(node => node.remove());
    for (const slot of ICON_SLOTS) {
      const target = document.querySelector(slot.selector);
      if (!target) continue;
      const svg = createIconSVG(icons[slot.category], 'theme-section-icon');
      if (svg) target.prepend(svg);
    }
  }

  function render(theme, { syncBaseTheme = false } = {}) {
    if (!theme) return;

    if (syncBaseTheme && (theme.baseTheme === 'light' || theme.baseTheme === 'dark')) {
      root.dataset.theme = theme.baseTheme;
    }

    const isDefaultCodex = theme.id === 'preset_codex' && theme.origin === 'builtin';
    if (isDefaultCodex) {
      clearCustomStyles();
      renderIcons({});
      return;
    }

    const { colors, typography } = theme.identity;
    const { global, attributes, skills, resources, records } = theme.components;
    const { icons, texture, ornament, backgroundImage, backgroundOverlay } = theme.decorations;

    const opacity = Number.isFinite(colors.surfaceOpacity) ? colors.surfaceOpacity : 100;
    const panelBg = opacity < 100
      ? `color-mix(in srgb, ${colors.surfaceBg} ${opacity}%, transparent)`
      : colors.surfaceBg;
    const panelLtBg = opacity < 100
      ? `color-mix(in srgb, ${colors.surfaceAltBg} ${opacity}%, transparent)`
      : colors.surfaceAltBg;

    root.dataset.themeCustom = 'true';
    root.dataset.themeHeadingStyle = typography.headingStyle;
    root.dataset.themeNumericStyle = typography.numericStyle;
    root.dataset.themeSurface = global.surfaceVariant;
    root.dataset.themeBorderStyle = global.borderStyle;
    root.dataset.themeAttrStyle = attributes.style;
    root.dataset.themeAttrIndicator = attributes.indicator;
    root.dataset.themeSkillStyle = skills.style;
    root.dataset.themeResourceBar = resources.barShape;
    root.dataset.themeRecordStyle = records.cardStyle;
    root.dataset.themeTexture = texture;
    root.dataset.themeOrnament = ornament;

    const vars = {
      '--void': colors.pageBg,
      '--void-deep': `color-mix(in srgb, ${colors.pageBg} 82%, #000000)`,
      '--iron-panel': panelBg,
      '--iron-panel-lt': panelLtBg,
      '--iron-line': colors.border,
      '--iron-line-lt': `color-mix(in srgb, ${colors.border} 65%, ${colors.textPrimary})`,
      '--parchment': colors.textPrimary,
      '--parchment-dim': colors.textSecondary,
      '--parchment-faint': `color-mix(in srgb, ${colors.textSecondary} 72%, ${colors.pageBg})`,
      '--guild-gold': colors.primary,
      '--guild-gold-br': colors.accent,
      '--guild-gold-dim': `color-mix(in srgb, ${colors.primary} 75%, ${colors.pageBg})`,
      '--on-gold': contrastOnHex(colors.primary),
      '--accent-cyan': colors.secondary,
      '--accent-cyan-dim': `color-mix(in srgb, ${colors.secondary} 75%, ${colors.pageBg})`,
      '--surface-recessed': `color-mix(in srgb, ${colors.pageBg} 78%, ${colors.surfaceBg})`,
      '--surface-hover': colors.stateHover,
      '--theme-state-focus': colors.stateFocus,
      '--theme-state-selected': colors.stateSelected,
      '--theme-state-disabled': colors.stateDisabled,
      '--shadow-focus': `0 0 0 3px color-mix(in srgb, ${colors.stateFocus} 38%, transparent)`,
      '--font-display': DISPLAY_FONTS[typography.displayFont] || DISPLAY_FONTS.alegreya,
      '--font-body': BODY_FONTS[typography.bodyFont] || BODY_FONTS.sourceSans,
      '--font-mono': MONO_FONTS[typography.monoFont] || MONO_FONTS.systemMono,
      '--theme-font-size': `${typography.baseSize}px`,
      '--theme-heading-weight': typography.headingWeight,
      '--theme-letter-spacing': SPACING_MAP[typography.letterSpacing] || '0em',
      '--theme-radius': RADIUS_MAP[global.radius] || '8px',
      '--theme-border-style': global.borderStyle === 'none' ? 'none' : global.borderStyle === 'dashed' ? 'dashed' : 'solid',
      '--theme-shadow': SHADOW_MAP[global.shadow] || SHADOW_MAP.subtle,
      '--theme-density-pad': DENSITY_PAD[global.density] || '24px',
      '--theme-density-gap': DENSITY_GAP[global.density] || '20px',
      '--theme-surface-opacity': `${opacity}%`,
      '--theme-overlay-alpha': `${Math.max(0, Math.min(92, Number(backgroundOverlay) || 0))}%`,
      '--theme-page-bg': colors.gradientEnabled
        ? `linear-gradient(${colors.gradientAngle}deg, ${colors.pageBg}, ${colors.gradientEnd})`
        : colors.pageBg
    };

    for (const [key, value] of Object.entries(vars)) {
      root.style.setProperty(key, value);
    }

    const backdrop = ensureBackdrop();
    const safeImg = backgroundImage ? validateThemeBackgroundImage(backgroundImage) : '';
    if (safeImg) {
      backdrop.style.backgroundImage = `url("${safeImg}")`;
      backdrop.hidden = false;
    } else {
      backdrop.style.removeProperty('background-image');
      backdrop.hidden = true;
    }

    renderIcons(icons);
  }

  return {
    render,
    refreshIcons: theme => renderIcons(theme?.decorations?.icons || {})
  };
}
