import { ABILITIES, SKILLS, type AbilityKey } from './catalog.js';
import type { Character } from './character.js';

export interface SkillTemplateRow {
  key: string;
  name: string;
  ability: AbilityKey;
  bonus: number;
}

export interface SkillTables {
  activeId: string;
  templates: Record<string, SkillTemplateRow[]>;
}

export const SKILL_TEMPLATES = Object.freeze([
  { id: 'dnd5e', name: 'Tabela 1' },
  { id: 'tormenta20', name: 'Tabela 2' }
] as const);

const tormentaGroups: ReadonlyArray<readonly [AbilityKey, ReadonlyArray<readonly [string, string]>]> = [
  ['for', [['atletismo', 'Atletismo'], ['luta', 'Luta']]],
  ['des', [['acrobacia', 'Acrobacia'], ['cavalgar', 'Cavalgar'], ['furtividade', 'Furtividade'], ['iniciativa', 'Iniciativa'], ['ladinagem', 'Ladinagem'], ['pilotagem', 'Pilotagem'], ['pontaria', 'Pontaria'], ['reflexos', 'Reflexos']]],
  ['con', [['fortitude', 'Fortitude']]],
  ['int', [['conhecimento', 'Conhecimento'], ['guerra', 'Guerra'], ['investigacao', 'Investigação'], ['misticismo', 'Misticismo'], ['nobreza', 'Nobreza'], ['oficio', 'Ofício']]],
  ['sab', [['cura', 'Cura'], ['intuicao', 'Intuição'], ['percepcao', 'Percepção'], ['religiao', 'Religião'], ['sobrevivencia', 'Sobrevivência'], ['vontade', 'Vontade']]],
  ['car', [['adestramento', 'Adestramento'], ['atuacao', 'Atuação'], ['diplomacia', 'Diplomacia'], ['enganacao', 'Enganação'], ['intimidacao', 'Intimidação'], ['jogatina', 'Jogatina']]]
];

export function createSkillTables(): SkillTables {
  return {
    activeId: 'dnd5e',
    templates: {
      dnd5e: SKILLS.map(skill => ({ ...skill, bonus: 0 })),
      tormenta20: tormentaGroups.flatMap(([ability, skills]) =>
        skills.map(([key, name]) => ({ key: `t20_${key}`, name, ability, bonus: 0 }))
      )
    }
  };
}

export function assertSkillTemplate(id: unknown): asserts id is string {
  if (
    typeof id !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(id) ||
    ['__proto__', 'constructor', 'prototype'].includes(id)
  ) {
    throw new Error('Tabela de perícias inválida.');
  }
}

export function validateSkillTables(tables: unknown): SkillTables {
  if (!tables || typeof tables !== 'object' || Array.isArray(tables)) {
    throw new Error('Tabelas de perícias inválidas.');
  }
  const candidate = tables as Record<string, unknown>;
  assertSkillTemplate(candidate.activeId);
  if (
    !candidate.templates ||
    typeof candidate.templates !== 'object' ||
    Array.isArray(candidate.templates) ||
    Object.keys(candidate.templates).length > 100 ||
    !Object.hasOwn(candidate.templates, candidate.activeId)
  ) {
    throw new Error('Templates de perícias inválidos.');
  }
  const keys = new Set<string>();
  for (const [id, rows] of Object.entries(candidate.templates as Record<string, unknown>)) {
    assertSkillTemplate(id);
    if (!Array.isArray(rows) || rows.length > 100) {
      throw new Error('Cada tabela aceita até 100 perícias.');
    }
    for (const row of rows) {
      if (
        !row ||
        typeof row !== 'object' ||
        Array.isArray(row) ||
        typeof (row as Record<string, unknown>).key !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,100}$/.test((row as Record<string, unknown>).key as string) ||
        ['__proto__', 'constructor', 'prototype'].includes((row as Record<string, unknown>).key as string) ||
        keys.has((row as Record<string, unknown>).key as string)
      ) {
        throw new Error('Identificador de perícia inválido ou duplicado.');
      }
      const typedRow = row as Record<string, unknown>;
      if (typeof typedRow.name !== 'string' || !typedRow.name.trim() || typedRow.name.length > 120) {
        throw new Error('Nome da perícia deve conter de 1 a 120 caracteres.');
      }
      if (!ABILITIES.some(ability => ability.key === typedRow.ability)) {
        throw new Error('Atributo de perícia inválido.');
      }
      if (typeof typedRow.bonus !== 'number' || !Number.isFinite(typedRow.bonus)) {
        throw new Error('Bônus de perícia inválido.');
      }
      keys.add(typedRow.key as string);
    }
  }
  return tables as SkillTables;
}

export function activeSkills(character: Pick<Character, 'skillTables'>): SkillTemplateRow[] {
  const tables = character.skillTables || createSkillTables();
  return tables.templates[tables.activeId] ?? [];
}

export function allSkills(character: Pick<Character, 'skillTables'>): SkillTemplateRow[] {
  return Object.values(character.skillTables?.templates || createSkillTables().templates).flat();
}

export function initializeSkillTables(character: Character): void {
  character.skillTables ??= createSkillTables();
  validateSkillTables(character.skillTables);
  for (const skill of allSkills(character)) {
    const existing = character.dnd.skills[skill.key];
    const state = existing ?? (character.dnd.skills[skill.key] = { proficient: false, expertise: false });
    if (typeof state !== 'object' || Array.isArray(state)) {
      throw new Error('Estado de perícia inválido.');
    }
    state.expertise = Boolean(state.expertise);
    state.proficient = Boolean(state.proficient || state.expertise);
  }
}

export function saveSkillTemplate(character: Character, id: string, skills: SkillTemplateRow[]): void {
  assertSkillTemplate(id);
  if (!Object.hasOwn(character.skillTables.templates, id)) {
    throw new Error('Tabela de perícias inexistente.');
  }
  const tables = structuredClone(character.skillTables);
  tables.templates[id] = structuredClone(skills);
  validateSkillTables(tables);
  for (const skill of tables.templates[id] ?? []) skill.name = skill.name.trim();
  const previous = character.skillTables.templates[id] ?? [];
  const removed = previous.filter(old => !skills.some(skill => skill.key === old.key));
  for (const { key } of removed) {
    if (!SKILLS.some(skill => skill.key === key)) delete character.dnd.skills[key];
    delete character.calculations?.rules[`skill:${key}`];
  }
  character.skillTables = tables;
  initializeSkillTables(character);
}
