import * as D from './catalog.js';
import { createSkillTables } from './skillTemplates.js';

const ATTRS = ['for', 'des', 'con', 'int', 'sab', 'car'];
const ATTR_LABELS = { for: 'FOR', des: 'DES', con: 'CON', int: 'INT', sab: 'SAB', car: 'CAR' };

const DEFAULT_RESOURCES = [
  { id: 'hp',        name: 'HP',        type: 'hp',        current: 10, max: 10, removable: false },
  { id: 'atp',       name: 'ATP',       type: 'atp',       current: 10, max: 10, removable: false },
  { id: 'sanidade',  name: 'Sanidade',  type: 'sanidade',  current: 10, max: 10, removable: false },
  { id: 'evo',       name: 'EVO',       type: 'evo',       current: 0,  max: 10, removable: false }
];

function uid(prefix) {
  return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 10);
}

function createSkillState() {
  return D.SKILLS.reduce((skills, skill) => {
    skills[skill.key] = { proficient: false, expertise: false };
    return skills;
  }, {});
}

function createSaveState() {
  return ATTRS.reduce((saves, ability) => {
    saves[ability] = false;
    return saves;
  }, {});
}

function createStarterWeapon() {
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

function createDefault() {
  const starterWeapon = createStarterWeapon();
  return {
    schemaVersion: 5,
    systemId: 'dnd5e',
    systemOverrides: { skillsBySystem: {} },
    skillTables: createSkillTables(),
    calculations: { rules: {}, characteristics: [], spellcasting: { ability: 'int', formula: '8 + PROFICIENCIA + MOD_CONJURACAO + BONUS_DT', bonus: 0 } },
    temporal: { turn: 0, round: 0, rest: 0, effects: [] },
    id: uid('char'),
    info: {
      name: '',
      class: '',
      subclass: '',
      race: '',
      background: '',
      alignment: '',
      photo: '',
      photoWidth: 180,
      photoHeight: 220,
      photoX: 50,
      photoY: 50,
      photoZoom: 100,
      xp: 0,
      level: 1,
      guildRank: 'Low Rank',
      guildName: ''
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
    masteries: {
      [starterWeapon.id]: { level: 1, xp: 0, xpToNext: 100 }
    },
    library: { weapons: [starterWeapon], armors: [] },
    meta: {
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  };
}

function get(obj, path) {
  return path.split('.').reduce((acc, key) => (acc == null ? acc : acc[key]), obj);
}

function set(obj, path, value) {
  const keys = path.split('.');
  let target = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    target = target[keys[i]];
  }
  target[keys[keys.length - 1]] = value;
  obj.meta.updatedAt = new Date().toISOString();
  return obj;
}

function addResource(character, partial) {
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

function removeResource(character, resourceId) {
  character.resources = character.resources.filter(r => r.id !== resourceId);
  character.meta.updatedAt = new Date().toISOString();
}

function addEntry(character, listName, partial) {
  const entry = {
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

function updateEntry(character, listName, entryId, partial) {
  const list = character[listName];
  const idx = list.findIndex(e => e.id === entryId);
  if (idx === -1) return null;
  const updated = { ...list[idx], ...partial };
  if (Object.hasOwn(updated, 'groupId') && !updated.groupId) delete updated.groupId;
  list[idx] = updated;
  character.meta.updatedAt = new Date().toISOString();
  return list[idx];
}

function removeEntry(character, listName, entryId) {
  character[listName] = character[listName].filter(e => e.id !== entryId);
  character.meta.updatedAt = new Date().toISOString();
}

function validateGroupTitle(title) {
  const value = String(title ?? '').trim();
  if (!value || value.length > 120) throw new Error('Nome do grupo deve conter de 1 a 120 caracteres.');
  return value;
}

function moveEntry(character, listName, entryId, { groupId, beforeId } = {}) {
  const list = character[listName];
  const index = list.findIndex(e => e.id === entryId);
  if (index === -1) throw new Error('Registro inexistente.');
  if (beforeId === entryId) return list[index];

  const [entry] = list.splice(index, 1);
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
      if ((list[i].groupId || null) === targetGroup) lastGroupIndex = i;
    }
    if (lastGroupIndex >= 0) list.splice(lastGroupIndex + 1, 0, entry);
    else list.push(entry);
  } else {
    list.push(entry);
  }

  character.meta.updatedAt = new Date().toISOString();
  return entry;
}

function createPowerGroup(character, { id, title } = {}) {
  character.powerGroups ||= [];
  const group = {
    id: id || uid('pgroup'),
    title: validateGroupTitle(title),
    collapsed: false
  };
  character.powerGroups.push(group);
  character.meta.updatedAt = new Date().toISOString();
  return group;
}

function renamePowerGroup(character, id, title) {
  const group = (character.powerGroups || []).find(g => g.id === id);
  if (!group) throw new Error('Grupo de poderes inexistente.');
  group.title = validateGroupTitle(title);
  character.meta.updatedAt = new Date().toISOString();
  return group;
}

function togglePowerGroup(character, id, collapsed) {
  const group = (character.powerGroups || []).find(g => g.id === id);
  if (!group) throw new Error('Grupo de poderes inexistente.');
  group.collapsed = collapsed == null ? !group.collapsed : Boolean(collapsed);
  character.meta.updatedAt = new Date().toISOString();
  return group;
}

function deletePowerGroup(character, id) {
  const groups = character.powerGroups || [];
  const index = groups.findIndex(g => g.id === id);
  if (index === -1) throw new Error('Grupo de poderes inexistente.');
  groups.splice(index, 1);
  for (const power of character.powers) {
    if (power.groupId === id) delete power.groupId;
  }
  character.meta.updatedAt = new Date().toISOString();
}

function movePowerGroup(character, id, beforeId) {
  const groups = character.powerGroups || [];
  const index = groups.findIndex(g => g.id === id);
  if (index === -1) throw new Error('Grupo de poderes inexistente.');
  if (beforeId === id) return groups[index];
  const [group] = groups.splice(index, 1);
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

export {
  ATTRS, ATTR_LABELS, DEFAULT_RESOURCES,
  createDefault, createSkillState, createSaveState, get, set, uid,
  addResource, removeResource,
  addEntry, updateEntry, removeEntry, moveEntry,
  createPowerGroup, renamePowerGroup, togglePowerGroup, deletePowerGroup, movePowerGroup
};
