import {
  createDefault,
  createSkillState,
  createSaveState,
  ATTRS,
  uid,
  type Character,
  type Armor,
  type Weapon,
  type Resource,
  type PowerGroup,
  type RecordEntry,
  type Buff
} from '../character/character.js';
import { createCalculations, createTemporal, validateCalculations } from '../calculations/calculations.js';
import {
  assertCalculations,
  characterLevel,
  baseValue,
  calculateCharacter,
  type AssertCalculationsOptions
} from '../calculations/characterCalculator.js';
import * as D from '../character/catalog.js';
import {
  defaultTrainingStepsForTemplate,
  initializeSkillTables,
  migrateLegacySkillState
} from '../character/skillTemplates.js';
import { legacySystemOverrides } from '../systems/gameSystems.js';
import { restoreDndProfile } from './retiredSystemProfiles.js';
import { validateEquipmentPhoto, validatePhotoDataUrl } from '../character/equipmentPhoto.js';
import { validateEquipmentRegionsList } from '../character/equipmentRegions.js';
import { validateModificationsList } from '../character/modifications.js';
import { validateWeaponAttackRollConfig, validateWeaponDamageRollConfig } from '../calculations/diceExpression.js';

export function migrateCharacter(rawInput: unknown, options: AssertCalculationsOptions = {}): Character {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    throw new Error('Formato de ficha inválido.');
  }
  let raw = restoreDndProfile(rawInput as Record<string, unknown>);

  if (raw.schemaVersion != null && ![1, 2, 3, 5, 6].includes(raw.schemaVersion as number)) {
    throw new Error('Versão de ficha incompatível.');
  }
  for (const key of ['info', 'attributes', 'equipment', 'dnd', 'library', 'meta', 'masteries'] as const) {
    if (raw[key] != null && (typeof raw[key] !== 'object' || Array.isArray(raw[key]))) {
      throw new Error(`Campo inválido: ${key}`);
    }
  }
  if (!['info', 'attributes', 'equipment', 'resources'].some(key => Object.hasOwn(raw, key))) {
    throw new Error('O arquivo não contém uma ficha.');
  }
  raw = structuredClone(raw);
  const defaults = createDefault();
  const sourceLibrary = (raw.library && typeof raw.library === 'object' ? raw.library : {}) as Record<string, unknown>;
  const weapons: Weapon[] = Array.isArray(sourceLibrary.weapons) ? [...(sourceLibrary.weapons as Weapon[])] : [];
  const armors: Armor[] = Array.isArray(sourceLibrary.armors) ? [...(sourceLibrary.armors as Armor[])] : [];
  const sourceEquipment = (raw.equipment && typeof raw.equipment === 'object' ? raw.equipment : {}) as Record<string, unknown>;

  // Compatibilidade com a reserva `equipment.weapon` do schema v1.
  if (sourceEquipment.weapon && typeof sourceEquipment.weapon === 'object') {
    const w = sourceEquipment.weapon as Record<string, unknown>;
    const legacyWeapon = { ...w, id: (w.id as string) || uid('weapon') } as unknown as Weapon;
    if (!weapons.some(weapon => weapon.id === legacyWeapon.id)) weapons.push(legacyWeapon);
    sourceEquipment.weaponId = legacyWeapon.id;
  }

  const sourceDnd = (raw.dnd && typeof raw.dnd === 'object' ? raw.dnd : {}) as Record<string, unknown>;
  const sourceSkills = (sourceDnd.skills && typeof sourceDnd.skills === 'object'
    ? sourceDnd.skills
    : {}) as Record<string, unknown>;
  const skills = { ...createSkillState(), ...sourceSkills } as Character['dnd']['skills'];

  const saves = createSaveState();
  const sourceSaves = (sourceDnd.saves && typeof sourceDnd.saves === 'object'
    ? sourceDnd.saves
    : {}) as Record<string, unknown>;
  ATTRS.forEach(ability => {
    saves[ability] = Boolean(sourceSaves[ability]);
  });
  const sourceVitality = (sourceDnd.vitality && typeof sourceDnd.vitality === 'object'
    ? sourceDnd.vitality
    : {}) as Record<string, unknown>;
  const legacyHitDie = Number(String(sourceVitality.hitDie || defaults.dnd.vitality.hitDie).replace(/\D/g, '')) || 10;
  const vitality = {
    ...defaults.dnd.vitality,
    ...sourceVitality,
    firstLevelFormula: (sourceVitality.firstLevelFormula as string) || `${legacyHitDie} + CON`,
    laterLevelFormula: (sourceVitality.laterLevelFormula as string) || `${Math.floor(legacyHitDie / 2) + 1} + CON`
  };

  const migrated = {
    ...defaults,
    ...raw,
    schemaVersion: 6,
    calculations: (raw.calculations as Character['calculations']) ?? createCalculations(),
    temporal: (raw.temporal as Character['temporal']) ?? createTemporal(),
    info: { ...defaults.info, ...((raw.info as Record<string, unknown>) || {}) },
    attributes: { ...defaults.attributes, ...((raw.attributes as Record<string, unknown>) || {}) },
    resources: Array.isArray(raw.resources) ? (raw.resources as Resource[]) : defaults.resources,
    powers: Array.isArray(raw.powers) ? (raw.powers as RecordEntry[]) : [],
    powerGroups: Array.isArray(raw.powerGroups) ? (raw.powerGroups as PowerGroup[]) : [],
    spells: Array.isArray(raw.spells) ? (raw.spells as RecordEntry[]) : [],
    journal: Array.isArray(raw.journal) ? (raw.journal as RecordEntry[]) : [],
    dnd: {
      ...sourceDnd,
      skills,
      saves,
      armor: { ...defaults.dnd.armor, ...((sourceDnd.armor as Record<string, unknown>) || {}) },
      initiative: { ...defaults.dnd.initiative, ...((sourceDnd.initiative as Record<string, unknown>) || {}) },
      vitality
    },
    equipment: {
      ...defaults.equipment,
      ...sourceEquipment,
      weaponId: (sourceEquipment.weaponId as string | null) || null,
      armor: { ...defaults.equipment.armor, ...((sourceEquipment.armor as Record<string, unknown>) || {}) },
      jewels: Array.isArray(sourceEquipment.jewels) ? sourceEquipment.jewels : [],
      talisman: (sourceEquipment.talisman as string | null) || null
    },
    buffs: Array.isArray(raw.buffs) ? (raw.buffs as Buff[]) : [],
    ...(raw.modifications !== undefined ? { modifications: validateModificationsList(raw.modifications) } : {}),
    masteries: (raw.masteries && typeof raw.masteries === 'object' ? raw.masteries : {}) as Character['masteries'],
    library: { ...sourceLibrary, weapons, armors },
    meta: { ...defaults.meta, ...((raw.meta as Record<string, unknown>) || {}) }
  } as unknown as Character;

  const inferredSystem = migrated.skillTables?.activeId === 'tormenta20' ? 'tormenta20' : 'dnd5e';
  migrated.systemId = typeof raw.systemId === 'string' ? raw.systemId : inferredSystem;
  if (
    typeof migrated.systemId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(migrated.systemId) ||
    ['__proto__', 'constructor', 'prototype'].includes(migrated.systemId)
  ) {
    throw new Error('Sistema da ficha inválido.');
  }
  const savedOverrides =
    raw.systemOverrides && typeof raw.systemOverrides === 'object' && !Array.isArray(raw.systemOverrides)
      ? (structuredClone(raw.systemOverrides) as Record<string, unknown>)
      : {};
  const hasSavedOverrides = Object.keys(savedOverrides).length > 0;
  const hasCurrentSystemMetadata = Object.hasOwn(raw, 'systemId') && Object.hasOwn(raw, 'systemOverrides');
  const legacyOverrides =
    !hasSavedOverrides && !hasCurrentSystemMetadata && ['dnd5e', 'tormenta20'].includes(migrated.systemId)
      ? legacySystemOverrides(migrated)
      : {};
  migrated.systemOverrides = {
    ...legacyOverrides,
    ...savedOverrides,
    skillsBySystem: {
      ...((legacyOverrides as Record<string, unknown>).skillsBySystem as Record<string, unknown> | undefined || {}),
      ...((savedOverrides.skillsBySystem as Record<string, unknown> | undefined) || {})
    }
  };

  migrated.info.photo = validatePhotoDataUrl(migrated.info.photo, 'Foto do personagem');
  const photoRanges: ReadonlyArray<readonly [keyof Character['info'], number, number]> = [
    ['photoWidth', 120, 360],
    ['photoHeight', 120, 360],
    ['photoX', 0, 100],
    ['photoY', 0, 100],
    ['photoZoom', 100, 250]
  ];
  for (const [key, min, max] of photoRanges) {
    const value = Number(migrated.info[key]);
    if (!Number.isFinite(value)) throw new Error('Dimensões ou posição da foto inválidas.');
    (migrated.info as unknown as Record<string, unknown>)[key] = Math.round(Math.max(min, Math.min(max, value)));
  }

  const collections: unknown[][] = [
    migrated.resources,
    migrated.powers,
    migrated.powerGroups,
    migrated.spells,
    migrated.journal,
    migrated.library.weapons,
    migrated.library.armors,
    migrated.buffs
  ];
  for (const list of collections) {
    const seen = new Set<string>();
    for (const item of list) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Item inválido na ficha.');
      const rec = item as Record<string, unknown>;
      rec.id ||= uid('item');
      if (
        typeof rec.id !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,100}$/.test(rec.id) ||
        ['__proto__', 'constructor', 'prototype'].includes(rec.id) ||
        seen.has(rec.id)
      ) {
        throw new Error('Identificador inválido ou duplicado.');
      }
      seen.add(rec.id);
    }
  }
  for (const item of [...migrated.library.weapons, ...migrated.library.armors]) {
    if (item.photo != null) {
      try {
        item.photo = validateEquipmentPhoto(item.photo);
      } catch {
        throw new Error('Foto de equipamento inválida.');
      }
    }
    if (item.regions !== undefined) {
      item.regions = validateEquipmentRegionsList(item.regions);
    }
  }
  for (const weapon of migrated.library.weapons) {
    if (weapon.attackRoll !== undefined) {
      weapon.attackRoll = validateWeaponAttackRollConfig(weapon.attackRoll);
    }
    if (weapon.damageRoll !== undefined) {
      weapon.damageRoll = validateWeaponDamageRollConfig(weapon.damageRoll);
    }
  }
  for (const key of ATTRS) {
    const value = Number(migrated.attributes[key]);
    if (!Number.isFinite(value)) throw new Error('Atributo inválido.');
    migrated.attributes[key] = value;
  }
  for (const resource of migrated.resources) {
    for (const key of ['current', 'max'] as const) {
      const value = Number(resource[key] ?? 0);
      if (!Number.isFinite(value)) throw new Error('Valor de recurso inválido.');
      resource[key] = value;
    }
    resource.name = String(resource.name || 'Recurso');
    resource.removable = resource.type === 'custom' && resource.removable !== false;
  }
  for (const [id, state] of Object.entries(migrated.masteries)) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id) || !state || typeof state !== 'object' || Array.isArray(state)) {
      throw new Error('Maestria inválida.');
    }
  }
  for (const spell of migrated.spells) {
    spell.dt ??= { mode: 'none', bonus: 0, resistance: '' };
    if (!Object.hasOwn(spell, 'circle') && /^\d+$/.test(String(spell.level ?? '').trim())) {
      spell.circle = Number(spell.level);
    }
  }
  for (const group of migrated.powerGroups) {
    const title = String(group.title ?? '').trim().slice(0, 120);
    group.title = title || 'Grupo sem nome';
    group.collapsed = Boolean(group.collapsed);
  }
  const powerGroupIds = new Set(migrated.powerGroups.map(g => g.id));
  for (const power of migrated.powers) {
    if (power.groupId != null && (typeof power.groupId !== 'string' || !powerGroupIds.has(power.groupId))) {
      delete power.groupId;
    }
  }
  initializeSkillTables(migrated);
  const dndSteps = defaultTrainingStepsForTemplate('dnd5e');
  for (const skill of D.SKILLS) {
    if (!migrated.dnd.skills[skill.key] || !Object.hasOwn(migrated.dnd.skills[skill.key]!, 'trainingStepId')) {
      migrated.dnd.skills[skill.key] = migrateLegacySkillState(sourceSkills[skill.key], dndSteps);
    }
  }
  migrated.calculations.rolls ??= {};
  migrated.calculations.attributeModifier ??= { mode: 'dnd5e' };
  validateCalculations(migrated);
  for (const [id, rule] of Object.entries(migrated.calculations.rules)) {
    if (rule.mode === 'progression' && rule.policy === 'recorded' && !rule.history) {
      const anchorValue = id.startsWith('resource:')
        ? migrated.resources.find(r => `resource:${r.id}` === id)?.max
        : baseValue(migrated, id) ?? calculateCharacter(migrated).histories[id]?.anchorValue;
      rule.history = { anchorLevel: characterLevel(migrated), anchorValue: anchorValue ?? 0, gains: {} };
    }
  }
  if ([3, 5, 6].includes(raw.schemaVersion as number)) assertCalculations(migrated, options);
  return migrated;
}
