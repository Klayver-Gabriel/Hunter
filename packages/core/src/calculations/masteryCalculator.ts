import * as D from '../character/catalog.js';
import type { Character, MasteryState, Weapon } from '../character/character.js';

export interface MasteryEffects {
  attack: number;
  damage: number;
  initiative: number;
  skills: Record<string, number>;
}

export interface MasteryUnlock {
  level: number;
  name: string;
  effects: MasteryEffects;
  description: string;
}

function emptyEffects(): MasteryEffects {
  return { attack: 0, damage: 0, initiative: 0, skills: {} };
}

function resolveSkillKey(
  value: string,
  skills: ReadonlyArray<{ key: string; name: string }> = D.SKILLS
): string {
  const normalized = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const skill = skills.find(
    item =>
      item.key.toLowerCase() === normalized ||
      item.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() === normalized
  );
  return skill ? skill.key : value;
}

export function parseUnlocks(
  weapon: Pick<Weapon, 'masteryUnlocks'>,
  skills: ReadonlyArray<{ key: string; name: string }> = D.SKILLS
): MasteryUnlock[] {
  return String(weapon.masteryUnlocks || '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const [levelText, name, effectText] = line.split('|').map(part => (part || '').trim());
      const effects = emptyEffects();

      String(effectText || '').split(',').forEach(pair => {
        const parts = pair.split(':').map(part => (part || '').trim());
        let key = parts[0] || '';
        const amount = Number(parts[1]) || 0;

        if (key === 'hunterAttackPercent') key = 'damage';
        if (key === 'attack' || key === 'damage' || key === 'initiative') {
          effects[key] += amount;
          return;
        }
        const rawSkillKey = key.startsWith('skill.')
          ? key.slice(6)
          : key.startsWith('pericia.')
            ? key.slice(8)
            : '';
        const skillKey = resolveSkillKey(rawSkillKey, skills);
        if (skillKey) effects.skills[skillKey] = (effects.skills[skillKey] || 0) + amount;
      });

      return {
        level: Math.max(1, Number(levelText) || 1),
        name: name || 'Técnica',
        effects,
        description: effectText || ''
      };
    });
}

export function masteryState(character: Character, weapon: Pick<Weapon, 'id'>): MasteryState {
  return character.masteries[weapon.id] || { level: 1, xp: 0, xpToNext: 100 };
}

export function masteryEffects(character: Character, weapon: Weapon | null): MasteryEffects {
  if (!weapon) return emptyEffects();
  const currentLevel = masteryState(character, weapon).level;

  return parseUnlocks(weapon)
    .filter(unlock => unlock.level <= currentLevel)
    .reduce<MasteryEffects>((total, unlock) => {
      total.attack += unlock.effects.attack;
      total.damage += unlock.effects.damage;
      total.initiative += unlock.effects.initiative;
      Object.entries(unlock.effects.skills).forEach(([skill, value]) => {
        total.skills[skill] = (total.skills[skill] || 0) + value;
      });
      return total;
    }, emptyEffects());
}
