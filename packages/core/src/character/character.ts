import * as D from './catalog.js';
import type { AbilityKey, ArmorSlotKey, ArmorTypeKey } from './catalog.js';
import type { EquipmentRegion } from './equipmentRegions.js';
import type { SheetModification } from './modifications.js';
import { createSkillTables, type SkillTables } from './skillTemplates.js';
import type { CalculationsConfig, TemporalConfig } from '../calculations/calculations.js';
import type { WeaponAttackRollConfig, WeaponDamageRollConfig } from '../calculations/diceExpression.js';

export const ATTRS: readonly AbilityKey[] = ['for', 'des', 'con', 'int', 'sab', 'car'];
export const ATTR_LABELS: Record<AbilityKey, string> = {
  for: 'FOR', des: 'DES', con: 'CON', int: 'INT', sab: 'SAB', car: 'CAR'
};

export interface CharacterInfo {
  name: string;
  class: string;
  subclass: string;
  race: string;
  background: string;
  alignment: string;
  photo: string;
  photoWidth: number;
  photoHeight: number;
  photoX: number;
  photoY: number;
  photoZoom: number;
  xp: number;
  level: number;
  guildRank: string;
  guildName: string;
}

export interface Resource {
  id: string;
  name: string;
  type: string;
  current: number;
  max: number;
  baseMax?: number;
  removable: boolean;
  originalName?: string;
}

export interface PowerGroup {
  id: string;
  title: string;
  collapsed: boolean;
}

export interface SpellDtConfig {
  mode: 'global' | 'formula' | 'fixed' | 'none';
  formula?: string;
  fixed?: number;
  bonus: number;
  resistance: '' | AbilityKey;
}

export interface RecordEntry {
  id: string;
  title: string;
  description?: string;
  source?: string;
  groupId?: string;
  level?: string;
  school?: string;
  circle?: number | null;
  dt?: SpellDtConfig;
  date?: string;
  createdAt?: string;
  originalName?: string;
  [extra: string]: unknown;
}

export type RecordListName = 'powers' | 'spells' | 'journal';

export interface SkillState {
  trainingStepId: string | null;
}

export interface Weapon {
  id: string;
  name: string;
  icon: string;
  damageDice: string;
  ability: AbilityKey;
  proficient: boolean;
  critMin: number;
  dndElement: string;
  masteryUnlocks: string;
  description?: string;
  showMastery?: boolean;
  equipmentStage?: number;
  attackRoll?: WeaponAttackRollConfig;
  damageRoll?: WeaponDamageRollConfig;
  regions?: EquipmentRegion[];
  photo?: string;
  originalName?: string;
  [extra: string]: unknown;
}

export interface Armor {
  id: string;
  name: string;
  slot: ArmorSlotKey;
  acBonus: number;
  resistances: string;
  skills: string;
  slots: string;
  description?: string;
  equipmentStage?: number;
  regions?: EquipmentRegion[];
  photo?: string;
  originalName?: string;
  [extra: string]: unknown;
}

export interface Buff {
  id: string;
  name: string;
  source: string;
  skill: string;
  skillBonus: number;
  damageDice: string;
  attack: number;
  damage: number;
  armorClass: number;
  initiative: number;
  hp: number;
  originalName?: string;
  [extra: string]: unknown;
}

export interface MasteryState {
  level: number;
  xp: number;
  xpToNext: number;
}

export interface DndState {
  skills: Record<string, SkillState>;
  saves: Record<AbilityKey, boolean>;
  armor: { type: ArmorTypeKey; base: number; armorBonus: number; shield: number; buffs: number };
  initiative: { buffs: number; feats: number };
  vitality: {
    hitDie: string;
    hitDiceRemaining: number;
    firstLevelFormula: string;
    laterLevelFormula: string;
    featBonus: number;
    buffs: number;
  };
}

export type SystemOverrides = Record<string, unknown>;

export interface Character {
  schemaVersion: number;
  systemId: string;
  systemTitle?: string;
  systemTitles?: Record<string, string>;
  systemOverrides: Record<string, unknown>;
  skillTables: SkillTables;
  calculations: CalculationsConfig;
  temporal: TemporalConfig;
  id: string;
  info: CharacterInfo;
  attributes: Record<AbilityKey, number>;
  resources: Resource[];
  powers: RecordEntry[];
  powerGroups: PowerGroup[];
  spells: RecordEntry[];
  journal: RecordEntry[];
  dnd: DndState;
  equipment: {
    weaponId: string | null;
    armor: Record<ArmorSlotKey, string | null>;
    jewels: unknown[];
    talisman: unknown | null;
  };
  buffs: Buff[];
  modifications?: SheetModification[];
  masteries: Record<string, MasteryState>;
  library: { weapons: Weapon[]; armors: Armor[] };
  meta: { createdAt: string; updatedAt?: string };
  [extra: string]: unknown;
}

export const DEFAULT_RESOURCES: readonly Resource[] = [
  { id: 'hp', name: 'HP', type: 'hp', current: 10, max: 10, removable: false },
  { id: 'atp', name: 'ATP', type: 'atp', current: 10, max: 10, removable: false },
  { id: 'sanidade', name: 'Sanidade', type: 'sanidade', current: 10, max: 10, removable: false },
  { id: 'evo', name: 'EVO', type: 'evo', current: 0, max: 10, removable: false }
];

export function uid(prefix?: string): string {
  return `${prefix || 'id'}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createSkillState(): Record<string, SkillState> {
  return D.SKILLS.reduce<Record<string, SkillState>>((skills, skill) => {
    skills[skill.key] = { trainingStepId: null };
    return skills;
  }, {});
}

export function createSaveState(): Record<AbilityKey, boolean> {
  return ATTRS.reduce<Record<AbilityKey, boolean>>((saves, ability) => {
    saves[ability] = false;
    return saves;
  }, {} as Record<AbilityKey, boolean>);
}

function createStarterWeapon(): Weapon {
  return {
    id: 'weapon_longsword_starter',
    name: 'Long Sword da Guilda',
    icon: '⚔',
    damageDice: '2d6',
    ability: 'for',
    proficient: true,
    critMin: 19,
    dndElement: 'Fogo',
    masteryUnlocks: [
      '3|Postura do Duelista|pericia.acrobacia:2',
      '5|Spirit Bonus|damage:5',
      '8|Counter Master|attack:2'
    ].join('\n')
  };
}

export function createDefault(): Character {
  const starterWeapon = createStarterWeapon();
  const now = new Date().toISOString();
  return {
    schemaVersion: 6,
    systemId: 'dnd5e',
    systemOverrides: { skillsBySystem: {} },
    skillTables: createSkillTables(),
    calculations: {
      rules: {},
      rolls: {},
      attributeModifier: { mode: 'dnd5e' },
      characteristics: [],
      spellcasting: { ability: 'int', formula: '8 + PROFICIENCIA + MOD_CONJURACAO + BONUS_DT', bonus: 0 }
    },
    temporal: { turn: 0, round: 0, rest: 0, effects: [] },
    id: uid('char'),
    info: {
      name: '', class: '', subclass: '', race: '', background: '', alignment: '',
      photo: '', photoWidth: 180, photoHeight: 220, photoX: 50, photoY: 50, photoZoom: 100,
      xp: 0, level: 1, guildRank: 'Low Rank', guildName: ''
    },
    attributes: { for: 10, des: 10, con: 10, int: 10, sab: 10, car: 10 },
    resources: DEFAULT_RESOURCES.map(r => ({ ...r })),
    powers: [],
    powerGroups: [],
    spells: [],
    journal: [],
    dnd: {
      skills: createSkillState(),
      saves: createSaveState(),
      armor: { type: 'none', base: 10, armorBonus: 0, shield: 0, buffs: 0 },
      initiative: { buffs: 0, feats: 0 },
      vitality: {
        hitDie: 'd10',
        hitDiceRemaining: 1,
        firstLevelFormula: '10 + CON',
        laterLevelFormula: '6 + CON',
        featBonus: 0,
        buffs: 0
      }
    },
    equipment: {
      weaponId: starterWeapon.id,
      armor: { helm: null, chest: null, gloves: null, waist: null, legs: null },
      jewels: [],
      talisman: null
    },
    buffs: [],
    masteries: { [starterWeapon.id]: { level: 1, xp: 0, xpToNext: 100 } },
    library: { weapons: [starterWeapon], armors: [] },
    meta: { createdAt: now, updatedAt: now }
  };
}

export function get(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc == null || typeof acc !== 'object') return undefined;
    return (acc as Record<string, unknown>)[key];
  }, obj);
}

export function set<T extends { meta: { updatedAt?: string } }>(obj: T, path: string, value: unknown): T {
  const keys = path.split('.');
  let target: Record<string, unknown> = obj as unknown as Record<string, unknown>;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i]!;
    target = target[k] as Record<string, unknown>;
  }
  const leaf = keys[keys.length - 1]!;
  target[leaf] = value;
  obj.meta.updatedAt = new Date().toISOString();
  return obj;
}

export function addResource(character: Character, partial: Partial<Resource>): void {
  character.resources.push({
    id: uid('res'),
    name: partial.name || 'Novo Recurso',
    type: 'custom',
    current: Number(partial.current) || 0,
    max: Number(partial.max) || 10,
    removable: true
  });
  character.meta.updatedAt = new Date().toISOString();
}

export function removeResource(character: Character, resourceId: string): void {
  character.resources = character.resources.filter(r => r.id !== resourceId);
  character.meta.updatedAt = new Date().toISOString();
}

export function addEntry(character: Character, listName: RecordListName, partial: Partial<RecordEntry>): RecordEntry {
  const entry: RecordEntry = {
    id: uid(listName.slice(0, -1) || 'entry'),
    title: partial.title || 'Sem título',
    ...partial,
    createdAt: new Date().toISOString()
  };
  if (Object.hasOwn(entry, 'groupId') && !entry.groupId) delete entry.groupId;
  character[listName].push(entry);
  character.meta.updatedAt = new Date().toISOString();
  return entry;
}

export function updateEntry(
  character: Character,
  listName: RecordListName,
  entryId: string,
  partial: Partial<RecordEntry>
): RecordEntry | null {
  const list = character[listName];
  const idx = list.findIndex(e => e.id === entryId);
  if (idx === -1) return null;
  const updated: RecordEntry = { ...list[idx]!, ...partial };
  if (Object.hasOwn(updated, 'groupId') && !updated.groupId) delete updated.groupId;
  list[idx] = updated;
  character.meta.updatedAt = new Date().toISOString();
  return list[idx]!;
}

export function removeEntry(character: Character, listName: RecordListName, entryId: string): void {
  character[listName] = character[listName].filter(e => e.id !== entryId);
  character.meta.updatedAt = new Date().toISOString();
}

function validateGroupTitle(title: unknown): string {
  const value = String(title ?? '').trim();
  if (!value || value.length > 120) throw new Error('Nome do grupo deve conter de 1 a 120 caracteres.');
  return value;
}

export function moveEntry(
  character: Character,
  listName: RecordListName,
  entryId: string,
  { groupId, beforeId }: { groupId?: string | null; beforeId?: string | null } = {}
): RecordEntry {
  const list = character[listName];
  const index = list.findIndex(e => e.id === entryId);
  if (index === -1) throw new Error('Registro inexistente.');
  if (beforeId === entryId) return list[index]!;

  const [entry] = list.splice(index, 1) as [RecordEntry];
  if (listName === 'powers' && groupId !== undefined) {
    if (groupId) {
      if (!(character.powerGroups || []).some(g => g.id === groupId)) {
        list.splice(index, 0, entry);
        throw new Error('Grupo de poderes inválido.');
      }
      entry.groupId = groupId;
    } else {
      delete entry.groupId;
    }
  }

  if (beforeId) {
    const targetIndex = list.findIndex(e => e.id === beforeId);
    if (targetIndex === -1) {
      list.splice(index, 0, entry);
      throw new Error('Posição de destino inválida.');
    }
    list.splice(targetIndex, 0, entry);
  } else if (listName === 'powers') {
    const targetGroup = entry.groupId || null;
    let lastGroupIndex = -1;
    for (let i = 0; i < list.length; i++) {
      if ((list[i]!.groupId || null) === targetGroup) lastGroupIndex = i;
    }
    if (lastGroupIndex >= 0) list.splice(lastGroupIndex + 1, 0, entry);
    else list.push(entry);
  } else {
    list.push(entry);
  }

  character.meta.updatedAt = new Date().toISOString();
  return entry;
}

export function createPowerGroup(
  character: Character,
  { id, title }: { id?: string; title?: unknown } = {}
): PowerGroup {
  character.powerGroups ||= [];
  const group: PowerGroup = {
    id: id || uid('pgroup'),
    title: validateGroupTitle(title),
    collapsed: false
  };
  character.powerGroups.push(group);
  character.meta.updatedAt = new Date().toISOString();
  return group;
}

export function renamePowerGroup(character: Character, id: string, title: unknown): PowerGroup {
  const group = (character.powerGroups || []).find(g => g.id === id);
  if (!group) throw new Error('Grupo de poderes inexistente.');
  group.title = validateGroupTitle(title);
  character.meta.updatedAt = new Date().toISOString();
  return group;
}

export function togglePowerGroup(character: Character, id: string, collapsed?: boolean): PowerGroup {
  const group = (character.powerGroups || []).find(g => g.id === id);
  if (!group) throw new Error('Grupo de poderes inexistente.');
  group.collapsed = collapsed == null ? !group.collapsed : Boolean(collapsed);
  character.meta.updatedAt = new Date().toISOString();
  return group;
}

export function deletePowerGroup(character: Character, id: string): void {
  const groups = character.powerGroups || [];
  const index = groups.findIndex(g => g.id === id);
  if (index === -1) throw new Error('Grupo de poderes inexistente.');
  groups.splice(index, 1);
  for (const power of character.powers) {
    if (power.groupId === id) delete power.groupId;
  }
  character.meta.updatedAt = new Date().toISOString();
}

export function movePowerGroup(character: Character, id: string, beforeId?: string | null): PowerGroup {
  const groups = character.powerGroups || [];
  const index = groups.findIndex(g => g.id === id);
  if (index === -1) throw new Error('Grupo de poderes inexistente.');
  if (beforeId === id) return groups[index]!;
  const [group] = groups.splice(index, 1) as [PowerGroup];
  if (beforeId) {
    const targetIndex = groups.findIndex(g => g.id === beforeId);
    if (targetIndex === -1) {
      groups.splice(index, 0, group);
      throw new Error('Grupo de destino inválido.');
    }
    groups.splice(targetIndex, 0, group);
  } else {
    groups.push(group);
  }
  character.meta.updatedAt = new Date().toISOString();
  return group;
}
