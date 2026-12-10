export const PROFILES = ['desktop', 'mobile'] as const;
export const THEMES = ['light', 'dark'] as const;

export type LayoutProfile = (typeof PROFILES)[number];
export type AppearanceTheme = (typeof THEMES)[number];

export interface ComponentColors {
  text?: string;
  background?: string;
  accent?: string;
}

export interface ComponentAppearance {
  hidden?: boolean;
  label?: string;
  colors?: Partial<Record<AppearanceTheme, ComponentColors>>;
}

export interface LayoutRect {
  parent: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SheetAppearance {
  version: 1;
  components: Record<string, ComponentAppearance>;
  layouts: Record<LayoutProfile, Record<string, LayoutRect>>;
}

export function createAppearance(): SheetAppearance {
  return { version: 1, components: {}, layouts: { desktop: {}, mobile: {} } };
}

const isObj = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const idPattern = /^[a-zA-Z0-9_.:-]{1,200}$/;

export function validId(id: unknown): id is string {
  return typeof id === 'string' && idPattern.test(id) && !['__proto__', 'prototype', 'constructor'].includes(id);
}

export function validateAppearance(input: unknown): SheetAppearance {
  if (input == null) return createAppearance();
  if (!isObj(input) || input.version !== 1 || !isObj(input.components) || !isObj(input.layouts)) {
    throw new Error('Aparência incompatível.');
  }
  const result = createAppearance();
  for (const [id, value] of Object.entries(input.components)) {
    if (!validId(id) || !isObj(value)) throw new Error('Componente inválido.');
    const target: ComponentAppearance = {};
    if ('hidden' in value) {
      if (typeof value.hidden !== 'boolean') throw new Error('Visibilidade inválida.');
      if (value.hidden) target.hidden = true;
    }
    if (value.label != null) {
      if (typeof value.label !== 'string' || value.label.length > 120 || !value.label.trim()) {
        throw new Error('Rótulo deve conter de 1 a 120 caracteres.');
      }
      target.label = value.label.trim();
    }
    if (value.colors != null) {
      if (!isObj(value.colors)) throw new Error('Cores inválidas.');
      target.colors = {};
      for (const theme of THEMES) {
        const colors = value.colors[theme];
        if (colors == null) continue;
        if (!isObj(colors)) throw new Error('Cores inválidas.');
        const themeColors: ComponentColors = {};
        for (const key of ['text', 'background', 'accent'] as const) {
          const color = colors[key];
          if (color == null || color === '') continue;
          if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) {
            throw new Error('Cor deve usar #RRGGBB.');
          }
          themeColors[key] = color;
        }
        target.colors[theme] = themeColors;
      }
    }
    result.components[id] = target;
  }
  for (const profile of PROFILES) {
    const layout = input.layouts[profile];
    if (!isObj(layout)) throw new Error('Layout inválido.');
    for (const [id, rect] of Object.entries(layout)) {
      if (!validId(id) || !isObj(rect) || (rect.parent !== 'root' && !validId(rect.parent))) {
        throw new Error('Posição inválida.');
      }
      for (const key of ['x', 'y', 'w', 'h'] as const) {
        if (typeof rect[key] !== 'number' || !Number.isFinite(rect[key])) {
          throw new Error('Posição deve conter números finitos.');
        }
      }
      const x = rect.x as number;
      const y = rect.y as number;
      const w = rect.w as number;
      const h = rect.h as number;
      if (x < 0 || y < 0 || w <= 0 || x + w > 100.001 || h < 24 || y > 100000 || h > 100000) {
        throw new Error('Posição fora dos limites.');
      }
      result.layouts[profile][id] = { parent: rect.parent as string, x, y, w, h };
    }
    for (const id of Object.keys(layout)) {
      const seen = new Set<string>([id]);
      let parent = result.layouts[profile][id]!.parent;
      while (result.layouts[profile][parent]) {
        if (seen.has(parent)) throw new Error('Layout contém ciclo.');
        seen.add(parent);
        parent = result.layouts[profile][parent]!.parent;
      }
    }
  }
  return result;
}
