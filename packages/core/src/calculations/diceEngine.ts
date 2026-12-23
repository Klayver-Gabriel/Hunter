import { ABILITIES, type AbilityKey } from '../character/catalog.js';
import { ATTRS, uid, type Character, type Weapon } from '../character/character.js';
import { displayName } from '../character/componentCatalog.js';
import {
  resolveUniqueModifications,
  type ModificationApplyMode,
  type ModificationRollScope,
  type SheetModification
} from '../character/modifications.js';
import { activeSkills, allSkills, resolveSkillTrainingStep } from '../character/skillTemplates.js';
import type { SheetAppearance } from '../appearance/sheetAppearance.js';
import { computeAttributeModifier, effectiveAttributeModifier, resolveLevelingConfig } from './calculations.js';
import { calculateCharacter, characterLevel } from './characterCalculator.js';
import { attackBreakdown, damageBreakdown } from './combatCalculator.js';
import { signed } from './common.js';
import {
  evaluateCriticalRule,
  type CriticalEvaluationResult,
  type CriticalRuleConfig
} from './criticalEvaluator.js';
import { saveBreakdown, skillBreakdown } from './skillCalculator.js';
import {
  DICE_LIMITS,
  describeCriticalDamageEffect,
  formatDiceTerms,
  isRollableTarget,
  normalizeCriticalDamageEffect,
  parseDiceExpression,
  type AutoDiceRule,
  type CriticalDamageEffectConfig,
  type DicePoolSelection,
  type DiceTerm,
  type ZeroDiceRule
} from './diceExpression.js';

export type RollKind = 'test' | 'attack' | 'damage';

export interface DieRollOutcome {
  sides: number;
  value: number;
  sign: 1 | -1;
  kept?: boolean;
  sourceLabel?: string;
}

export interface AppliedModificationSummary {
  id: string;
  name: string;
  source: string;
  description?: string;
  applyMode: ModificationApplyMode;
  numericBonus: number;
  diceExpression?: string;
}

export interface RollEvaluationPlan {
  targetId: string;
  targetLabel: string;
  rollKind: RollKind;
  canRoll: boolean;
  formula: string;
  terms: DiceTerm[];
  selection: DicePoolSelection;
  zeroRuleApplied?: boolean;
  modifier: number;
  modifierLabel: string;
  autoSummaries: string[];
  stageExpression: string;
  appliedModifications: AppliedModificationSummary[];
  contextualModifications: SheetModification[];
  criticalRule?: CriticalRuleConfig;
  criticalHit?: boolean;
  criticalDamageEffect?: CriticalDamageEffectConfig;
  critMin?: number;
  error?: string;
}

export interface RollExecutionResult {
  id: string;
  targetId: string;
  targetLabel: string;
  rollKind: RollKind;
  characterName: string;
  formula: string;
  selection: DicePoolSelection;
  zeroRuleApplied?: boolean;
  dice: DieRollOutcome[];
  diceSubtotal: number;
  constantSubtotal: number;
  modifier: number;
  modifierLabel: string;
  appliedModifications?: AppliedModificationSummary[];
  critical?: CriticalEvaluationResult;
  total: number;
  timestamp: string;
}

export interface RollResolutionOptions {
  selectedModificationIds?: readonly string[];
}

export interface ExecuteRollOptions extends RollResolutionOptions {
  appearance?: SheetAppearance;
}

export type DiceRng = (sides: number) => number;

const WEAPON_TARGET_RE = /^weapon:([a-zA-Z0-9_-]{1,100}):(attack|damage|damage_crit)$/;

export function parseWeaponRollTarget(
  targetId: string
): { weaponId: string; kind: 'attack' | 'damage'; criticalHit: boolean } | null {
  const match = targetId.match(WEAPON_TARGET_RE);
  if (!match) return null;
  const rawKind = match[2]!;
  return {
    weaponId: match[1]!,
    kind: rawKind === 'attack' ? 'attack' : 'damage',
    criticalHit: rawKind === 'damage_crit'
  };
}

export function secureRollDie(sides: number): number {
  if (!Number.isInteger(sides) || sides < DICE_LIMITS.minSides || sides > DICE_LIMITS.maxSides) {
    throw new Error(`Dado inválido: d${sides}.`);
  }
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    const buffer = new Uint32Array(1);
    const maxUnbiased = Math.floor(0x100000000 / sides) * sides;
    let value: number;
    do {
      cryptoApi.getRandomValues(buffer);
      value = buffer[0]!;
    } while (value >= maxUnbiased);
    return (value % sides) + 1;
  }
  return Math.floor(Math.random() * sides) + 1;
}

function defaultAbilityForTarget(c: Character, targetId: string): AbilityKey {
  const weaponTarget = parseWeaponRollTarget(targetId);
  if (weaponTarget) {
    const weapon = c.library.weapons.find(w => w.id === weaponTarget.weaponId);
    if (weapon) {
      if (weaponTarget.kind === 'attack') {
        if (weapon.attackRoll?.skillKey) {
          const sk = allSkills(c).find(s => s.key === weapon.attackRoll?.skillKey);
          if (sk) return sk.ability;
        }
        return weapon.attackRoll?.ability || weapon.ability || 'for';
      }
      return weapon.damageRoll?.ability || weapon.ability || 'for';
    }
  }
  if (targetId.startsWith('attribute:')) {
    const key = targetId.slice(10) as AbilityKey;
    if (ATTRS.includes(key)) return key;
  }
  if (targetId.startsWith('save:')) {
    const key = targetId.slice(5) as AbilityKey;
    if (ATTRS.includes(key)) return key;
  }
  if (targetId.startsWith('skill:')) {
    const key = targetId.slice(6);
    const skill = allSkills(c).find(s => s.key === key);
    if (skill) return skill.ability;
  }
  return 'for';
}

export function evaluateAutoDiceQuantity(
  c: Character,
  targetId: string,
  rule: AutoDiceRule,
  appearance?: SheetAppearance
): { count: number; rawValue: number; computed: number; summary: string } {
  const calc = calculateCharacter(c);
  const attrKey = rule.attributeKey || defaultAbilityForTarget(c, targetId);
  const defaultAttrLabel = ABILITIES.find(a => a.key === attrKey)?.label || attrKey.toUpperCase();
  const attrLabel = displayName(c, appearance, `attribute:${attrKey}`, defaultAttrLabel);
  const leveling = resolveLevelingConfig(c.calculations?.leveling);
  const levelLabel = displayName(c, appearance, 'field:info.level', leveling.label);
  const profLabel = displayName(c, appearance, 'indicator:proficiency', 'Proficiência');

  let sourceValue = 0;
  let sourceDescription = '';

  switch (rule.source) {
    case 'attribute_score':
      sourceValue = Number(calc.values[`attribute:${attrKey}`] ?? c.attributes[attrKey] ?? 0);
      sourceDescription = `${attrLabel} (${sourceValue})`;
      break;
    case 'attribute_mod':
      sourceValue = effectiveAttributeModifier(
        Number(calc.values[`attribute:${attrKey}`] ?? c.attributes[attrKey] ?? 10),
        c.calculations?.attributeModifier
      );
      sourceDescription = `Mod. ${attrLabel} (${signed(sourceValue)})`;
      break;
    case 'skill_stage_index': {
      let skillKey = '';
      if (targetId.startsWith('skill:')) {
        skillKey = targetId.slice(6);
      } else {
        const wt = parseWeaponRollTarget(targetId);
        if (wt?.kind === 'attack') {
          const weapon = c.library.weapons.find(w => w.id === wt.weaponId);
          skillKey = weapon?.attackRoll?.skillKey || '';
        }
      }
      if (skillKey) {
        const skill = allSkills(c).find(s => s.key === skillKey);
        const state = c.dnd.skills[skillKey];
        const idx =
          skill && state?.trainingStepId
            ? skill.trainingSteps.findIndex(step => step.id === state.trainingStepId)
            : -1;
        sourceValue = idx >= 0 ? idx + 1 : 0;
      } else {
        sourceValue = 0;
      }
      sourceDescription = `Estágio da perícia (${sourceValue})`;
      break;
    }
    case 'level':
      sourceValue = characterLevel(c);
      sourceDescription = `${levelLabel} (${sourceValue})`;
      break;
    case 'proficiency':
      sourceValue = Number(calc.values['indicator:proficiency'] ?? 0);
      sourceDescription = `${profLabel} (${sourceValue})`;
      break;
  }

  let computed = sourceValue;
  switch (rule.operator) {
    case 'direct':
      computed = sourceValue;
      break;
    case 'add':
      computed = sourceValue + rule.parameter;
      break;
    case 'multiply':
      computed = sourceValue * rule.parameter;
      break;
    case 'divide_floor':
      computed = Math.floor(sourceValue / Math.max(1, rule.parameter));
      break;
  }

  const floored = Number.isFinite(computed) ? Math.floor(computed) : 0;
  const count = Math.max(rule.minDice, Math.min(rule.maxDice, floored));
  const prefix = rule.sign === -1 ? '-' : '+';
  const summary = `${sourceDescription} → ${count > 0 ? `${prefix}${count}d${rule.sides}` : '0 dados'} (lim. ${rule.minDice}..${rule.maxDice})`;
  return { count, rawValue: sourceValue, computed: floored, summary };
}

function selectionSummaryLabel(selection: DicePoolSelection): string {
  if (selection === 'keep_highest') return 'pegar o maior';
  if (selection === 'keep_lowest') return 'pegar o menor';
  return 'somar todos';
}

function tryParseSafeDicePrefix(raw: string, sourceLabel: string): DiceTerm[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    return parseDiceExpression(trimmed, sourceLabel);
  } catch {
    // Legacy buff damageDice might include trailing element text like "3d6 Fogo"
    const prefix = trimmed.match(/^[0-9dD+\-\s]+/)?.[0]?.trim();
    if (!prefix) return [];
    try {
      return parseDiceExpression(prefix, sourceLabel);
    } catch {
      return [];
    }
  }
}

export function resolveTargetRollPlan(
  c: Character,
  targetId: string,
  targetLabel: string,
  appearance?: SheetAppearance,
  options: RollResolutionOptions = {}
): RollEvaluationPlan {
  const weaponTarget = parseWeaponRollTarget(targetId);
  const rollKind: RollKind = weaponTarget ? weaponTarget.kind : 'test';

  if (!weaponTarget && !isRollableTarget(targetId)) {
    return {
      targetId,
      targetLabel,
      rollKind,
      canRoll: false,
      formula: '',
      terms: [],
      selection: 'sum',
      modifier: 0,
      modifierLabel: '',
      autoSummaries: [],
      stageExpression: '',
      appliedModifications: [],
      contextualModifications: []
    };
  }

  const calc = calculateCharacter(c);
  const terms: DiceTerm[] = [];
  const autoSummaries: string[] = [];
  let stageExpression = '';
  let activeSelection: DicePoolSelection;
  let zeroRuleApplied = false;
  let modifier = 0;
  let modifierLabel = '';
  let includeModifier: boolean;
  let hasConfiguredRoll: boolean;
  let baseExpression: string;
  let autoRules: AutoDiceRule[];
  let zeroRule: ZeroDiceRule | undefined;
  let criticalRule: CriticalRuleConfig | undefined;
  let criticalDamageEffect: CriticalDamageEffectConfig | undefined;
  const isCriticalHit = Boolean(weaponTarget?.criticalHit);
  let critMin: number | undefined;

  let modCandidateTargets: string[] = [];
  let modScope: ModificationRollScope = 'all';
  let passiveCountedTargets = new Set<string>();
  let extraBuffDamageTerms: DiceTerm[] = [];

  if (weaponTarget) {
    const weapon = c.library.weapons.find(w => w.id === weaponTarget.weaponId);
    if (!weapon) {
      return {
        targetId,
        targetLabel,
        rollKind,
        canRoll: false,
        formula: '',
        terms: [],
        selection: 'sum',
        modifier: 0,
        modifierLabel: '',
        autoSummaries: [],
        stageExpression: '',
        appliedModifications: [],
        contextualModifications: [],
        error: 'Arma não encontrada na biblioteca.'
      };
    }

    if (weaponTarget.kind === 'attack') {
      const atkCfg = weapon.attackRoll;
      const skillRollFallback =
        atkCfg?.skillKey && !atkCfg.expression?.trim() && !(atkCfg.autoRules && atkCfg.autoRules.length > 0)
          ? c.calculations.rolls?.[`skill:${atkCfg.skillKey}`]
          : undefined;

      hasConfiguredRoll = atkCfg ? atkCfg.enabled !== false : true;
      baseExpression =
        atkCfg !== undefined
          ? (atkCfg.expression || '').trim() ||
            (skillRollFallback?.enabled ? skillRollFallback.expression : '')
          : '1d20';
      autoRules =
        atkCfg?.autoRules && atkCfg.autoRules.length > 0
          ? atkCfg.autoRules
          : skillRollFallback?.enabled && skillRollFallback.autoRules
            ? skillRollFallback.autoRules
            : [];
      zeroRule = atkCfg?.zeroRule ?? (skillRollFallback?.enabled ? skillRollFallback.zeroRule : undefined);
      activeSelection = atkCfg?.selection ?? skillRollFallback?.selection ?? 'sum';
      includeModifier = true;

      const atkBreakdown = attackBreakdown(c, weapon);
      modifier = Number.isFinite(atkBreakdown.total) ? atkBreakdown.total : 0;
      modifierLabel = atkCfg?.skillKey
        ? `Ataque (${displayName(c, appearance, `skill:${atkCfg.skillKey}`, atkCfg.skillKey)})`
        : `Bônus de ataque (${weapon.name})`;

      if (atkCfg?.skillKey) {
        const skill = allSkills(c).find(s => s.key === atkCfg.skillKey);
        const step = skill ? resolveSkillTrainingStep(skill, c.dnd.skills[atkCfg.skillKey]) : null;
        if (step?.rollExpression?.trim()) stageExpression = step.rollExpression.trim();
      }

      critMin = Number(weapon.critMin) || 20;
      criticalRule =
        atkCfg?.criticalRule ??
        c.calculations.criticalRule ?? {
          enabled: true,
          successCondition: 'dado >= margem_critico',
          failureCondition: 'dado == 1',
          successLabel: 'Acerto Crítico',
          failureLabel: 'Erro Crítico'
        };

      modCandidateTargets = [
        `weapon:${weapon.id}`,
        'global',
        ...(atkCfg?.skillKey ? [`skill:${atkCfg.skillKey}`] : [])
      ];
      modScope = 'attack';
      passiveCountedTargets = new Set([`weapon:${weapon.id}`, 'global']);
    } else {
      const dmgCfg = weapon.damageRoll;
      hasConfiguredRoll = dmgCfg ? dmgCfg.enabled !== false : true;
      baseExpression = (dmgCfg?.expression || '').trim() || weapon.damageDice || '1d6';
      autoRules = dmgCfg?.autoRules || [];
      zeroRule = dmgCfg?.zeroRule;
      activeSelection = dmgCfg?.selection ?? 'sum';
      includeModifier = true;

      const dmgBreakdown = damageBreakdown(c, weapon);
      modifier = Number.isFinite(dmgBreakdown.totalBonus) ? dmgBreakdown.totalBonus : 0;
      modifierLabel = `Bônus de dano (${weapon.name})`;
      criticalRule = dmgCfg?.criticalRule;
      if (isCriticalHit) {
        criticalDamageEffect = normalizeCriticalDamageEffect(dmgCfg?.criticalEffect);
      }
      critMin = Number(weapon.critMin) || 20;

      for (const buff of c.buffs) {
        const expr = String(buff.damageDice || '').trim();
        if (expr) {
          extraBuffDamageTerms = extraBuffDamageTerms.concat(
            tryParseSafeDicePrefix(expr, buff.name || 'Buff')
          );
        }
      }

      modCandidateTargets = [`weapon:${weapon.id}`, 'global'];
      modScope = 'damage';
      passiveCountedTargets = new Set([`weapon:${weapon.id}`, 'global']);
    }
  } else {
    const config = c.calculations.rolls?.[targetId];
    hasConfiguredRoll = Boolean(config?.enabled);
    baseExpression = config?.enabled ? config.expression.trim() : '';
    autoRules = config?.enabled ? config.autoRules || [] : [];
    zeroRule = config?.enabled ? config.zeroRule : undefined;
    activeSelection = config?.selection ?? 'sum';
    includeModifier = config ? config.includeTargetModifier !== false : true;
    criticalRule = config?.criticalRule ?? c.calculations.criticalRule;

    if (targetId.startsWith('attribute:')) {
      const key = targetId.slice(10) as AbilityKey;
      const score = calc.values[targetId] ?? c.attributes[key] ?? 10;
      const computedMod = computeAttributeModifier(score, c.calculations?.attributeModifier);
      modifier = computedMod ?? 0;
      modifierLabel = computedMod === null ? 'Sem modificador de atributo' : `Modificador de ${targetLabel}`;
      modCandidateTargets = [targetId, 'global'];
      modScope = 'attribute';
      passiveCountedTargets = new Set();
    } else if (targetId.startsWith('save:')) {
      const key = targetId.slice(5) as AbilityKey;
      modifier = saveBreakdown(c, key).total ?? 0;
      modifierLabel = `Salvaguarda (${targetLabel})`;
      modCandidateTargets = [targetId, `attribute:${key}`, 'global'];
      modScope = 'save';
      passiveCountedTargets = new Set();
    } else if (targetId.startsWith('skill:')) {
      const key = targetId.slice(6);
      const skill = activeSkills(c).find(s => s.key === key) || allSkills(c).find(s => s.key === key);
      if (skill) {
        modifier = skillBreakdown(c, skill).total ?? 0;
        modifierLabel = `Bônus da perícia (${targetLabel})`;
        const step = resolveSkillTrainingStep(skill, c.dnd.skills[key]);
        if (step?.rollExpression && step.rollExpression.trim()) {
          stageExpression = step.rollExpression.trim();
        }
        modCandidateTargets = [targetId, `attribute:${skill.ability}`, 'global'];
      } else {
        modCandidateTargets = [targetId, 'global'];
      }
      modScope = 'skill';
      passiveCountedTargets = new Set([targetId]);
    }
  }

  // Resolve attachable modifications (deduplicated by modification id!)
  const autoMods = resolveUniqueModifications(c.modifications, modCandidateTargets, {
    scope: modScope,
    applyMode: 'auto'
  });
  const contextualMods = resolveUniqueModifications(c.modifications, modCandidateTargets, {
    scope: modScope,
    applyMode: 'contextual'
  });
  const selectedIds = new Set(options.selectedModificationIds || []);
  const chosenContextualMods = contextualMods.filter(m => selectedIds.has(m.id));
  const appliedMods = [...autoMods, ...chosenContextualMods];

  const appliedModifications: AppliedModificationSummary[] = appliedMods.map(m => ({
    id: m.id,
    name: m.name,
    source: m.source,
    ...(m.description ? { description: m.description } : {}),
    applyMode: m.applyMode,
    numericBonus: m.numericBonus,
    ...(m.diceExpression ? { diceExpression: m.diceExpression } : {})
  }));

  try {
    if (hasConfiguredRoll) {
      if (baseExpression) {
        terms.push(...parseDiceExpression(baseExpression, 'Base'));
      }
      let enabledAutoCount = 0;
      let autoPositiveDice = 0;
      let minAutoComputed = 0;
      for (const rule of autoRules) {
        if (!rule.enabled) continue;
        enabledAutoCount += 1;
        const evaluated = evaluateAutoDiceQuantity(c, targetId, rule, appearance);
        autoSummaries.push(evaluated.summary);
        if (evaluated.computed < minAutoComputed) minAutoComputed = evaluated.computed;
        if (evaluated.count > 0) {
          if (rule.sign !== -1) autoPositiveDice += evaluated.count;
          terms.push({
            kind: 'dice',
            sign: rule.sign === -1 ? -1 : 1,
            count: evaluated.count,
            sides: rule.sides,
            sourceLabel: 'Automático'
          });
        }
      }
      if (enabledAutoCount > 0 && autoPositiveDice === 0 && zeroRule?.enabled) {
        const extra = zeroRule.extraPerNegative && minAutoComputed < 0 ? Math.abs(minAutoComputed) : 0;
        const fallbackCount = Math.min(DICE_LIMITS.maxDicePerTerm, Math.max(1, zeroRule.count + extra));
        terms.push({
          kind: 'dice',
          sign: 1,
          count: fallbackCount,
          sides: zeroRule.sides,
          sourceLabel: 'Regra de zero'
        });
        activeSelection = zeroRule.selection;
        zeroRuleApplied = true;
        autoSummaries.push(
          `Regra ≤ 0 → ${fallbackCount}d${zeroRule.sides} (${selectionSummaryLabel(zeroRule.selection)})`
        );
      }
    }

    if (stageExpression) {
      terms.push(...parseDiceExpression(stageExpression, 'Estágio'));
    }

    if (extraBuffDamageTerms.length > 0) {
      terms.push(...extraBuffDamageTerms);
    }

    // Add dice and uncounted numeric bonuses from applied modifications (never double-counting!)
    let extraModBonus = 0;
    for (const mod of appliedMods) {
      if (mod.diceExpression.trim()) {
        terms.push(...parseDiceExpression(mod.diceExpression, `Mod: ${mod.name}`));
      }
      const alreadyCountedPassively =
        includeModifier &&
        mod.applyMode === 'auto' &&
        mod.attachedTargets.some(t => passiveCountedTargets.has(t));
      if (!alreadyCountedPassively && mod.numericBonus !== 0) {
        extraModBonus += mod.numericBonus;
      }
    }

    // Apply Critical Damage Effect when rolling critical damage (`weapon:<id>:damage_crit`)
    let critMaxDiceBonus = 0;
    if (isCriticalHit && criticalDamageEffect) {
      const isAffectedTerm = (term: DiceTerm): boolean => {
        if (term.kind !== 'dice' || term.sign < 0) return false;
        if (criticalDamageEffect!.applyToModifications) return true;
        return !term.sourceLabel?.startsWith('Mod:');
      };

      if (criticalDamageEffect.mode === 'multiply_dice') {
        const mult = criticalDamageEffect.multiplier ?? 2;
        for (let i = 0; i < terms.length; i++) {
          const term = terms[i]!;
          if (isAffectedTerm(term) && term.kind === 'dice') {
            terms[i] = { ...term, count: term.count * mult };
          }
        }
      } else if (criticalDamageEffect.mode === 'extra_dice') {
        const extraExpr = criticalDamageEffect.extraDice?.trim();
        if (extraExpr) {
          terms.push(...parseDiceExpression(extraExpr, 'Crítico'));
        }
      } else if (criticalDamageEffect.mode === 'max_dice_plus_roll') {
        for (const term of terms) {
          if (isAffectedTerm(term) && term.kind === 'dice') {
            critMaxDiceBonus += term.count * term.sides;
          }
        }
      }
    }

    const totalDice = terms.reduce((sum, t) => sum + (t.kind === 'dice' ? t.count : 0), 0);
    if (totalDice > DICE_LIMITS.maxTotalDice) {
      return {
        targetId,
        targetLabel,
        rollKind,
        canRoll: false,
        formula: '',
        terms: [],
        selection: activeSelection,
        zeroRuleApplied,
        modifier: 0,
        modifierLabel,
        autoSummaries,
        stageExpression,
        appliedModifications,
        contextualModifications: contextualMods,
        criticalRule,
        ...(isCriticalHit ? { criticalHit: true, criticalDamageEffect } : {}),
        critMin,
        error: `A soma de dados (${totalDice}) ultrapassa o limite seguro de ${DICE_LIMITS.maxTotalDice} dados.`
      };
    }

    const hasAnyConfiguredRoll = hasConfiguredRoll || Boolean(stageExpression);
    const hasDiceOrTerms = terms.length > 0;
    const appliedModifier = (includeModifier ? modifier : 0) + extraModBonus;
    const canRoll = hasAnyConfiguredRoll && hasDiceOrTerms;
    let formula = canRoll ? formatDiceTerms(terms, appliedModifier, activeSelection) : '';
    if (canRoll && isCriticalHit && criticalDamageEffect) {
      const mult = criticalDamageEffect.multiplier ?? 2;
      if (criticalDamageEffect.mode === 'multiply_total') {
        formula = `(${formula}) × ${mult}`;
      } else if (criticalDamageEffect.mode === 'multiply_dice_result') {
        const diceOnly = formatDiceTerms(terms, 0, activeSelection);
        const modSuffix =
          appliedModifier !== 0
            ? appliedModifier > 0
              ? ` + ${appliedModifier}`
              : ` - ${Math.abs(appliedModifier)}`
            : '';
        formula = `(${diceOnly}) × ${mult}${modSuffix}`;
      } else if (criticalDamageEffect.mode === 'max_dice_plus_roll' && critMaxDiceBonus > 0) {
        const diceOnly = formatDiceTerms(terms, 0, activeSelection);
        const modSuffix =
          appliedModifier !== 0
            ? appliedModifier > 0
              ? ` + ${appliedModifier}`
              : ` - ${Math.abs(appliedModifier)}`
            : '';
        formula = `${diceOnly} + ${critMaxDiceBonus} (máx.)${modSuffix}`;
      }
    }

    return {
      targetId,
      targetLabel,
      rollKind,
      canRoll,
      formula,
      terms,
      selection: activeSelection,
      zeroRuleApplied,
      modifier: appliedModifier,
      modifierLabel: includeModifier
        ? modifierLabel
        : extraModBonus !== 0
          ? 'Bônus de modificações'
          : 'Sem modificador da ficha',
      autoSummaries,
      stageExpression,
      appliedModifications,
      contextualModifications: contextualMods,
      criticalRule,
      ...(isCriticalHit ? { criticalHit: true, criticalDamageEffect } : {}),
      critMin
    };
  } catch (err) {
    return {
      targetId,
      targetLabel,
      rollKind,
      canRoll: false,
      formula: '',
      terms: [],
      selection: activeSelection,
      zeroRuleApplied,
      modifier: 0,
      modifierLabel,
      autoSummaries,
      stageExpression,
      appliedModifications,
      contextualModifications: contextualMods,
      criticalRule,
      critMin,
      error: err instanceof Error ? err.message : 'Expressão de rolagem inválida.'
    };
  }
}

export function executeTargetRoll(
  c: Character,
  targetId: string,
  targetLabel: string,
  rng: DiceRng = secureRollDie,
  options: ExecuteRollOptions = {}
): RollExecutionResult {
  const plan = resolveTargetRollPlan(c, targetId, targetLabel, options.appearance, options);
  if (plan.error) throw new Error(plan.error);
  if (!plan.canRoll) {
    throw new Error('Rolagem não configurada para este elemento.');
  }

  const dice: DieRollOutcome[] = [];
  let constantSubtotal = 0;

  for (const term of plan.terms) {
    if (term.kind === 'dice') {
      for (let i = 0; i < term.count; i++) {
        const value = rng(term.sides);
        if (!Number.isInteger(value) || value < 1 || value > term.sides) {
          throw new Error('Resultado de dado fora do intervalo válido.');
        }
        dice.push({
          sides: term.sides,
          value,
          sign: term.sign,
          kept: true,
          ...(term.sourceLabel ? { sourceLabel: term.sourceLabel } : {})
        });
      }
    } else {
      constantSubtotal += term.sign * term.value;
    }
  }

  if (plan.selection === 'keep_highest' || plan.selection === 'keep_lowest') {
    const isPoolSource = (label?: string) =>
      label !== 'Estágio' && !label?.startsWith('Mod:');
    let candidateIndices = dice
      .map((d, idx) => (d.sign === 1 && isPoolSource(d.sourceLabel) ? idx : -1))
      .filter(idx => idx >= 0);
    if (candidateIndices.length === 0) {
      candidateIndices = dice
        .map((d, idx) => (d.sign === 1 ? idx : -1))
        .filter(idx => idx >= 0);
    }
    if (candidateIndices.length > 0) {
      let bestIdx = candidateIndices[0]!;
      for (const idx of candidateIndices) {
        const current = dice[idx]!.value;
        const best = dice[bestIdx]!.value;
        if (
          (plan.selection === 'keep_highest' && current > best) ||
          (plan.selection === 'keep_lowest' && current < best)
        ) {
          bestIdx = idx;
        }
      }
      for (const idx of candidateIndices) {
        dice[idx]!.kept = idx === bestIdx;
      }
    }
  }

  let diceSubtotal = 0;
  let affectedDiceSubtotal = 0;
  let affectedMaxDiceBonus = 0;
  for (const die of dice) {
    if (die.kept !== false) {
      const signedVal = die.sign * die.value;
      diceSubtotal += signedVal;
      const isAffected =
        die.sign >= 0 &&
        (plan.criticalDamageEffect?.applyToModifications || !die.sourceLabel?.startsWith('Mod:'));
      if (isAffected) {
        affectedDiceSubtotal += signedVal;
        affectedMaxDiceBonus += die.sides;
      }
    }
  }

  let total = diceSubtotal + constantSubtotal + plan.modifier;
  let critical: CriticalEvaluationResult | undefined;

  if (plan.criticalHit && plan.criticalDamageEffect) {
    const eff = plan.criticalDamageEffect;
    const mult = eff.multiplier ?? 2;
    const effectDesc = describeCriticalDamageEffect(eff);
    let reason = '';

    if (eff.mode === 'multiply_dice') {
      reason = `Dados multiplicados por ${mult}× na rolagem (${diceSubtotal} nos dados + ${plan.modifier + constantSubtotal} de bônus).`;
    } else if (eff.mode === 'multiply_dice_result') {
      const unaffected = diceSubtotal - affectedDiceSubtotal;
      const multipliedDice = affectedDiceSubtotal * mult + unaffected;
      total = multipliedDice + constantSubtotal + plan.modifier;
      reason = `Resultado dos dados (${affectedDiceSubtotal}) × ${mult} = ${affectedDiceSubtotal * mult}${unaffected !== 0 ? ` + ${unaffected} (mods)` : ''} + ${plan.modifier + constantSubtotal} de bônus.`;
    } else if (eff.mode === 'multiply_total') {
      const baseTotal = total;
      total = baseTotal * mult;
      reason = `Valor total (${baseTotal}) multiplicado por ${mult}× = ${total}.`;
    } else if (eff.mode === 'max_dice_plus_roll') {
      total = diceSubtotal + affectedMaxDiceBonus + constantSubtotal + plan.modifier;
      reason = `Máximo dos dados (+${affectedMaxDiceBonus}) + rolagem (${diceSubtotal}) + bônus (${plan.modifier + constantSubtotal}) = ${total}.`;
    } else if (eff.mode === 'extra_dice') {
      reason = `Dados extras de crítico (+${eff.extraDice || '1d6'}) somados à rolagem.`;
    }

    critical = {
      outcome: 'critical_success',
      label: `Dano Crítico (${effectDesc})`,
      ruleUsed: effectDesc,
      reason
    };
  } else {
    critical = evaluateCriticalRule(plan.criticalRule, {
      dice,
      diceSubtotal,
      modifier: plan.modifier,
      total,
      critMin: plan.critMin
    });
  }

  if (!Number.isSafeInteger(total)) {
    throw new Error('Resultado da rolagem excedeu os limites numéricos seguros.');
  }

  return {
    id: uid('roll'),
    targetId,
    targetLabel,
    rollKind: plan.rollKind,
    characterName: c.info.name?.trim() || 'Personagem',
    formula: plan.formula,
    selection: plan.selection,
    ...(plan.zeroRuleApplied ? { zeroRuleApplied: true } : {}),
    dice,
    diceSubtotal,
    constantSubtotal,
    modifier: plan.modifier,
    modifierLabel: plan.modifierLabel,
    ...(plan.appliedModifications.length > 0
      ? { appliedModifications: plan.appliedModifications }
      : {}),
    ...(critical ? { critical } : {}),
    total,
    timestamp: new Date().toISOString()
  };
}

export function resolveWeaponRollPlan(
  c: Character,
  weapon: Pick<Weapon, 'id' | 'name'>,
  kind: 'attack' | 'damage' | 'damage_crit',
  appearance?: SheetAppearance,
  options: RollResolutionOptions = {}
): RollEvaluationPlan {
  const label =
    kind === 'attack'
      ? `Ataque · ${weapon.name}`
      : kind === 'damage_crit'
        ? `Dano Crítico · ${weapon.name}`
        : `Dano · ${weapon.name}`;
  return resolveTargetRollPlan(c, `weapon:${weapon.id}:${kind}`, label, appearance, options);
}

export function executeWeaponRoll(
  c: Character,
  weapon: Pick<Weapon, 'id' | 'name'>,
  kind: 'attack' | 'damage' | 'damage_crit',
  rng: DiceRng = secureRollDie,
  options: ExecuteRollOptions = {}
): RollExecutionResult {
  const label =
    kind === 'attack'
      ? `Ataque · ${weapon.name}`
      : kind === 'damage_crit'
        ? `Dano Crítico · ${weapon.name}`
        : `Dano · ${weapon.name}`;
  return executeTargetRoll(c, `weapon:${weapon.id}:${kind}`, label, rng, options);
}
