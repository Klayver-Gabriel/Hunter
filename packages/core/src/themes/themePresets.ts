import {
  createDefaultTheme,
  validateTheme,
  type ThemeColors,
  type ThemeComponents,
  type ThemeDecorations,
  type ThemeDefinition,
  type ThemeLayout,
  type ThemeTypography
} from './themeSchema.js';

export interface ColorPalette {
  readonly id: string;
  readonly name: string;
  readonly baseTheme: 'light' | 'dark';
  readonly colors: Partial<ThemeColors>;
}

export const COLOR_PALETTES: readonly ColorPalette[] = Object.freeze([
  {
    id: 'codex',
    name: 'Códice Noturno',
    baseTheme: 'dark',
    colors: {
      primary: '#c7a05a', secondary: '#6cb7c5', accent: '#f0ce82',
      pageBg: '#101722', surfaceBg: '#151f2b', surfaceAltBg: '#1c2937',
      textPrimary: '#e7edf0', textSecondary: '#bbc8d0', border: '#34485a',
      stateHover: '#263b4a', stateFocus: '#6cb7c5', stateSelected: '#1c2937',
      stateDisabled: '#687987', gradientEnabled: false, gradientAngle: 155, gradientEnd: '#0b121b'
    }
  },
  {
    id: 'minimal',
    name: 'Bruma Clara',
    baseTheme: 'light',
    colors: {
      primary: '#2c4a52', secondary: '#3f7882', accent: '#1e353b',
      pageBg: '#f4f6f7', surfaceBg: '#ffffff', surfaceAltBg: '#edf1f3',
      textPrimary: '#1a2830', textSecondary: '#51636e', border: '#cfd9de',
      stateHover: '#e7eef0', stateFocus: '#226f7b', stateSelected: '#e2eaec',
      stateDisabled: '#9aaab3', gradientEnabled: false, gradientAngle: 160, gradientEnd: '#e6ecee'
    }
  },
  {
    id: 'parchment',
    name: 'Pergaminho Antigo',
    baseTheme: 'light',
    colors: {
      primary: '#7c3f1d', secondary: '#3d6352', accent: '#9a5a26',
      pageBg: '#efe4cc', surfaceBg: '#f7efe0', surfaceAltBg: '#eadbc0',
      textPrimary: '#2f2116', textSecondary: '#5f4938', border: '#c4ab85',
      stateHover: '#e4d1b1', stateFocus: '#7c3f1d', stateSelected: '#e6d5b8',
      stateDisabled: '#9d886b', gradientEnabled: true, gradientAngle: 170, gradientEnd: '#e0cfa8'
    }
  },
  {
    id: 'crimson_iron',
    name: 'Ferro & Brasa',
    baseTheme: 'dark',
    colors: {
      primary: '#d4844a', secondary: '#c75159', accent: '#f0b878',
      pageBg: '#161214', surfaceBg: '#211a1d', surfaceAltBg: '#2c2226',
      textPrimary: '#f2e9e4', textSecondary: '#c7b8b2', border: '#4e3b40',
      stateHover: '#3a2b30', stateFocus: '#d4844a', stateSelected: '#322429',
      stateDisabled: '#756267', gradientEnabled: true, gradientAngle: 150, gradientEnd: '#0d090b'
    }
  },
  {
    id: 'cyber_neon',
    name: 'Neon Cyberpunk',
    baseTheme: 'dark',
    colors: {
      primary: '#ff3d9a', secondary: '#2be7ff', accent: '#ffe66d',
      pageBg: '#0b0a17', surfaceBg: '#141229', surfaceAltBg: '#1d1a3a',
      textPrimary: '#f0f4ff', textSecondary: '#a9b4da', border: '#38336e',
      stateHover: '#262152', stateFocus: '#2be7ff', stateSelected: '#211c48',
      stateDisabled: '#666393', gradientEnabled: true, gradientAngle: 140, gradientEnd: '#190b28'
    }
  },
  {
    id: 'high_fantasy',
    name: 'Arcano Real',
    baseTheme: 'dark',
    colors: {
      primary: '#e0b85c', secondary: '#89a7ff', accent: '#fae08c',
      pageBg: '#121529', surfaceBg: '#1a1f3a', surfaceAltBg: '#23294d',
      textPrimary: '#eef1fa', textSecondary: '#b9c2df', border: '#3e487a',
      stateHover: '#2d3563', stateFocus: '#e0b85c', stateSelected: '#262d55',
      stateDisabled: '#6d77a1', gradientEnabled: true, gradientAngle: 165, gradientEnd: '#0b0d1b'
    }
  }
]);

interface PresetSpec {
  id: string;
  name: string;
  description: string;
  baseTheme?: 'light' | 'dark';
  colors?: Partial<ThemeColors>;
  typography?: Partial<ThemeTypography>;
  components?: {
    global?: Partial<ThemeComponents['global']>;
    attributes?: Partial<ThemeComponents['attributes']>;
    skills?: Partial<ThemeComponents['skills']>;
    resources?: Partial<ThemeComponents['resources']>;
    records?: Partial<ThemeComponents['records']>;
  };
  decorations?: Omit<Partial<ThemeDecorations>, 'icons'> & { icons?: Partial<ThemeDecorations['icons']> };
  layout?: Partial<ThemeLayout>;
}

function buildPreset(spec: PresetSpec): ThemeDefinition {
  const base = createDefaultTheme({
    id: spec.id,
    name: spec.name,
    description: spec.description,
    author: 'Cheets',
    origin: 'builtin',
    baseTheme: spec.baseTheme || 'dark'
  });
  return validateTheme({
    ...base,
    identity: {
      colors: { ...base.identity.colors, ...(spec.colors || {}) },
      typography: { ...base.identity.typography, ...(spec.typography || {}) }
    },
    components: {
      global: { ...base.components.global, ...(spec.components?.global || {}) },
      attributes: { ...base.components.attributes, ...(spec.components?.attributes || {}) },
      skills: { ...base.components.skills, ...(spec.components?.skills || {}) },
      resources: { ...base.components.resources, ...(spec.components?.resources || {}) },
      records: { ...base.components.records, ...(spec.components?.records || {}) }
    },
    decorations: {
      ...base.decorations,
      ...(spec.decorations || {}),
      icons: { ...base.decorations.icons, ...(spec.decorations?.icons || {}) }
    },
    layout: { ...base.layout, ...(spec.layout || {}) }
  });
}

export const THEME_PRESETS: readonly ThemeDefinition[] = Object.freeze([
  buildPreset({
    id: 'preset_codex',
    name: 'Códice Padrão',
    description: 'Visual padrão do Cheets em azul-noturno e latão.',
    baseTheme: 'dark'
  }),
  buildPreset({
    id: 'preset_minimal',
    name: 'Minimalista',
    description: 'Superfícies claras e limpas, com bordas sutis e leitura direta.',
    baseTheme: 'light',
    colors: COLOR_PALETTES[1]!.colors,
    typography: { preset: 'modern', displayFont: 'sourceSans', bodyFont: 'sourceSans', headingWeight: '600', letterSpacing: 'tight' },
    components: {
      global: { radius: 'soft', borderStyle: 'subtle', shadow: 'none', density: 'compact', surfaceVariant: 'flat' },
      attributes: { style: 'minimal', indicator: 'plain' },
      skills: { style: 'compact' },
      resources: { barShape: 'slim' },
      records: { cardStyle: 'panel' }
    }
  }),
  buildPreset({
    id: 'preset_medieval',
    name: 'Medieval / Fantasia',
    description: 'Forja sombria com adornos rúnicos, tipografia clássica e tons de brasa.',
    baseTheme: 'dark',
    colors: COLOR_PALETTES[3]!.colors,
    typography: { preset: 'codex', displayFont: 'alegreya', bodyFont: 'sourceSans', headingWeight: '700' },
    components: {
      global: { radius: 'soft', borderStyle: 'solid', shadow: 'elevated', density: 'comfortable', surfaceVariant: 'panel' },
      attributes: { style: 'framed', indicator: 'circle' },
      skills: { style: 'grouped' },
      resources: { barShape: 'pill' },
      records: { cardStyle: 'bordered' }
    },
    decorations: {
      texture: 'grain',
      ornament: 'runic',
      icons: { attributes: 'crown', skills: 'compass', resources: 'heart', weapons: 'sword', powers: 'flame', spells: 'spark', journal: 'book' }
    }
  }),
  buildPreset({
    id: 'preset_futuristic',
    name: 'Dark / Futurista',
    description: 'Interface tática de alto contraste em ciano frio e cantos retos.',
    baseTheme: 'dark',
    colors: {
      primary: '#4ad7e8', secondary: '#6cb7c5', accent: '#8ff3ff',
      pageBg: '#090e14', surfaceBg: '#101822', surfaceAltBg: '#162230',
      textPrimary: '#e4f0f5', textSecondary: '#9ab3c2', border: '#274056',
      stateHover: '#1d2f40', stateFocus: '#4ad7e8', stateSelected: '#182838',
      stateDisabled: '#576d7d', gradientEnabled: true, gradientAngle: 160, gradientEnd: '#05080c'
    },
    typography: { preset: 'technical', displayFont: 'systemSans', bodyFont: 'sourceSans', headingStyle: 'uppercase', letterSpacing: 'wide', numericStyle: 'badge' },
    components: {
      global: { radius: 'sharp', borderStyle: 'solid', shadow: 'glow', density: 'compact', surfaceVariant: 'panel' },
      attributes: { style: 'framed', indicator: 'bracket' },
      skills: { style: 'striped' },
      resources: { barShape: 'segmented' },
      records: { cardStyle: 'modular' }
    },
    decorations: {
      texture: 'grid',
      ornament: 'brackets',
      icons: { attributes: 'gear', skills: 'eye', resources: 'spark', weapons: 'sword', powers: 'flame', spells: 'mandala', journal: 'book' }
    }
  }),
  buildPreset({
    id: 'preset_parchment',
    name: 'Pergaminho',
    description: 'Folio clássico em papel envelhecido, tinta sépia e divisórias tracejadas.',
    baseTheme: 'light',
    colors: COLOR_PALETTES[2]!.colors,
    typography: { preset: 'ancient', displayFont: 'georgia', bodyFont: 'georgia', headingWeight: '700', numericStyle: 'oldstyle' },
    components: {
      global: { radius: 'soft', borderStyle: 'dashed', shadow: 'subtle', density: 'comfortable', surfaceVariant: 'card' },
      attributes: { style: 'framed', indicator: 'circle' },
      skills: { style: 'striped' },
      resources: { barShape: 'sharp' },
      records: { cardStyle: 'bordered' }
    },
    decorations: {
      texture: 'parchment',
      ornament: 'diamond',
      icons: { attributes: 'shield', skills: 'compass', resources: 'heart', weapons: 'sword', powers: 'leaf', spells: 'rune', journal: 'book' }
    }
  }),
  buildPreset({
    id: 'preset_cyberpunk',
    name: 'Cyberpunk',
    description: 'Violeta noturno com acentos neon magenta e ciano e linhas de varredura.',
    baseTheme: 'dark',
    colors: COLOR_PALETTES[4]!.colors,
    typography: { preset: 'technical', displayFont: 'systemSans', bodyFont: 'sourceSans', headingStyle: 'uppercase', letterSpacing: 'wide', numericStyle: 'badge' },
    components: {
      global: { radius: 'sharp', borderStyle: 'solid', shadow: 'glow', density: 'comfortable', surfaceVariant: 'card' },
      attributes: { style: 'badge', indicator: 'bracket' },
      skills: { style: 'cards' },
      resources: { barShape: 'segmented' },
      records: { cardStyle: 'modular' }
    },
    decorations: {
      texture: 'scanlines',
      ornament: 'brackets',
      icons: { attributes: 'gear', skills: 'eye', resources: 'spark', weapons: 'sword', powers: 'flame', spells: 'rune', journal: 'book' }
    }
  }),
  buildPreset({
    id: 'preset_modern',
    name: 'Moderno',
    description: 'Cartões arredondados com elevação suave e espaçamento arejado.',
    baseTheme: 'light',
    colors: {
      primary: '#2563eb', secondary: '#0d9488', accent: '#1d4ed8',
      pageBg: '#eef2f6', surfaceBg: '#ffffff', surfaceAltBg: '#f5f8fb',
      textPrimary: '#182230', textSecondary: '#4b5a6e', border: '#d2dce6',
      stateHover: '#e8eef5', stateFocus: '#2563eb', stateSelected: '#e5edfa',
      stateDisabled: '#9aa8b8', gradientEnabled: false, gradientAngle: 160, gradientEnd: '#e3e9f0'
    },
    typography: { preset: 'modern', displayFont: 'sourceSans', bodyFont: 'sourceSans', headingWeight: '600' },
    components: {
      global: { radius: 'rounded', borderStyle: 'subtle', shadow: 'elevated', density: 'spacious', surfaceVariant: 'card' },
      attributes: { style: 'tile', indicator: 'pill' },
      skills: { style: 'cards' },
      resources: { barShape: 'pill' },
      records: { cardStyle: 'panel' }
    }
  }),
  buildPreset({
    id: 'preset_high_fantasy',
    name: 'High Fantasy',
    description: 'Índigo real e ouro luminoso com ornamentos em diamante e ícones místicos.',
    baseTheme: 'dark',
    colors: COLOR_PALETTES[5]!.colors,
    typography: { preset: 'codex', displayFont: 'alegreya', bodyFont: 'sourceSans', headingWeight: '700' },
    components: {
      global: { radius: 'rounded', borderStyle: 'solid', shadow: 'elevated', density: 'comfortable', surfaceVariant: 'card' },
      attributes: { style: 'framed', indicator: 'circle' },
      skills: { style: 'grouped' },
      resources: { barShape: 'pill' },
      records: { cardStyle: 'modular' }
    },
    decorations: {
      texture: 'runes',
      ornament: 'diamond',
      icons: { attributes: 'crown', skills: 'compass', resources: 'heart', weapons: 'sword', powers: 'spark', spells: 'mandala', journal: 'book' }
    }
  })
]);

export function findPreset(id: string): ThemeDefinition | null {
  return THEME_PRESETS.find(preset => preset.id === id) || null;
}
