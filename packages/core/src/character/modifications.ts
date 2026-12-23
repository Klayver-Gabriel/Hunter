import { validateDiceExpression } from '../calculations/diceExpression.js';

export type ModificationRollScope =
  | 'all'
  | 'attack'
  | 'damage'
  | 'skill'
  | 'attribute'
  | 'save';

export type ModificationApplyMode = 'auto' | 'contextual';

export interface SheetModification {
  id: string;
  name: string;
  source: string;
  description: string;
  active: boolean;
  applyMode: ModificationApplyMode;
  numericBonus: number;
  diceExpression: string;
  rollScopes: ModificationRollScope[];
  attachedTargets: string[];
  armorClassBonus?: number;
}

export const MODIFICATION_LIMITS = Object.freeze({
  maxCount: 200,
  maxNameLength: 120,
  maxSourceLength: 80,
  maxDescriptionLength: 1000,
  maxTargetsPerMod: 40,
  maxNumericBonus: 10000
} as const);

const VALID_SCOPES: readonly ModificationRollScope[] = [
  'all',
  'attack',
  'damage',
  'skill',
  'attribute',
  'save'
];

const ID_RE = /^[a-zA-Z0-9_-]{1,100}$/;
const TARGET_RE = /^(?:global|metric:(?:armor|initiative)|(?:weapon|armor|skill|attribute|save):[a-zA-Z0-9_-]{1,100})$/;

const isObj = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v);

export function isValidModificationTarget(target: string): boolean {
  if (!TARGET_RE.test(target)) return false;
  return !['__proto__', 'constructor', 'prototype'].includes(target);
}

export function validateModification(raw: unknown): SheetModification {
  if (!isObj(raw)) {
    throw new Error('Modificação inválida.');
  }
  if (
    typeof raw.id !== 'string' ||
    !ID_RE.test(raw.id) ||
    ['__proto__', 'constructor', 'prototype'].includes(raw.id)
  ) {
    throw new Error('Identificador de modificação inválido.');
  }
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name || name.length > MODIFICATION_LIMITS.maxNameLength) {
    throw new Error(`Nome da modificação deve ter entre 1 e ${MODIFICATION_LIMITS.maxNameLength} caracteres.`);
  }
  const source = typeof raw.source === 'string' ? raw.source.trim().slice(0, MODIFICATION_LIMITS.maxSourceLength) : '';
  const description =
    typeof raw.description === 'string'
      ? raw.description.trim().slice(0, MODIFICATION_LIMITS.maxDescriptionLength)
      : '';
  const active = raw.active !== false;
  const applyMode: ModificationApplyMode =
    raw.applyMode === 'contextual' ? 'contextual' : 'auto';
  const numericBonus = Number(raw.numericBonus ?? 0);
  if (!Number.isFinite(numericBonus) || Math.abs(numericBonus) > MODIFICATION_LIMITS.maxNumericBonus) {
    throw new Error(
      `Bônus numérico da modificação "${name}" deve estar entre -${MODIFICATION_LIMITS.maxNumericBonus} e ${MODIFICATION_LIMITS.maxNumericBonus}.`
    );
  }
  const diceExpression = validateDiceExpression(raw.diceExpression ?? '', { allowEmpty: true });

  const rawScopes = Array.isArray(raw.rollScopes) && raw.rollScopes.length > 0 ? raw.rollScopes : ['all'];
  const scopesSet = new Set<ModificationRollScope>();
  for (const s of rawScopes) {
    if (!VALID_SCOPES.includes(s as ModificationRollScope)) {
      throw new Error(`Tipo de rolagem inválido na modificação "${name}".`);
    }
    scopesSet.add(s as ModificationRollScope);
  }

  const rawTargets = Array.isArray(raw.attachedTargets) ? raw.attachedTargets : [];
  if (rawTargets.length > MODIFICATION_LIMITS.maxTargetsPerMod) {
    throw new Error(`A modificação "${name}" aceita no máximo ${MODIFICATION_LIMITS.maxTargetsPerMod} alvos anexados.`);
  }
  const targetsSet = new Set<string>();
  for (const t of rawTargets) {
    if (typeof t !== 'string' || !isValidModificationTarget(t)) {
      throw new Error(`Alvo anexado inválido na modificação "${name}": ${String(t)}.`);
    }
    targetsSet.add(t);
  }

  let armorClassBonus: number | undefined;
  if (raw.armorClassBonus !== undefined && raw.armorClassBonus !== null && raw.armorClassBonus !== '') {
    const ac = Number(raw.armorClassBonus);
    if (!Number.isFinite(ac) || Math.abs(ac) > MODIFICATION_LIMITS.maxNumericBonus) {
      throw new Error(`Bônus de CA inválido na modificação "${name}".`);
    }
    if (ac !== 0) armorClassBonus = ac;
  }

  return {
    id: raw.id,
    name,
    source: source || 'Modificação',
    description,
    active,
    applyMode,
    numericBonus,
    diceExpression,
    rollScopes: [...scopesSet],
    attachedTargets: [...targetsSet],
    ...(armorClassBonus !== undefined ? { armorClassBonus } : {})
  };
}

export function validateModificationsList(raw: unknown): SheetModification[] {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > MODIFICATION_LIMITS.maxCount) {
    throw new Error(`Lista de modificações inválida (máximo ${MODIFICATION_LIMITS.maxCount}).`);
  }
  const seen = new Set<string>();
  const list: SheetModification[] = [];
  for (const item of raw) {
    const validated = validateModification(item);
    if (seen.has(validated.id)) {
      throw new Error('Identificador de modificação duplicado.');
    }
    seen.add(validated.id);
    list.push(validated);
  }
  return list;
}

export function modificationMatchesScope(
  mod: SheetModification,
  scope: ModificationRollScope
): boolean {
  if (!mod.rollScopes || mod.rollScopes.length === 0) return true;
  if (mod.rollScopes.includes('all')) return true;
  return mod.rollScopes.includes(scope);
}

/**
 * Resolves unique active modifications matching any of the given candidate targets and roll scope.
 * Deduplicates by modification id so a mod attached through multiple paths is never counted twice.
 */
export function resolveUniqueModifications(
  modifications: readonly SheetModification[] | undefined,
  candidateTargets: readonly string[],
  options: {
    scope?: ModificationRollScope;
    includeInactive?: boolean;
    applyMode?: ModificationApplyMode;
  } = {}
): SheetModification[] {
  if (!modifications || modifications.length === 0) return [];
  const targetSet = new Set(candidateTargets);
  const byId = new Map<string, SheetModification>();

  for (const mod of modifications) {
    if (!options.includeInactive && !mod.active) continue;
    if (options.applyMode && mod.applyMode !== options.applyMode) continue;
    if (options.scope && !modificationMatchesScope(mod, options.scope)) continue;
    const matchesTarget = mod.attachedTargets.some(t => targetSet.has(t));
    if (!matchesTarget) continue;
    if (!byId.has(mod.id)) {
      byId.set(mod.id, mod);
    }
  }

  return [...byId.values()];
}
