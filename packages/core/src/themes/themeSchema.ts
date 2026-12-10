import { ICON_IDS, ICON_CATEGORIES, type IconCategoryKey, type ThemeIconId } from './themeIcons.js';

export const THEME_SCHEMA_VERSION = 1;
export const MAX_BACKGROUND_IMAGE_LENGTH = 350_000;
export const MAX_CUSTOM_THEMES = 50;

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const DATA_IMAGE_PATTERN = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const FONT_PRESETS = Object.freeze({
  codex: {
    label: 'Códice Clássico (Alegreya + Source Sans)',
    display: 'alegreya',
    body: 'sourceSans',
    mono: 'systemMono'
  },
  editorial: {
    label: 'Editorial Nobre (Serifada + Limpa)',
    display: 'alegreya',
    body: 'serifClean',
    mono: 'systemMono'
  },
  modern: {
    label: 'Moderno Neutro (Sans-serif)',
    display: 'sourceSans',
    body: 'sourceSans',
    mono: 'systemMono'
  },
  technical: {
    label: 'Futurista Técnico (Geométrica + Mono)',
    display: 'systemSans',
    body: 'sourceSans',
    mono: 'systemMono'
  },
  ancient: {
    label: 'Pergaminho Antigo (Clássica)',
    display: 'georgia',
    body: 'georgia',
    mono: 'systemMono'
  }
} as const);

export const DISPLAY_FONTS = Object.freeze({
  alegreya: '"Alegreya", Georgia, serif',
  sourceSans: '"Source Sans 3", "Segoe UI", sans-serif',
  georgia: 'Georgia, "Times New Roman", serif',
  systemSans: 'system-ui, -apple-system, "Segoe UI", sans-serif'
} as const);

export const BODY_FONTS = Object.freeze({
  sourceSans: '"Source Sans 3", "Segoe UI", sans-serif',
  alegreya: '"Alegreya", Georgia, serif',
  serifClean: 'Georgia, Cambria, "Times New Roman", serif',
  georgia: 'Georgia, "Times New Roman", serif',
  systemSans: 'system-ui, -apple-system, "Segoe UI", sans-serif'
} as const);

export const MONO_FONTS = Object.freeze({
  systemMono: 'ui-monospace, "SFMono-Regular", Consolas, monospace',
  courier: '"Courier New", Courier, monospace'
} as const);

export type FontPresetId = keyof typeof FONT_PRESETS;
export type DisplayFontId = keyof typeof DISPLAY_FONTS;
export type BodyFontId = keyof typeof BODY_FONTS;
export type MonoFontId = keyof typeof MONO_FONTS;

export interface LayoutSectionMeta {
  readonly id: string;
  readonly page: 'guild-card' | 'dnd-rules' | 'equipment';
  readonly label: string;
  readonly mandatory: boolean;
}

export const LAYOUT_SECTIONS: readonly LayoutSectionMeta[] = Object.freeze([
  { id: 'guild-card', page: 'guild-card', label: 'Identidade do personagem', mandatory: true },
  { id: 'attributes', page: 'guild-card', label: 'Atributos', mandatory: true },
  { id: 'resources', page: 'guild-card', label: 'Recursos', mandatory: true },
  { id: 'characteristics-panel', page: 'guild-card', label: 'Características calculadas', mandatory: false },
  { id: 'rule-saves', page: 'dnd-rules', label: 'Testes de resistência', mandatory: false },
  { id: 'rule-skills', page: 'dnd-rules', label: 'Perícias', mandatory: true },
  { id: 'equip-armor', page: 'equipment', label: 'Armadura equipada', mandatory: false },
  { id: 'equip-buffs', page: 'equipment', label: 'Efeitos ativos (Buffs)', mandatory: false }
]);

export const OVERVIEW_DEFAULT_ORDER = Object.freeze([
  'guild-card',
  'attributes',
  'resources',
  'characteristics-panel'
] as const);

export const OVERVIEW_COLUMNS = Object.freeze(['1fr 1.5fr', '1.2fr 1fr', '0.85fr 1.5fr', '1fr 1fr', '1fr'] as const);
export const RULES_COLUMNS = Object.freeze(['0.72fr 1.6fr', '1fr 1fr', '1.4fr 0.9fr', '1fr'] as const);
export const EQUIPMENT_COLUMNS = Object.freeze(['1fr 1fr', '1.35fr 0.9fr', '1fr'] as const);

export interface ThemeColors {
  primary: string;
  secondary: string;
  accent: string;
  pageBg: string;
  surfaceBg: string;
  surfaceAltBg: string;
  textPrimary: string;
  textSecondary: string;
  border: string;
  stateHover: string;
  stateFocus: string;
  stateSelected: string;
  stateDisabled: string;
  gradientEnabled: boolean;
  gradientAngle: number;
  gradientEnd: string;
  surfaceOpacity: number;
}

export interface ThemeTypography {
  preset: FontPresetId;
  displayFont: DisplayFontId;
  bodyFont: BodyFontId;
  monoFont: MonoFontId;
  baseSize: number;
  headingWeight: '500' | '600' | '700';
  headingStyle: 'normal' | 'uppercase' | 'italic';
  letterSpacing: 'tight' | 'normal' | 'wide';
  numericStyle: 'tabular' | 'oldstyle' | 'badge';
}

export interface ThemeComponents {
  global: {
    radius: 'sharp' | 'soft' | 'rounded' | 'pill';
    borderStyle: 'solid' | 'dashed' | 'subtle' | 'none';
    shadow: 'none' | 'subtle' | 'elevated' | 'glow';
    density: 'compact' | 'comfortable' | 'spacious';
    surfaceVariant: 'panel' | 'card' | 'flat';
  };
  attributes: {
    style: 'tile' | 'badge' | 'minimal' | 'framed';
    indicator: 'pill' | 'circle' | 'bracket' | 'plain';
  };
  skills: {
    style: 'grouped' | 'striped' | 'compact' | 'cards';
  };
  resources: {
    barShape: 'pill' | 'sharp' | 'segmented' | 'slim';
  };
  records: {
    cardStyle: 'panel' | 'modular' | 'bordered';
  };
}

export interface ThemeDecorations {
  icons: Record<IconCategoryKey, ThemeIconId>;
  texture: 'none' | 'grain' | 'grid' | 'parchment' | 'runes' | 'scanlines';
  ornament: 'none' | 'line' | 'diamond' | 'runic' | 'brackets';
  backgroundImage: string;
  backgroundOverlay: number;
}

export interface SectionPlacement {
  width: 'auto' | 'full' | 'half';
  hidden: boolean;
  collapsed: boolean;
  area: 'auto' | 'top' | 'left' | 'right' | 'bottom';
}

export interface VisualGroup {
  id: string;
  title: string;
  collapsed: boolean;
  sectionIds: string[];
}

export interface ThemeLayout {
  overviewOrder: string[];
  overviewColumns: (typeof OVERVIEW_COLUMNS)[number];
  rulesOrder: string[];
  rulesColumns: (typeof RULES_COLUMNS)[number];
  equipmentOrder: string[];
  equipmentColumns: (typeof EQUIPMENT_COLUMNS)[number];
  sectionPlacement: Record<string, SectionPlacement>;
  visualGroups: VisualGroup[];
  groupLabels: Record<string, string>;
}

export type ThemeOrigin = 'builtin' | 'custom' | 'imported';

export interface ThemeDefinition {
  schemaVersion: 1;
  id: string;
  name: string;
  description: string;
  author: string;
  origin: ThemeOrigin;
  baseTheme: 'light' | 'dark';
  createdAt: string;
  updatedAt: string;
  identity: {
    colors: ThemeColors;
    typography: ThemeTypography;
  };
  components: ThemeComponents;
  decorations: ThemeDecorations;
  layout: ThemeLayout;
}

const BASE_DARK_COLORS: Readonly<ThemeColors> = Object.freeze({
  primary: '#c7a05a',
  secondary: '#6cb7c5',
  accent: '#f0ce82',
  pageBg: '#101722',
  surfaceBg: '#151f2b',
  surfaceAltBg: '#1c2937',
  textPrimary: '#e7edf0',
  textSecondary: '#bbc8d0',
  border: '#34485a',
  stateHover: '#263b4a',
  stateFocus: '#6cb7c5',
  stateSelected: '#1c2937',
  stateDisabled: '#687987',
  gradientEnabled: false,
  gradientAngle: 155,
  gradientEnd: '#0b121b',
  surfaceOpacity: 100
});

const BASE_LIGHT_COLORS: Readonly<ThemeColors> = Object.freeze({
  primary: '#78591f',
  secondary: '#226f7b',
  accent: '#674f1e',
  pageBg: '#edf1f3',
  surfaceBg: '#fafbf8',
  surfaceAltBg: '#e7eef0',
  textPrimary: '#203540',
  textSecondary: '#425b67',
  border: '#afc0c6',
  stateHover: '#d9e5e9',
  stateFocus: '#226f7b',
  stateSelected: '#e7eef0',
  stateDisabled: '#8aa0aa',
  gradientEnabled: false,
  gradientAngle: 155,
  gradientEnd: '#dfe8eb',
  surfaceOpacity: 100
});

export function defaultColorsFor(baseTheme: 'light' | 'dark' = 'dark'): ThemeColors {
  return { ...(baseTheme === 'light' ? BASE_LIGHT_COLORS : BASE_DARK_COLORS) };
}

export function createDefaultTheme(overrides: Partial<ThemeDefinition> = {}): ThemeDefinition {
  const baseTheme: 'light' | 'dark' = overrides.baseTheme === 'light' ? 'light' : 'dark';
  const now = new Date().toISOString();
  return {
    schemaVersion: THEME_SCHEMA_VERSION,
    id: overrides.id || 'preset_codex',
    name: overrides.name || 'Códice Padrão',
    description: overrides.description || 'Visual padrão do Cheets em azul-noturno e latão.',
    author: overrides.author || 'Cheets',
    origin: overrides.origin || 'builtin',
    baseTheme,
    createdAt: overrides.createdAt || now,
    updatedAt: overrides.updatedAt || now,
    identity: {
      colors: defaultColorsFor(baseTheme),
      typography: {
        preset: 'codex',
        displayFont: 'alegreya',
        bodyFont: 'sourceSans',
        monoFont: 'systemMono',
        baseSize: 16,
        headingWeight: '600',
        headingStyle: 'normal',
        letterSpacing: 'normal',
        numericStyle: 'tabular'
      }
    },
    components: {
      global: {
        radius: 'soft',
        borderStyle: 'solid',
        shadow: 'subtle',
        density: 'comfortable',
        surfaceVariant: 'panel'
      },
      attributes: { style: 'tile', indicator: 'pill' },
      skills: { style: 'grouped' },
      resources: { barShape: 'pill' },
      records: { cardStyle: 'panel' }
    },
    decorations: {
      icons: Object.fromEntries(ICON_CATEGORIES.map(c => [c.key, 'none'])) as Record<IconCategoryKey, ThemeIconId>,
      texture: 'none',
      ornament: 'none',
      backgroundImage: '',
      backgroundOverlay: 68
    },
    layout: {
      overviewOrder: [...OVERVIEW_DEFAULT_ORDER],
      overviewColumns: '1fr 1.5fr',
      rulesOrder: ['rule-saves', 'rule-skills'],
      rulesColumns: '0.72fr 1.6fr',
      equipmentOrder: ['equip-armor', 'equip-buffs'],
      equipmentColumns: '1fr 1fr',
      sectionPlacement: {},
      visualGroups: [],
      groupLabels: {}
    }
  };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function assertSafeTree(value: unknown, maxDepth = 14, maxNodes = 10000): void {
  let count = 0;
  function visit(node: unknown, depth: number): void {
    if (depth > maxDepth || ++count > maxNodes) throw new Error('Estrutura de tema complexa demais.');
    if (!node || typeof node !== 'object') return;
    for (const [key, child] of Object.entries(node)) {
      if (FORBIDDEN_KEYS.has(key)) throw new Error('Propriedade proibida no tema.');
      visit(child, depth + 1);
    }
  }
  visit(value, 0);
}

function cleanText(value: unknown, maxLength: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  // eslint-disable-next-line no-control-regex
  const stripped = value.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  return stripped.slice(0, maxLength);
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.max(min, Math.min(max, num)));
}

function validHex(value: unknown, fallback: string, strict = false): string {
  if (typeof value === 'string' && HEX_COLOR_PATTERN.test(value.trim())) return value.trim().toLowerCase();
  if (strict && value != null) throw new Error('Cor inválida: use o formato #RRGGBB.');
  return fallback;
}

export function validateThemeBackgroundImage(value: unknown): string {
  if (value == null || value === '') return '';
  if (typeof value !== 'string' || value.length > MAX_BACKGROUND_IMAGE_LENGTH || !DATA_IMAGE_PATTERN.test(value)) {
    throw new Error('Imagem de fundo inválida ou acima do limite (máximo 250 KB em JPEG/PNG/WebP).');
  }
  return value;
}

function validateSectionPlacement(rawPlacement: unknown, strict: boolean): Record<string, SectionPlacement> {
  if (!isObject(rawPlacement)) return {};
  const result: Record<string, SectionPlacement> = {};
  const knownIds = new Set(LAYOUT_SECTIONS.map(s => s.id));
  const mandatoryIds = new Set(LAYOUT_SECTIONS.filter(s => s.mandatory).map(s => s.id));

  for (const [sectionId, cfg] of Object.entries(rawPlacement)) {
    if (!knownIds.has(sectionId) || !isObject(cfg)) {
      if (strict && !knownIds.has(sectionId) && !ID_PATTERN.test(sectionId)) {
        throw new Error('Seção de layout inválida.');
      }
      continue;
    }
    const width = pickEnum(cfg.width, ['auto', 'full', 'half'] as const, 'auto');
    const hidden = mandatoryIds.has(sectionId) ? false : Boolean(cfg.hidden);
    const collapsed = Boolean(cfg.collapsed);
    const area = pickEnum(cfg.area, ['auto', 'top', 'left', 'right', 'bottom'] as const, 'auto');
    result[sectionId] = { width, hidden, collapsed, area };
  }
  return result;
}

function validateVisualGroups(rawGroups: unknown, strict: boolean): VisualGroup[] {
  if (!Array.isArray(rawGroups)) return [];
  const overviewIds = new Set<string>(OVERVIEW_DEFAULT_ORDER);
  const seenGroupIds = new Set<string>();
  const usedSections = new Set<string>();
  const groups: VisualGroup[] = [];

  for (const item of rawGroups.slice(0, 12)) {
    if (!isObject(item)) {
      if (strict) throw new Error('Grupo visual inválido.');
      continue;
    }
    const id =
      typeof item.id === 'string' && ID_PATTERN.test(item.id) && !FORBIDDEN_KEYS.has(item.id)
        ? item.id
        : null;
    if (!id || seenGroupIds.has(id)) {
      if (strict) throw new Error('Identificador de grupo visual inválido ou duplicado.');
      continue;
    }
    seenGroupIds.add(id);
    const title = cleanText(item.title, 80, 'Grupo visual') || 'Grupo visual';
    const sectionIds: string[] = [];
    if (Array.isArray(item.sectionIds)) {
      for (const secId of item.sectionIds) {
        if (typeof secId === 'string' && overviewIds.has(secId) && !usedSections.has(secId)) {
          usedSections.add(secId);
          sectionIds.push(secId);
        }
      }
    }
    groups.push({ id, title, collapsed: Boolean(item.collapsed), sectionIds });
  }
  return groups;
}

function validateOrder(rawOrder: unknown, defaults: readonly string[]): string[] {
  if (!Array.isArray(rawOrder)) return [...defaults];
  const valid = new Set(defaults);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of rawOrder) {
    if (typeof id === 'string' && valid.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  for (const id of defaults) {
    if (!seen.has(id)) result.push(id);
  }
  return result;
}

export function validateTheme(
  raw: unknown,
  { strict = false, fallbackId }: { strict?: boolean; fallbackId?: string } = {}
): ThemeDefinition {
  assertSafeTree(raw);
  if (!isObject(raw)) throw new Error('Formato de tema inválido.');

  if (
    raw.schemaVersion != null &&
    (typeof raw.schemaVersion !== 'number' ||
      !Number.isInteger(raw.schemaVersion) ||
      raw.schemaVersion < 1 ||
      raw.schemaVersion > THEME_SCHEMA_VERSION)
  ) {
    throw new Error('Versão do schema de tema incompatível.');
  }

  const baseTheme: 'light' | 'dark' = raw.baseTheme === 'light' ? 'light' : 'dark';
  const defaults = createDefaultTheme({ baseTheme });

  let id = fallbackId || defaults.id;
  if (typeof raw.id === 'string' && ID_PATTERN.test(raw.id) && !FORBIDDEN_KEYS.has(raw.id)) {
    id = raw.id;
  } else if (strict && raw.id != null) {
    throw new Error('Identificador de tema inválido.');
  }

  const name = cleanText(raw.name, 80);
  if (!name && strict) {
    throw new Error('Informe um nome válido para o tema.');
  }

  const origin = pickEnum(raw.origin, ['builtin', 'custom', 'imported'] as const, 'custom');
  const rawIdentity = isObject(raw.identity) ? raw.identity : {};
  const rawColors = isObject(rawIdentity.colors) ? rawIdentity.colors : {};
  const rawTypo = isObject(rawIdentity.typography) ? rawIdentity.typography : {};

  const colorDefaults = defaultColorsFor(baseTheme);
  const colorKeys = [
    'primary',
    'secondary',
    'accent',
    'pageBg',
    'surfaceBg',
    'surfaceAltBg',
    'textPrimary',
    'textSecondary',
    'border',
    'stateHover',
    'stateFocus',
    'stateSelected',
    'stateDisabled',
    'gradientEnd'
  ] as const;

  const colors: ThemeColors = { ...colorDefaults };
  for (const key of colorKeys) {
    colors[key] = validHex(rawColors[key], colorDefaults[key], strict);
  }
  colors.gradientEnabled = Boolean(rawColors.gradientEnabled);
  colors.gradientAngle = clampNumber(rawColors.gradientAngle, 0, 360, colorDefaults.gradientAngle);
  colors.surfaceOpacity = clampNumber(rawColors.surfaceOpacity, 65, 100, colorDefaults.surfaceOpacity);

  const typography: ThemeTypography = {
    preset: pickEnum(rawTypo.preset, Object.keys(FONT_PRESETS) as FontPresetId[], defaults.identity.typography.preset),
    displayFont: pickEnum(
      rawTypo.displayFont,
      Object.keys(DISPLAY_FONTS) as DisplayFontId[],
      defaults.identity.typography.displayFont
    ),
    bodyFont: pickEnum(
      rawTypo.bodyFont,
      Object.keys(BODY_FONTS) as BodyFontId[],
      defaults.identity.typography.bodyFont
    ),
    monoFont: pickEnum(
      rawTypo.monoFont,
      Object.keys(MONO_FONTS) as MonoFontId[],
      defaults.identity.typography.monoFont
    ),
    baseSize: clampNumber(rawTypo.baseSize, 13, 20, defaults.identity.typography.baseSize),
    headingWeight: pickEnum(String(rawTypo.headingWeight ?? ''), ['500', '600', '700'] as const, defaults.identity.typography.headingWeight),
    headingStyle: pickEnum(rawTypo.headingStyle, ['normal', 'uppercase', 'italic'] as const, defaults.identity.typography.headingStyle),
    letterSpacing: pickEnum(rawTypo.letterSpacing, ['tight', 'normal', 'wide'] as const, defaults.identity.typography.letterSpacing),
    numericStyle: pickEnum(rawTypo.numericStyle, ['tabular', 'oldstyle', 'badge'] as const, defaults.identity.typography.numericStyle)
  };

  const rawComp = isObject(raw.components) ? raw.components : {};
  const rawGlobal = isObject(rawComp.global) ? rawComp.global : {};
  const rawAttr = isObject(rawComp.attributes) ? rawComp.attributes : {};
  const rawSkills = isObject(rawComp.skills) ? rawComp.skills : {};
  const rawRes = isObject(rawComp.resources) ? rawComp.resources : {};
  const rawRec = isObject(rawComp.records) ? rawComp.records : {};

  const components: ThemeComponents = {
    global: {
      radius: pickEnum(rawGlobal.radius, ['sharp', 'soft', 'rounded', 'pill'] as const, defaults.components.global.radius),
      borderStyle: pickEnum(rawGlobal.borderStyle, ['solid', 'dashed', 'subtle', 'none'] as const, defaults.components.global.borderStyle),
      shadow: pickEnum(rawGlobal.shadow, ['none', 'subtle', 'elevated', 'glow'] as const, defaults.components.global.shadow),
      density: pickEnum(rawGlobal.density, ['compact', 'comfortable', 'spacious'] as const, defaults.components.global.density),
      surfaceVariant: pickEnum(rawGlobal.surfaceVariant, ['panel', 'card', 'flat'] as const, defaults.components.global.surfaceVariant)
    },
    attributes: {
      style: pickEnum(rawAttr.style, ['tile', 'badge', 'minimal', 'framed'] as const, defaults.components.attributes.style),
      indicator: pickEnum(rawAttr.indicator, ['pill', 'circle', 'bracket', 'plain'] as const, defaults.components.attributes.indicator)
    },
    skills: {
      style: pickEnum(rawSkills.style, ['grouped', 'striped', 'compact', 'cards'] as const, defaults.components.skills.style)
    },
    resources: {
      barShape: pickEnum(rawRes.barShape, ['pill', 'sharp', 'segmented', 'slim'] as const, defaults.components.resources.barShape)
    },
    records: {
      cardStyle: pickEnum(rawRec.cardStyle, ['panel', 'modular', 'bordered'] as const, defaults.components.records.cardStyle)
    }
  };

  const rawDeco = isObject(raw.decorations) ? raw.decorations : {};
  const rawIcons = isObject(rawDeco.icons) ? rawDeco.icons : {};
  const icons = {} as Record<IconCategoryKey, ThemeIconId>;
  for (const cat of ICON_CATEGORIES) {
    icons[cat.key] = pickEnum(rawIcons[cat.key], ICON_IDS, 'none');
  }
  const decorations: ThemeDecorations = {
    icons,
    texture: pickEnum(rawDeco.texture, ['none', 'grain', 'grid', 'parchment', 'runes', 'scanlines'] as const, 'none'),
    ornament: pickEnum(rawDeco.ornament, ['none', 'line', 'diamond', 'runic', 'brackets'] as const, 'none'),
    backgroundImage: rawDeco.backgroundImage ? validateThemeBackgroundImage(rawDeco.backgroundImage) : '',
    backgroundOverlay: clampNumber(rawDeco.backgroundOverlay, 0, 92, defaults.decorations.backgroundOverlay)
  };

  const rawLayout = isObject(raw.layout) ? raw.layout : {};
  const rawLabels = isObject(rawLayout.groupLabels) ? rawLayout.groupLabels : {};
  const groupLabels: Record<string, string> = {};
  for (const [key, label] of Object.entries(rawLabels)) {
    if (ID_PATTERN.test(key) && !FORBIDDEN_KEYS.has(key)) {
      const cleaned = cleanText(label, 80);
      if (cleaned) groupLabels[key] = cleaned;
    }
  }

  const layout: ThemeLayout = {
    overviewOrder: validateOrder(rawLayout.overviewOrder, OVERVIEW_DEFAULT_ORDER),
    overviewColumns: pickEnum(rawLayout.overviewColumns, OVERVIEW_COLUMNS, defaults.layout.overviewColumns),
    rulesOrder: validateOrder(rawLayout.rulesOrder, ['rule-saves', 'rule-skills']),
    rulesColumns: pickEnum(rawLayout.rulesColumns, RULES_COLUMNS, defaults.layout.rulesColumns),
    equipmentOrder: validateOrder(rawLayout.equipmentOrder, ['equip-armor', 'equip-buffs']),
    equipmentColumns: pickEnum(rawLayout.equipmentColumns, EQUIPMENT_COLUMNS, defaults.layout.equipmentColumns),
    sectionPlacement: validateSectionPlacement(rawLayout.sectionPlacement, strict),
    visualGroups: validateVisualGroups(rawLayout.visualGroups, strict),
    groupLabels
  };

  return {
    schemaVersion: THEME_SCHEMA_VERSION,
    id,
    name: name || defaults.name,
    description: cleanText(raw.description, 300),
    author: cleanText(raw.author, 80) || 'Anônimo',
    origin,
    baseTheme,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : defaults.createdAt,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : defaults.updatedAt,
    identity: { colors, typography },
    components,
    decorations,
    layout
  };
}

export function sanitizeThemeForShare(
  theme: unknown,
  { name, description, author }: { name?: string; description?: string; author?: string } = {}
): ThemeDefinition {
  const clean = validateTheme(theme, { strict: false });
  return validateTheme(
    {
      ...clean,
      id: clean.id,
      name: name ?? clean.name,
      description: description ?? clean.description,
      author: author ?? clean.author,
      origin: 'imported'
    },
    { strict: true }
  );
}
