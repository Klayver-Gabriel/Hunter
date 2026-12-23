export type EquipmentUnlockMode =
  | 'always'
  | 'character_level'
  | 'mastery_level'
  | 'stage'
  | 'requirement';

export interface EquipmentRegionUnlock {
  mode: EquipmentUnlockMode;
  threshold?: number;
  useRawLevel?: boolean;
  requirementLabel?: string;
  unlocked?: boolean;
}

export interface EquipmentRegion {
  id: string;
  title: string;
  content: string;
  showAttachedModifications?: boolean;
  linkedModificationIds?: string[];
  hidden?: boolean;
  unlock: EquipmentRegionUnlock;
}

export const EQUIPMENT_REGION_LIMITS = Object.freeze({
  maxRegionsPerItem: 24,
  maxTitleLength: 80,
  maxContentLength: 4000,
  maxRequirementLength: 160
} as const);

const VALID_UNLOCK_MODES: readonly EquipmentUnlockMode[] = [
  'always',
  'character_level',
  'mastery_level',
  'stage',
  'requirement'
];

const ID_RE = /^[a-zA-Z0-9_-]{1,100}$/;
const isObj = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v);

export function validateEquipmentRegion(raw: unknown): EquipmentRegion {
  if (!isObj(raw)) {
    throw new Error('Região de equipamento inválida.');
  }
  if (
    typeof raw.id !== 'string' ||
    !ID_RE.test(raw.id) ||
    ['__proto__', 'constructor', 'prototype'].includes(raw.id)
  ) {
    throw new Error('Identificador de região de equipamento inválido.');
  }
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title || title.length > EQUIPMENT_REGION_LIMITS.maxTitleLength) {
    throw new Error(
      `Título da região deve ter entre 1 e ${EQUIPMENT_REGION_LIMITS.maxTitleLength} caracteres.`
    );
  }
  const content =
    typeof raw.content === 'string'
      ? raw.content.slice(0, EQUIPMENT_REGION_LIMITS.maxContentLength)
      : '';

  const rawUnlock = isObj(raw.unlock) ? raw.unlock : { mode: 'always' };
  const mode = (rawUnlock.mode ?? 'always') as EquipmentUnlockMode;
  if (!VALID_UNLOCK_MODES.includes(mode)) {
    throw new Error(`Regra de desbloqueio inválida na região "${title}".`);
  }

  const unlock: EquipmentRegionUnlock = { mode };
  if (mode === 'character_level' || mode === 'mastery_level' || mode === 'stage') {
    const threshold = Number(rawUnlock.threshold ?? 1);
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100000) {
      throw new Error(`Requisito numérico inválido na região "${title}".`);
    }
    unlock.threshold = threshold;
    if (mode === 'character_level' && rawUnlock.useRawLevel) {
      unlock.useRawLevel = true;
    }
  }
  if (typeof rawUnlock.requirementLabel === 'string' && rawUnlock.requirementLabel.trim()) {
    unlock.requirementLabel = rawUnlock.requirementLabel
      .trim()
      .slice(0, EQUIPMENT_REGION_LIMITS.maxRequirementLength);
  }
  if (mode === 'requirement' || mode === 'stage') {
    unlock.unlocked = Boolean(rawUnlock.unlocked);
  }

  let linkedModificationIds: string[] | undefined;
  if (Array.isArray(raw.linkedModificationIds)) {
    const unique = new Set<string>();
    for (const id of raw.linkedModificationIds) {
      if (typeof id === 'string' && ID_RE.test(id)) unique.add(id);
    }
    if (unique.size > 0) linkedModificationIds = [...unique];
  }

  return {
    id: raw.id,
    title,
    content,
    ...(raw.showAttachedModifications ? { showAttachedModifications: true } : {}),
    ...(linkedModificationIds ? { linkedModificationIds } : {}),
    ...(raw.hidden ? { hidden: true } : {}),
    unlock
  };
}

export function validateEquipmentRegionsList(raw: unknown): EquipmentRegion[] {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > EQUIPMENT_REGION_LIMITS.maxRegionsPerItem) {
    throw new Error(
      `Equipamento aceita no máximo ${EQUIPMENT_REGION_LIMITS.maxRegionsPerItem} regiões personalizadas.`
    );
  }
  const seen = new Set<string>();
  const list: EquipmentRegion[] = [];
  for (const item of raw) {
    const validated = validateEquipmentRegion(item);
    if (seen.has(validated.id)) {
      throw new Error('Identificador de região de equipamento duplicado.');
    }
    seen.add(validated.id);
    list.push(validated);
  }
  return list;
}

export interface EquipmentUnlockContext {
  effectiveLevel: number;
  rawLevel: number;
  levelLabel: string;
  levelUnit?: string;
  masteryLevel?: number;
  equipmentStage?: number;
}

export function evaluateEquipmentRegionUnlock(
  region: EquipmentRegion,
  ctx: EquipmentUnlockContext
): { unlocked: boolean; statusText: string } {
  const { unlock } = region;
  if (unlock.mode === 'always') {
    return { unlocked: true, statusText: 'Sempre disponível' };
  }
  if (unlock.mode === 'character_level') {
    const required = Number(unlock.threshold ?? 1);
    const current = unlock.useRawLevel ? ctx.rawLevel : ctx.effectiveLevel;
    const unit = unlock.useRawLevel ? (ctx.levelUnit || '') : '';
    const unlocked = current >= required;
    const label = unlock.requirementLabel || `${ctx.levelLabel} ${required}${unit}`;
    return {
      unlocked,
      statusText: unlocked ? `Desbloqueado (${label})` : `Requer ${label}`
    };
  }
  if (unlock.mode === 'mastery_level') {
    const required = Number(unlock.threshold ?? 1);
    const current = Number(ctx.masteryLevel ?? 1);
    const unlocked = current >= required;
    const label = unlock.requirementLabel || `Maestria ${required}`;
    return {
      unlocked,
      statusText: unlocked ? `Desbloqueado (${label})` : `Requer ${label}`
    };
  }
  if (unlock.mode === 'stage') {
    const required = Number(unlock.threshold ?? 1);
    const current = Number(ctx.equipmentStage ?? 0);
    const unlocked = Boolean(unlock.unlocked) || current >= required;
    const label = unlock.requirementLabel || `Etapa ${required}`;
    return {
      unlocked,
      statusText: unlocked ? `Desbloqueado (${label})` : `Requer ${label}`
    };
  }
  // mode === 'requirement'
  const label = unlock.requirementLabel || 'Requisito personalizado';
  const unlocked = Boolean(unlock.unlocked);
  return {
    unlocked,
    statusText: unlocked ? `Desbloqueado (${label})` : `Bloqueado · ${label}`
  };
}
