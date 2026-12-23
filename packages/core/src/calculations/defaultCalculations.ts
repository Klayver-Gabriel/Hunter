import { ARMOR_SLOTS, ARMOR_TYPES, SKILLS, type AbilityKey } from '../character/catalog.js';
import type { Armor, Buff, Character, Weapon } from '../character/character.js';
import { resolveUniqueModifications, type ModificationRollScope } from '../character/modifications.js';
import { allSkills } from '../character/skillTemplates.js';
import { computeEffectiveLevel, effectiveAttributeModifier } from './calculations.js';
import { proficiencyBonus } from './formulaEvaluator.js';
import { legacyHpBreakdown } from './legacyHpCalculator.js';
import { masteryEffects } from './masteryCalculator.js';

export type FormulaEvaluatorFn = (
  expression: string,
  atLevel?: number,
  extra?: Record<string, number>
) => { value: number; variables: Record<string, number> };

export interface BreakdownResult {
  total: number | null;
  variables?: Record<string, number>;
  [part: string]: unknown;
}

export const equippedWeaponData = (c: Character): Weapon | null =>
  c.library.weapons.find(w => w.id === c.equipment.weaponId) || null;

export const equippedArmorData = (c: Character): Armor[] =>
  ARMOR_SLOTS.map(s => c.library.armors.find(a => a.id === c.equipment.armor[s.key])).filter((a): a is Armor => Boolean(a));

export const buffTotal = (c: Character, key: keyof Pick<Buff, 'attack' | 'damage' | 'armorClass' | 'initiative' | 'hp'>): number =>
  c.buffs.reduce((n, b) => n + (Number(b[key]) || 0), 0);

export function autoModificationBonus(
  c: Character,
  targets: readonly string[],
  scope?: ModificationRollScope
): number {
  return resolveUniqueModifications(c.modifications, targets, {
    ...(scope ? { scope } : {}),
    applyMode: 'auto'
  }).reduce((sum, mod) => sum + (Number(mod.numericBonus) || 0), 0);
}

export function autoModificationArmorBonus(c: Character): number {
  const equippedArmorTargets = equippedArmorData(c).map(a => `armor:${a.id}`);
  const mods = resolveUniqueModifications(
    c.modifications,
    ['metric:armor', ...equippedArmorTargets, 'global'],
    { applyMode: 'auto' }
  );
  return mods.reduce((sum, mod) => {
    if (mod.armorClassBonus != null) return sum + (Number(mod.armorClassBonus) || 0);
    // If attached directly to metric:armor or an equipped armor piece, numericBonus also applies to AC
    const attachedToArmor = mod.attachedTargets.some(
      t => t === 'metric:armor' || equippedArmorTargets.includes(t)
    );
    return sum + (attachedToArmor ? Number(mod.numericBonus) || 0 : 0);
  }, 0);
}

export function defaultBreakdown(
  c: Character,
  id: string,
  resolve: (targetId: string) => number | null,
  formula: FormulaEvaluatorFn,
  weapon: Weapon | null = equippedWeaponData(c)
): BreakdownResult {
  const ability = (key: string): number =>
    effectiveAttributeModifier(resolve(`attribute:${key}`), c.calculations?.attributeModifier);
  const proficiency = (): number => resolve('indicator:proficiency') ?? 0;
  const [kind, key = ''] = id.split(':');

  if (kind === 'attribute') return { total: c.attributes[key as AbilityKey] };
  if (kind === 'characteristic') return { total: c.calculations.characteristics.find(s => s.id === key)?.base ?? 0 };
  if (kind === 'resource') {
    const r = c.resources.find(item => item.id === key);
    if (!r) throw new Error(`Recurso desconhecido: ${key}.`);
    if (r.type === 'hp' || r.id === 'hp') {
      const result = legacyHpBreakdown(c, resolve('attribute:con') ?? c.attributes.con);
      if (result.errors.length) throw new Error(result.errors.join(' · '));
      return { ...result };
    }
    return { total: r.baseMax ?? r.max };
  }
  if (id === 'indicator:proficiency') {
    return { total: proficiencyBonus(computeEffectiveLevel(c.info.level, c.calculations?.leveling)) };
  }
  if (id === 'armor:total') return { total: equippedArmorData(c).reduce((n, a) => n + (Number(a.acBonus) || 0), 0) };
  if (id === 'metric:armor') {
    const a = c.dnd.armor;
    const type = ARMOR_TYPES.find(t => t.value === a.type) || ARMOR_TYPES[0]!;
    const rawDex = ability('des');
    const dex = type.value === 'heavy' ? 0 : type.dexCap == null ? rawDex : Math.min(rawDex, type.dexCap);
    const base = Number(a.base) || 10;
    const armor = (Number(a.armorBonus) || 0) + (resolve('armor:total') ?? 0);
    const shield = Number(a.shield) || 0;
    const buffs = buffTotal(c, 'armorClass') + (Number(a.buffs) || 0) + autoModificationArmorBonus(c);
    return { base, dex, armor, shield, buffs, total: base + dex + armor + shield + buffs };
  }
  if (id === 'metric:initiative') {
    const dex = ability('des');
    const feats = Number(c.dnd.initiative.feats) || 0;
    const buffs =
      buffTotal(c, 'initiative') +
      (Number(c.dnd.initiative.buffs) || 0) +
      (weapon ? masteryEffects(c, weapon).initiative : 0) +
      autoModificationBonus(c, ['metric:initiative']);
    return { dex, buffs, feats, total: dex + buffs + feats };
  }
  if (kind === 'save') {
    const abilityPart = ability(key);
    const proficiencyPart = c.dnd.saves[key as AbilityKey] ? proficiency() : 0;
    return { ability: abilityPart, proficiency: proficiencyPart, total: abilityPart + proficiencyPart };
  }
  if (kind === 'skill') {
    const skill = allSkills(c).find(s => s.key === key) || SKILLS.find(s => s.key === key);
    if (!skill) throw new Error(`Perícia desconhecida: ${key}.`);
    const state = c.dnd.skills[key] || { trainingStepId: null };
    const abilityScore = resolve(`attribute:${skill.ability}`) ?? c.attributes[skill.ability] ?? 0;
    const abilityPart = ability(skill.ability);
    const steps =
      'trainingSteps' in skill && Array.isArray(skill.trainingSteps) ? skill.trainingSteps : [];
    const selectedIndex = state.trainingStepId
      ? steps.findIndex(step => step.id === state.trainingStepId)
      : -1;
    const selectedStep = selectedIndex >= 0 ? steps[selectedIndex] : undefined;
    let training = 0;
    let replacesBaseAbility = false;
    if (selectedStep) {
      if (selectedStep.bonusFormula?.trim()) {
        const evaluated = formula(selectedStep.bonusFormula, undefined, {
          BONUS: Number(selectedStep.bonus) || 0,
          ETAPA: selectedIndex + 1,
          MOD_ATRIBUTO: abilityPart,
          ATRIBUTO: abilityScore
        });
        training = evaluated.value;
        replacesBaseAbility = selectedStep.formulaScope === 'total';
      } else {
        training = Number(selectedStep.bonus) || 0;
      }
    }
    const effectiveAbility = replacesBaseAbility ? 0 : abilityPart;
    const manual = 'bonus' in skill ? Number(skill.bonus) || 0 : 0;
    const modBonus = autoModificationBonus(c, [`skill:${key}`], 'skill');
    const external =
      c.buffs.filter(b => b.skill === key).reduce((n, b) => n + (Number(b.skillBonus) || 0), 0) +
      modBonus;
    const mastery = weapon ? masteryEffects(c, weapon).skills[key] || 0 : 0;
    return {
      ability: effectiveAbility,
      training,
      external,
      mastery,
      manual,
      total: effectiveAbility + training + external + mastery + manual
    };
  }
  if (id === 'metric:passive') {
    const perception = allSkills(c).some(s => s.key === 'perception')
      ? (resolve('skill:perception') ?? 0)
      : (defaultBreakdown(c, 'skill:perception', resolve, formula).total ?? 0);
    return { perception, total: 10 + perception };
  }
  if (kind === 'attack') {
    if (!weapon) return { ability: 0, proficiency: 0, buffs: 0, mastery: 0, total: 0 };
    const effects = masteryEffects(c, weapon);
    if (key === 'bonus') {
      const cfg = weapon.attackRoll;
      const skillBonus = cfg?.skillKey ? (resolve(`skill:${cfg.skillKey}`) ?? 0) : null;
      const abilityPart = skillBonus !== null ? skillBonus : ability(cfg?.ability || weapon.ability || 'for');
      const useProf =
        skillBonus !== null
          ? false
          : cfg?.includeProficiency !== undefined
            ? cfg.includeProficiency
            : weapon.proficient !== false;
      const proficiencyPart = useProf ? proficiency() : 0;
      const modBonus = autoModificationBonus(c, [`weapon:${weapon.id}`, 'global'], 'attack');
      const extra = Number(cfg?.extraBonus) || 0;
      const buffs = buffTotal(c, 'attack') + modBonus + extra;
      const mastery = effects.attack;
      return {
        ability: abilityPart,
        proficiency: proficiencyPart,
        buffs,
        mastery,
        total: abilityPart + proficiencyPart + buffs + mastery
      };
    }
    const dmgCfg = weapon.damageRoll;
    const useAbility = dmgCfg?.includeAbilityModifier !== false;
    const abilityPart = useAbility ? ability(dmgCfg?.ability || weapon.ability || 'for') : 0;
    const modBonus = autoModificationBonus(c, [`weapon:${weapon.id}`, 'global'], 'damage');
    const extra = Number(dmgCfg?.extraBonus) || 0;
    const buffs = buffTotal(c, 'damage') + modBonus + extra;
    const mastery = effects.damage;
    return {
      ability: abilityPart,
      buffs,
      mastery,
      total: abilityPart + buffs + mastery
    };
  }
  if (id === 'spellcasting') {
    const result = formula(c.calculations.spellcasting.formula);
    return { ...result, total: result.value };
  }
  if (kind === 'spell') {
    const s = c.spells.find(item => item.id === key);
    if (!s) throw new Error(`Magia desconhecida: ${key}.`);
    const dt = s.dt || { mode: 'none' as const, bonus: 0, resistance: '' as const };
    if (dt.mode === 'none') return { total: null };
    if (dt.mode === 'fixed') return { total: (dt.fixed ?? 0) + dt.bonus };
    if (dt.mode === 'global') return { total: (resolve('spellcasting') ?? 0) + dt.bonus };
    const result = formula(dt.formula || '', undefined, { CIRCULO: s.circle ?? NaN, BONUS_MAGIA: dt.bonus });
    return { ...result, total: result.value };
  }
  throw new Error(`Componente desconhecido: ${id}.`);
}
