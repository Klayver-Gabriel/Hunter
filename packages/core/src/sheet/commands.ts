import * as C from '../character/character.js';
import type { Character, RecordListName } from '../character/character.js';
import type { AbilityKey, ArmorSlotKey } from '../character/catalog.js';
import {
  maxEffectiveLevelFor,
  normalizeAttributeModifier,
  normalizeLevelingConfig,
  validateCalculationPreset,
  validateCalculations,
  targetIds,
  type CalculationPreset,
  type CalculationRule,
  type SpellcastingConfig,
  type TemporalEventKind
} from '../calculations/calculations.js';
import {
  isRollableTarget,
  validateRollConfig,
  validateWeaponAttackRollConfig,
  validateWeaponDamageRollConfig
} from '../calculations/diceExpression.js';
import { validateCriticalRuleConfig } from '../calculations/criticalEvaluator.js';
import { validateEquipmentRegionsList } from '../character/equipmentRegions.js';
import { isValidModificationTarget, validateModification } from '../character/modifications.js';
import { calculateCharacter, baseValue, characterLevel, assertCalculations } from '../calculations/characterCalculator.js';
import { advanceEvent } from './temporal.js';
import * as D from '../character/catalog.js';
import { allSkills, assertSkillTemplate, saveSkillTemplate, type SkillTemplateRow } from '../character/skillTemplates.js';
import { resourceNonNegative, limitResourceCurrent } from '../calculations/calculationTargets.js';
import { validateEquipmentPhoto, validatePhotoDataUrl } from '../character/equipmentPhoto.js';

const numeric = (value: unknown): number => (Number.isFinite(Number(value)) ? Number(value) : 0);

const defaultChar = C.createDefault();
const fields = new Set<string>([
  ...Object.keys(defaultChar.info).map(key => `info.${key}`),
  ...(['armor', 'initiative', 'vitality'] as const).flatMap(group =>
    Object.keys(defaultChar.dnd[group]).map(key => `dnd.${group}.${key}`)
  )
]);

const lookup = <T extends { id: string }>(list: T[], id: string): T | undefined =>
  list.find(item => item.id === id);

function upsert<T extends { id: string }>(list: T[], value: T): void {
  const index = list.findIndex(item => item.id === value.id);
  if (index < 0) list.push(value);
  else list[index] = value;
}

function normalizePowerData(c: Character, rawData: Record<string, unknown> | undefined): Record<string, unknown> {
  const data: Record<string, unknown> = { ...(rawData || {}) };
  if (Object.hasOwn(data, 'groupId')) {
    const groupId = String(data.groupId || '').trim();
    if (!groupId) data.groupId = null;
    else if (!(c.powerGroups || []).some(g => g.id === groupId)) throw new Error('Grupo de poderes inválido.');
    else data.groupId = groupId;
  }
  return data;
}

export type SheetCommandPayload = Record<string, unknown>;

/** Commands mutate only the store's private draft, never a renderer snapshot. */
export function applyCommand(c: Character, type: string, p: SheetCommandPayload = {}): void {
  switch (type) {
    case 'switchSkillTemplate':
      assertSkillTemplate(String(p.id ?? ''));
      c.skillTables.activeId = String(p.id);
      break;
    case 'saveSkillTemplate':
      saveSkillTemplate(c, String(p.id ?? ''), p.skills as SkillTemplateRow[]);
      break;
    case 'setField': {
      const path = String(p.path ?? '');
      if (!fields.has(path)) throw new Error('Campo inválido.');
      C.set(c, path, path === 'info.photo' ? validatePhotoDataUrl(p.value, 'Foto do personagem') : p.value);
      break;
    }
    case 'setCharacterPortrait': {
      const settings: Record<string, number> = {};
      const ranges: ReadonlyArray<readonly [string, string, number, number]> = [
        ['width', 'photoWidth', 120, 360],
        ['height', 'photoHeight', 120, 360],
        ['x', 'photoX', 0, 100],
        ['y', 'photoY', 0, 100],
        ['zoom', 'photoZoom', 100, 250]
      ];
      for (const [key, property, min, max] of ranges) {
        const value = p[key];
        if (value == null || value === '' || !Number.isFinite(Number(value))) {
          throw new Error('Dimensões ou posição da foto inválidas.');
        }
        settings[property] = Math.round(Math.max(min, Math.min(max, Number(value))));
      }
      c.info = {
        ...c.info,
        photo: validatePhotoDataUrl(p.photo, 'Foto do personagem'),
        ...settings
      };
      c.meta.updatedAt = new Date().toISOString();
      break;
    }
    case 'setAttribute': {
      const key = String(p.key ?? '') as AbilityKey;
      if (!C.ATTRS.includes(key)) throw new Error('Atributo inválido.');
      const rule = c.calculations.rules[`attribute:${key}`];
      if (rule && !['default', 'manual'].includes(rule.mode)) {
        throw new Error('Edite o cálculo com o botão de configuração do atributo.');
      }
      const minimum = rule?.min ?? -Infinity;
      const maximum = rule?.max ?? Infinity;
      const value = p.value === '' || p.value == null ? 10 : numeric(p.value);
      c.attributes[key] = Math.max(minimum, Math.min(maximum, value));
      break;
    }
    case 'addResource':
      C.addResource(c, { name: 'Novo Recurso', current: 10, max: 10 });
      break;
    case 'removeResource': {
      const id = String(p.id ?? '');
      if (lookup(c.resources, id)?.removable) {
        C.removeResource(c, id);
        delete c.calculations.rules[`resource:${id}`];
      }
      break;
    }
    case 'setResource': {
      const id = String(p.id ?? '');
      const key = String(p.key ?? '');
      const r = lookup(c.resources, id);
      if (!r || !['name', 'current', 'max'].includes(key)) throw new Error('Recurso inválido.');
      const rule = c.calculations.rules[`resource:${r.id}`];
      if (key === 'max' && rule && !['default', 'manual'].includes(rule.mode)) {
        throw new Error('Edite o cálculo com duplo clique no nome do recurso.');
      }
      if (key === 'name') {
        if (r.removable) r.name = String(p.value ?? '').trim() || r.name;
      } else if (!(key === 'max' && r.type === 'hp' && !rule)) {
        const val = key === 'max' || resourceNonNegative(c, `resource:${r.id}`) ? Math.max(0, numeric(p.value)) : numeric(p.value);
        if (key === 'max') {
          r.max = val;
          r.baseMax = r.max;
          r.current = limitResourceCurrent(c, `resource:${r.id}`, r.current, r.max);
        } else {
          r.current = val;
        }
      }
      break;
    }
    case 'setSave': {
      const key = String(p.key ?? '') as AbilityKey;
      if (!C.ATTRS.includes(key)) throw new Error('Resistência inválida.');
      c.dnd.saves[key] = Boolean(p.value);
      break;
    }
    case 'setSkill': {
      const key = String(p.key ?? '');
      const state = c.dnd.skills[key];
      const skill = allSkills(c).find(s => s.key === key);
      if (!state || !skill) throw new Error('Perícia inválida.');
      const nextStepId = p.trainingStepId == null || p.trainingStepId === '' ? null : String(p.trainingStepId);
      if (nextStepId !== null && !skill.trainingSteps.some(step => step.id === nextStepId)) {
        throw new Error('Etapa de treinamento inválida.');
      }
      state.trainingStepId = nextStepId;
      break;
    }
    case 'equipWeapon': {
      const id = p.id ? String(p.id) : null;
      if (id && !lookup(c.library.weapons, id)) throw new Error('Arma inválida.');
      c.equipment.weaponId = p.toggle && c.equipment.weaponId === id ? null : id;
      break;
    }
    case 'equipArmor': {
      const id = p.id ? String(p.id) : null;
      const item = id ? lookup(c.library.armors, id) : undefined;
      const slot = (p.slot ? String(p.slot) : item?.slot) as ArmorSlotKey | undefined;
      if (!slot || !D.ARMOR_SLOTS.some(s => s.key === slot) || (id && (!item || item.slot !== slot))) {
        throw new Error('Armadura inválida.');
      }
      c.equipment.armor[slot] = p.toggle && c.equipment.armor[slot] === id ? null : id;
      break;
    }
    case 'setMastery': {
      const id = String(p.id ?? '');
      const key = String(p.key ?? '');
      if (!lookup(c.library.weapons, id) || (key !== 'level' && key !== 'xp' && key !== 'xpToNext')) {
        throw new Error('Maestria inválida.');
      }
      const state = (c.masteries[id] ||= { level: 1, xp: 0, xpToNext: 100 });
      state[key] = Math.max(key === 'xp' ? 0 : 1, numeric(p.value));
      if (key === 'level') state.level = Math.min(20, state.level);
      break;
    }
    case 'saveWeapon': {
      const d = (p.data || {}) as Record<string, unknown>;
      const id = p.id ? String(p.id) : C.uid('weapon');
      const old = lookup(c.library.weapons, id);
      const nextAttackRoll = Object.hasOwn(d, 'attackRoll')
        ? d.attackRoll == null
          ? undefined
          : validateWeaponAttackRollConfig(d.attackRoll)
        : old?.attackRoll;
      const nextDamageRoll = Object.hasOwn(d, 'damageRoll')
        ? d.damageRoll == null
          ? undefined
          : validateWeaponDamageRollConfig(d.damageRoll)
        : old?.damageRoll;
      const nextRegions = Object.hasOwn(d, 'regions')
        ? d.regions == null
          ? undefined
          : validateEquipmentRegionsList(d.regions)
        : old?.regions;
      const nextShowMastery = Object.hasOwn(d, 'showMastery')
        ? Boolean(d.showMastery)
        : old?.showMastery;
      const nextStage = Object.hasOwn(d, 'equipmentStage')
        ? Math.max(0, Math.floor(numeric(d.equipmentStage)))
        : old?.equipmentStage;
      const nextWeapon: C.Weapon = {
        ...old,
        id,
        name: String(d.title ?? old?.name ?? ''),
        icon: String(d.icon || old?.icon || '⚔'),
        damageDice: String(d.damageDice || old?.damageDice || '1d6'),
        ability: (String(d.ability || old?.ability || 'for') as AbilityKey),
        proficient:
          Object.hasOwn(d, 'proficient')
            ? d.proficient !== 'false' && d.proficient !== false
            : old?.proficient !== false,
        critMin: numeric(d.critMin ?? old?.critMin) || 20,
        dndElement: Object.hasOwn(d, 'dndElement') ? String(d.dndElement || '') : old?.dndElement || '',
        masteryUnlocks: Object.hasOwn(d, 'masteryUnlocks')
          ? String(d.masteryUnlocks || '')
          : old?.masteryUnlocks || '',
        photo: Object.hasOwn(d, 'photo') ? validateEquipmentPhoto(d.photo) : old?.photo || ''
      };
      if (Object.hasOwn(d, 'description')) {
        const desc = String(d.description || '').slice(0, 2000);
        if (desc) nextWeapon.description = desc;
        else delete nextWeapon.description;
      }
      if (nextShowMastery !== undefined) nextWeapon.showMastery = nextShowMastery;
      if (nextStage !== undefined) nextWeapon.equipmentStage = nextStage;
      if (nextAttackRoll !== undefined) nextWeapon.attackRoll = nextAttackRoll;
      else delete nextWeapon.attackRoll;
      if (nextDamageRoll !== undefined) nextWeapon.damageRoll = nextDamageRoll;
      else delete nextWeapon.damageRoll;
      if (nextRegions !== undefined) nextWeapon.regions = nextRegions;
      else delete nextWeapon.regions;
      upsert(c.library.weapons, nextWeapon);
      c.masteries[id] ||= { level: 1, xp: 0, xpToNext: 100 };
      break;
    }
    case 'deleteWeapon': {
      const id = String(p.id ?? '');
      c.library.weapons = c.library.weapons.filter(w => w.id !== id);
      if (c.equipment.weaponId === id) c.equipment.weaponId = null;
      delete c.masteries[id];
      if (Array.isArray(c.modifications)) {
        const target = `weapon:${id}`;
        for (const mod of c.modifications) {
          mod.attachedTargets = mod.attachedTargets.filter(t => t !== target);
        }
      }
      break;
    }
    case 'saveArmor': {
      const d = (p.data || {}) as Record<string, unknown>;
      const id = p.id ? String(p.id) : C.uid('armor');
      const old = lookup(c.library.armors, id);
      const slot = String(d.slot || old?.slot || 'helm') as ArmorSlotKey;
      if (!D.ARMOR_SLOTS.some(s => s.key === slot)) throw new Error('Peça inválida.');
      if (old && old.slot !== slot && c.equipment.armor[old.slot] === id) c.equipment.armor[old.slot] = null;
      const nextRegions = Object.hasOwn(d, 'regions')
        ? d.regions == null
          ? undefined
          : validateEquipmentRegionsList(d.regions)
        : old?.regions;
      const nextStage = Object.hasOwn(d, 'equipmentStage')
        ? Math.max(0, Math.floor(numeric(d.equipmentStage)))
        : old?.equipmentStage;
      const nextArmor: C.Armor = {
        ...old,
        id,
        name: String(d.title ?? old?.name ?? ''),
        slot,
        acBonus: Object.hasOwn(d, 'acBonus') ? numeric(d.acBonus) : old?.acBonus ?? 0,
        resistances: Object.hasOwn(d, 'resistances') ? String(d.resistances || '') : old?.resistances || '',
        skills: Object.hasOwn(d, 'skills') ? String(d.skills || '') : old?.skills || '',
        slots: Object.hasOwn(d, 'slots') ? String(d.slots || '') : old?.slots || '',
        photo: Object.hasOwn(d, 'photo') ? validateEquipmentPhoto(d.photo) : old?.photo || ''
      };
      if (Object.hasOwn(d, 'description')) {
        const desc = String(d.description || '').slice(0, 2000);
        if (desc) nextArmor.description = desc;
        else delete nextArmor.description;
      }
      if (nextStage !== undefined) nextArmor.equipmentStage = nextStage;
      if (nextRegions !== undefined) nextArmor.regions = nextRegions;
      else delete nextArmor.regions;
      upsert(c.library.armors, nextArmor);
      break;
    }
    case 'deleteArmor': {
      const id = String(p.id ?? '');
      c.library.armors = c.library.armors.filter(a => a.id !== id);
      D.ARMOR_SLOTS.forEach(s => {
        if (c.equipment.armor[s.key] === id) c.equipment.armor[s.key] = null;
      });
      if (Array.isArray(c.modifications)) {
        const target = `armor:${id}`;
        for (const mod of c.modifications) {
          mod.attachedTargets = mod.attachedTargets.filter(t => t !== target);
        }
      }
      break;
    }
    case 'saveModification': {
      const raw = (p.modification && typeof p.modification === 'object' ? p.modification : p) as Record<
        string,
        unknown
      >;
      const id = raw.id ? String(raw.id) : C.uid('mod');
      const validated = validateModification({ ...raw, id });
      c.modifications ||= [];
      upsert(c.modifications, validated);
      break;
    }
    case 'deleteModification': {
      const id = String(p.id ?? '');
      c.modifications = (c.modifications || []).filter(m => m.id !== id);
      for (const item of [...c.library.weapons, ...c.library.armors]) {
        if (!Array.isArray(item.regions)) continue;
        for (const region of item.regions) {
          if (Array.isArray(region.linkedModificationIds)) {
            region.linkedModificationIds = region.linkedModificationIds.filter(mid => mid !== id);
          }
        }
      }
      break;
    }
    case 'toggleModification': {
      const id = String(p.id ?? '');
      const mod = (c.modifications || []).find(m => m.id === id);
      if (!mod) throw new Error('Modificação inexistente.');
      mod.active = p.active === undefined ? !mod.active : Boolean(p.active);
      break;
    }
    case 'setModificationAttachment': {
      const id = String(p.id ?? '');
      const target = String(p.target ?? '');
      if (!isValidModificationTarget(target)) throw new Error('Alvo de modificação inválido.');
      const mod = (c.modifications || []).find(m => m.id === id);
      if (!mod) throw new Error('Modificação inexistente.');
      const attach = Boolean(p.attach);
      if (attach) {
        if (!mod.attachedTargets.includes(target)) {
          mod.attachedTargets = [...mod.attachedTargets, target];
        }
      } else {
        mod.attachedTargets = mod.attachedTargets.filter(t => t !== target);
      }
      break;
    }
    case 'saveEquipmentRegions': {
      const kind = String(p.kind ?? '');
      const id = String(p.id ?? '');
      const item =
        kind === 'weapon'
          ? lookup(c.library.weapons, id)
          : kind === 'armor'
            ? lookup(c.library.armors, id)
            : undefined;
      if (!item) throw new Error('Equipamento inexistente.');
      item.regions = validateEquipmentRegionsList(p.regions);
      if (kind === 'weapon' && Object.hasOwn(p, 'showMastery')) {
        (item as C.Weapon).showMastery = Boolean(p.showMastery);
      }
      if (Object.hasOwn(p, 'equipmentStage')) {
        item.equipmentStage = Math.max(0, Math.floor(numeric(p.equipmentStage)));
      }
      break;
    }
    case 'toggleEquipmentRegionUnlock': {
      const kind = String(p.kind ?? '');
      const id = String(p.id ?? '');
      const regionId = String(p.regionId ?? '');
      const item =
        kind === 'weapon'
          ? lookup(c.library.weapons, id)
          : kind === 'armor'
            ? lookup(c.library.armors, id)
            : undefined;
      if (!item || !Array.isArray(item.regions)) throw new Error('Região de equipamento inexistente.');
      const region = item.regions.find(r => r.id === regionId);
      if (!region) throw new Error('Região de equipamento inexistente.');
      region.unlock.unlocked = p.unlocked === undefined ? !region.unlock.unlocked : Boolean(p.unlocked);
      break;
    }
    case 'setCriticalRule': {
      if (p.criticalRule == null) {
        delete c.calculations.criticalRule;
      } else {
        c.calculations.criticalRule = validateCriticalRuleConfig(p.criticalRule);
      }
      break;
    }
    case 'saveBuff': {
      const d = (p.data || {}) as Record<string, unknown>;
      const id = p.id ? String(p.id) : C.uid('buff');
      const existing = lookup(c.buffs, id);
      upsert(c.buffs, {
        ...existing,
        id,
        name: String(d.title ?? ''),
        source: String(d.source || ''),
        skill: String(d.skill || ''),
        skillBonus: numeric(d.skillBonus),
        damageDice: String(d.damageDice || '').trim(),
        attack: numeric(d.attack),
        damage: numeric(d.damage),
        armorClass: numeric(d.armorClass),
        initiative: numeric(d.initiative),
        hp: numeric(d.hp)
      });
      break;
    }
    case 'deleteBuff':
      c.buffs = c.buffs.filter(b => b.id !== String(p.id ?? ''));
      break;
    case 'saveEntry':
    case 'deleteEntry': {
      const list = String(p.list ?? '') as RecordListName;
      if (!['powers', 'spells', 'journal'].includes(list)) throw new Error('Lista inválida.');
      if (type === 'deleteEntry') {
        const id = String(p.id ?? '');
        C.removeEntry(c, list, id);
        if (list === 'spells') delete c.calculations.rules[`spell:${id}`];
      } else {
        const rawData = (p.data || {}) as Record<string, unknown>;
        const data = list === 'powers' ? normalizePowerData(c, rawData) : rawData;
        if (p.id) C.updateEntry(c, list, String(p.id), data);
        else C.addEntry(c, list, data);
      }
      break;
    }
    case 'moveEntry': {
      const list = String(p.list ?? '') as RecordListName;
      if (!['powers', 'spells', 'journal'].includes(list)) throw new Error('Lista inválida.');
      C.moveEntry(c, list, String(p.id ?? ''), {
        groupId: p.groupId as string | null | undefined,
        beforeId: p.beforeId as string | null | undefined
      });
      break;
    }
    case 'createPowerGroup':
      C.createPowerGroup(c, { id: p.id as string | undefined, title: p.title as string | undefined });
      break;
    case 'renamePowerGroup':
      C.renamePowerGroup(c, String(p.id ?? ''), String(p.title ?? ''));
      break;
    case 'togglePowerGroup':
      C.togglePowerGroup(c, String(p.id ?? ''), p.collapsed as boolean | undefined);
      break;
    case 'deletePowerGroup':
      C.deletePowerGroup(c, String(p.id ?? ''));
      break;
    case 'movePowerGroup':
      C.movePowerGroup(c, String(p.id ?? ''), p.beforeId as string | null | undefined);
      break;
    case 'setCalculationRule': {
      const target = String(p.target ?? '');
      if (!targetIds(c).includes(target)) throw new Error('Característica inexistente.');
      const previous = calculateCharacter(c);
      const rule = structuredClone(p.rule) as CalculationRule;
      if (target === 'spellcasting' && p.spellcasting && typeof p.spellcasting === 'object') {
        c.calculations.spellcasting = {
          ...c.calculations.spellcasting,
          ...(p.spellcasting as Partial<SpellcastingConfig>)
        };
      }
      if (rule.mode === 'manual') {
        const value = (p.value as number | undefined) ?? previous.baseValues[target] ?? baseValue(c, target) ?? 0;
        const [kind, key] = target.split(':');
        if (target === 'spellcasting') c.calculations.spellcasting.base = value;
        else if (kind === 'attribute' && key) c.attributes[key as AbilityKey] = value;
        else if (kind === 'resource' && key) {
          const res = lookup(c.resources, key);
          if (res) res.baseMax = value;
        } else if (kind === 'characteristic' && key) {
          const ch = lookup(c.calculations.characteristics, key);
          if (ch) ch.base = value;
        } else rule.value = value;
      }
      if (rule.mode === 'progression' && rule.policy === 'recorded') {
        const old = c.calculations.rules[target];
        const comparable = (r?: CalculationRule) =>
          JSON.stringify({
            mode: r?.mode,
            initial: r?.initial,
            gain: r?.gain,
            bonuses: r?.bonuses,
            policy: r?.policy,
            min: r?.min,
            max: r?.max
          });
        rule.history =
          old?.history && comparable(old) === comparable(rule)
            ? structuredClone(old.history)
            : {
                anchorLevel: characterLevel(c),
                anchorValue: previous.baseValues[target] ?? baseValue(c, target) ?? 0,
                gains: {}
              };
      } else {
        delete rule.history;
      }
      c.calculations.rules[target] = rule;
      validateCalculations(c);
      assertCalculations(c);
      break;
    }
    case 'useLegacyHp': {
      const target = String(p.target ?? '');
      if (!c.resources.some(r => `resource:${r.id}` === target && (r.type === 'hp' || r.id === 'hp'))) {
        throw new Error('Recurso de vida inexistente.');
      }
      delete c.calculations.rules[target];
      assertCalculations(c);
      break;
    }
    case 'setRollConfig': {
      const target = String(p.target ?? '');
      if (!isRollableTarget(target) || !targetIds(c).includes(target)) {
        throw new Error(`Alvo de rolagem inválido: ${target}.`);
      }
      c.calculations.rolls ??= {};
      if (p.roll == null) {
        delete c.calculations.rolls[target];
      } else {
        c.calculations.rolls[target] = validateRollConfig(p.roll);
      }
      break;
    }
    case 'setAttributeModifier': {
      c.calculations.attributeModifier = normalizeAttributeModifier(p.attributeModifier);
      validateCalculations(c);
      assertCalculations(c);
      break;
    }
    case 'setLevelingConfig': {
      const normalized = normalizeLevelingConfig(p.leveling);
      c.calculations.leveling = normalized;
      if (normalized.mode === 'stepped') {
        const current = Number(c.info.level);
        if (!Number.isFinite(current) || current < normalized.minValue || current > normalized.maxValue) {
          c.info.level = normalized.startValue ?? normalized.minValue;
        }
      } else if (normalized.mode === 'standard') {
        const current = Number(c.info.level);
        if (!Number.isFinite(current) || current < normalized.minValue || current > normalized.maxValue) {
          c.info.level = Math.max(normalized.minValue, Math.min(normalized.maxValue, Math.floor(current || normalized.minValue)));
        }
      }
      validateCalculations(c);
      assertCalculations(c);
      break;
    }
    case 'saveCalculationPreset': {
      const maxProgLevel = Math.max(20, maxEffectiveLevelFor(c.calculations.leveling));
      c.calculations.presets ??= [];
      let rawPreset: Record<string, unknown>;
      if (p.captureFromCurrent) {
        const selectedTargets = Array.isArray(p.targetIds)
          ? new Set((p.targetIds as unknown[]).map(String))
          : null;
        const capturedRules: Record<string, CalculationRule> = {};
        const targetNames: Record<string, string> = {};
        for (const [targetId, rule] of Object.entries(c.calculations.rules || {})) {
          if (targetId.startsWith('spell:')) continue;
          if (selectedTargets && !selectedTargets.has(targetId)) continue;
          if (rule.mode === 'default') continue;
          const cloned = structuredClone(rule);
          delete cloned.history;
          capturedRules[targetId] = cloned;
          if (targetId.startsWith('resource:')) {
            const res = c.resources.find(r => r.id === targetId.slice(9));
            if (res?.name) targetNames[targetId] = res.name;
          }
        }
        const defaultVitality = defaultChar.dnd.vitality;
        const vitalityCustomized =
          c.dnd.vitality.hitDie !== defaultVitality.hitDie ||
          c.dnd.vitality.firstLevelFormula !== defaultVitality.firstLevelFormula ||
          c.dnd.vitality.laterLevelFormula !== defaultVitality.laterLevelFormula;
        const includeVitality = p.includeVitality !== false && !capturedRules['resource:hp'] && vitalityCustomized;
        if (Object.keys(capturedRules).length === 0 && !includeVitality) {
          throw new Error(
            'Nenhum cálculo personalizado encontrado nesta ficha. Use "+ Novo preset de classe" para definir as fórmulas de Vida, Mana, etc. diretamente.'
          );
        }
        rawPreset = {
          id: p.id ? String(p.id) : C.uid('preset'),
          name: String(p.name ?? ''),
          ...(p.description ? { description: String(p.description) } : {}),
          ...(p.className ? { className: String(p.className) } : {}),
          rules: capturedRules,
          ...(Object.keys(targetNames).length > 0 ? { targetNames } : {}),
          ...(includeVitality
            ? {
                vitality: {
                  hitDie: c.dnd.vitality.hitDie,
                  firstLevelFormula: c.dnd.vitality.firstLevelFormula,
                  laterLevelFormula: c.dnd.vitality.laterLevelFormula
                }
              }
            : {})
        };
      } else {
        const candidate = (p.preset && typeof p.preset === 'object' ? p.preset : p) as Record<string, unknown>;
        const targetNames: Record<string, string> = {
          ...((candidate.targetNames && typeof candidate.targetNames === 'object'
            ? candidate.targetNames
            : {}) as Record<string, string>)
        };
        if (candidate.rules && typeof candidate.rules === 'object') {
          for (const targetId of Object.keys(candidate.rules as Record<string, unknown>)) {
            if (targetId.startsWith('resource:') && !targetNames[targetId]) {
              const res = c.resources.find(r => r.id === targetId.slice(9));
              if (res?.name) targetNames[targetId] = res.name;
            }
          }
        }
        rawPreset = {
          ...candidate,
          ...(Object.keys(targetNames).length > 0 ? { targetNames } : {}),
          id: candidate.id ? String(candidate.id) : C.uid('preset')
        };
      }
      const validated = validateCalculationPreset(rawPreset, maxProgLevel);
      upsert(c.calculations.presets, validated);
      break;
    }
    case 'deleteCalculationPreset': {
      const id = String(p.id ?? '');
      c.calculations.presets = (c.calculations.presets || []).filter(item => item.id !== id);
      if (c.calculations.activePresetId === id) {
        c.calculations.activePresetId = null;
      }
      break;
    }
    case 'applyCalculationPreset': {
      const id = String(p.id ?? '');
      const preset = (c.calculations.presets || []).find(item => item.id === id) as CalculationPreset | undefined;
      if (!preset) throw new Error('Preset de cálculo não encontrado.');
      const validTargets = new Set(targetIds(c));
      const previous = calculateCharacter(c);
      const prevResourceState = new Map(
        c.resources.map(r => [r.id, { current: r.current, max: previous.values[`resource:${r.id}`] ?? r.max }])
      );

      const normalizeLabel = (text: string) =>
        text
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim();

      const resolvePresetTarget = (targetId: string): string | null => {
        if (validTargets.has(targetId)) return targetId;
        if (targetId.startsWith('resource:')) {
          const rawKey = targetId.slice(9);
          // Fallback 1: match by built-in resource type (hp, atp, sanidade, evo)
          const byType = c.resources.find(r => r.type === rawKey);
          if (byType && validTargets.has(`resource:${byType.id}`)) return `resource:${byType.id}`;
          // Fallback 2: match by saved resource name
          const savedName = preset.targetNames?.[targetId];
          if (savedName) {
            const norm = normalizeLabel(savedName);
            const byName = c.resources.find(r => normalizeLabel(r.name) === norm);
            if (byName && validTargets.has(`resource:${byName.id}`)) return `resource:${byName.id}`;
          }
        }
        return null;
      };

      const affectedResourceIds = new Set<string>();
      for (const [targetId, rule] of Object.entries(preset.rules)) {
        const resolvedTarget = resolvePresetTarget(targetId);
        if (!resolvedTarget) continue;
        if (rule.mode === 'default') {
          delete c.calculations.rules[resolvedTarget];
        } else {
          const cloned = structuredClone(rule);
          if (cloned.mode === 'progression' && cloned.policy === 'recorded') {
            cloned.history = {
              anchorLevel: characterLevel(c),
              anchorValue: previous.baseValues[resolvedTarget] ?? baseValue(c, resolvedTarget) ?? 0,
              gains: {}
            };
          } else {
            delete cloned.history;
          }
          c.calculations.rules[resolvedTarget] = cloned;
        }
        if (resolvedTarget.startsWith('resource:')) {
          affectedResourceIds.add(resolvedTarget.slice(9));
        }
      }
      if (preset.vitality) {
        if (preset.vitality.hitDie) c.dnd.vitality.hitDie = preset.vitality.hitDie;
        if (preset.vitality.firstLevelFormula) c.dnd.vitality.firstLevelFormula = preset.vitality.firstLevelFormula;
        if (preset.vitality.laterLevelFormula) c.dnd.vitality.laterLevelFormula = preset.vitality.laterLevelFormula;
        if (!preset.rules['resource:hp']) {
          delete c.calculations.rules['resource:hp'];
          const hpRes = c.resources.find(r => r.type === 'hp' || r.id === 'hp');
          if (hpRes) affectedResourceIds.add(hpRes.id);
        }
      }
      if (p.syncClassName !== false && preset.className?.trim()) {
        c.info.class = preset.className.trim();
      }
      c.calculations.activePresetId = preset.id;
      validateCalculations(c);
      const updatedCalc = assertCalculations(c);
      // If an affected resource was at full (or 0), keep it full at the new calculated max!
      for (const resId of affectedResourceIds) {
        const res = c.resources.find(r => r.id === resId);
        const prev = prevResourceState.get(resId);
        const nextMax = updatedCalc.values[`resource:${resId}`];
        if (res && prev && nextMax != null && Number.isFinite(nextMax)) {
          if (prev.current === prev.max || prev.current === 0 || prev.current > nextMax) {
            res.current = nextMax;
          }
        }
      }
      break;
    }
    case 'setSpellcasting':
      delete c.calculations.rules.spellcasting;
      c.calculations.spellcasting = structuredClone(p.data) as SpellcastingConfig;
      validateCalculations(c);
      assertCalculations(c);
      break;
    case 'addCharacteristic':
      c.calculations.characteristics.push({
        id: C.uid('stat'),
        name: String(p.name || 'Nova característica'),
        base: 0
      });
      break;
    case 'removeCharacteristic': {
      const id = String(p.id ?? '');
      c.calculations.characteristics = c.calculations.characteristics.filter(r => r.id !== id);
      delete c.calculations.rules[`characteristic:${id}`];
      break;
    }
    case 'saveEffect': {
      const id = p.id ? String(p.id) : C.uid('effect');
      upsert(c.temporal.effects, { ...(p.data as Record<string, unknown>), id } as Character['temporal']['effects'][number]);
      break;
    }
    case 'activateEffect': {
      const effect = lookup(c.temporal.effects, String(p.id ?? ''));
      if (!effect) throw new Error('Efeito inexistente.');
      if (!effect.active) {
        effect.active = true;
        effect.remaining = effect.duration;
      }
      break;
    }
    case 'deactivateEffect': {
      const effect = lookup(c.temporal.effects, String(p.id ?? ''));
      if (!effect) throw new Error('Efeito inexistente.');
      effect.active = false;
      break;
    }
    case 'removeEffect':
      c.temporal.effects = c.temporal.effects.filter(e => e.id !== String(p.id ?? ''));
      break;
    case 'advanceEvent':
      advanceEvent(c, p.event as TemporalEventKind);
      break;
    default:
      throw new Error(`Comando desconhecido: ${type}`);
  }
  validateCalculations(c);
  if (
    ['removeResource', 'removeCharacteristic', 'saveEntry', 'deleteEntry', 'saveSkillTemplate', 'saveEffect', 'activateEffect'].includes(type)
  ) {
    assertCalculations(c);
  }
  if (type === 'setField' && String(p.path ?? '').includes('Formula')) assertCalculations(c);
}
