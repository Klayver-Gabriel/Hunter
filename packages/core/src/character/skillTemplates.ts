import { ABILITIES, SKILLS, type AbilityKey } from './catalog.js';
import type { Character, SkillState } from './character.js';
import { validateDiceExpression } from '../calculations/diceExpression.js';
import { evaluate, formulaReferences } from '../calculations/formulaEvaluator.js';

export const MAX_TRAINING_STEPS_PER_SKILL = 10;
export const MAX_TRAINING_STEP_FORMULA_LENGTH = 240;

export const TRAINING_STEP_FORMULA_VARIABLES: ReadonlyArray<{ name: string; description: string }> = [
  { name: 'PROFICIENCIA', description: 'Bônus de proficiência atual (configurável)' },
  { name: 'NIVEL', description: 'Nível efetivo (ou patamar no modo NEX)' },
  { name: 'NIVEL_BRUTO', description: 'Valor bruto do campo de nível / NEX' },
  { name: 'MOD_ATRIBUTO', description: 'Modificador do atributo vinculado à própria perícia' },
  { name: 'ATRIBUTO', description: 'Valor/pontuação do atributo vinculado à própria perícia' },
  { name: 'ETAPA', description: 'Número da etapa (1, 2, 3...)' },
  { name: 'BONUS', description: 'Valor numérico base da etapa' },
  { name: 'MOD_FOR … MOD_CAR', description: 'Modificador de um atributo específico' },
  { name: 'FOR … CAR', description: 'Pontuação direta de um atributo específico' }
];

const ALLOWED_STEP_FORMULA_VARS = new Set([
  'NIVEL',
  'NIVEL_BRUTO',
  'PROFICIENCIA',
  'MOD_ATRIBUTO',
  'ATRIBUTO',
  'ETAPA',
  'BONUS',
  'FOR',
  'DES',
  'CON',
  'INT',
  'SAB',
  'CAR',
  'MOD_FOR',
  'MOD_DES',
  'MOD_CON',
  'MOD_INT',
  'MOD_SAB',
  'MOD_CAR'
]);

const SAMPLE_STEP_FORMULA_VARS: Record<string, number> = Object.fromEntries(
  [...ALLOWED_STEP_FORMULA_VARS].map(name => [name, 4])
);

export function validateTrainingStepFormula(raw: unknown): string {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') {
    throw new Error('Fórmula de bônus da etapa deve ser um texto.');
  }
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > MAX_TRAINING_STEP_FORMULA_LENGTH) {
    throw new Error(
      `Fórmula de bônus da etapa deve ter no máximo ${MAX_TRAINING_STEP_FORMULA_LENGTH} caracteres.`
    );
  }
  for (const ref of formulaReferences(trimmed)) {
    if (!ALLOWED_STEP_FORMULA_VARS.has(ref)) {
      throw new Error(
        `Variável não suportada na fórmula da etapa: "${ref}". Use PROFICIENCIA, NIVEL, NIVEL_BRUTO, MOD_ATRIBUTO, ATRIBUTO, ETAPA, BONUS, atributos (FOR..CAR) ou modificadores (MOD_FOR..MOD_CAR).`
      );
    }
  }
  evaluate(trimmed, SAMPLE_STEP_FORMULA_VARS);
  return trimmed;
}

export type TrainingStepFormulaScope = 'bonus' | 'total';

export interface SkillTrainingStep {
  id: string;
  name: string;
  bonus: number;
  bonusFormula?: string;
  formulaScope?: TrainingStepFormulaScope;
  rollExpression?: string;
}

export interface SkillTemplateRow {
  key: string;
  name: string;
  ability: AbilityKey;
  bonus: number;
  trainingSteps: SkillTrainingStep[];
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

export function defaultTrainingStepsForTemplate(templateId: string): SkillTrainingStep[] {
  if (templateId === 'dnd5e') {
    return [
      { id: 'proficient', name: 'Treinado', bonus: 2 },
      { id: 'expertise', name: 'Especialista', bonus: 4 }
    ];
  }
  return [{ id: 'trained', name: 'Treinado', bonus: 2 }];
}

export function validateTrainingSteps(steps: unknown): SkillTrainingStep[] {
  if (!Array.isArray(steps) || steps.length > MAX_TRAINING_STEPS_PER_SKILL) {
    throw new Error(`Cada perícia aceita até ${MAX_TRAINING_STEPS_PER_SKILL} etapas de treinamento.`);
  }
  const seenIds = new Set<string>();
  const normalized: SkillTrainingStep[] = [];
  for (const step of steps) {
    if (!step || typeof step !== 'object' || Array.isArray(step)) {
      throw new Error('Etapa de treinamento inválida.');
    }
    const candidate = step as Record<string, unknown>;
    if (
      typeof candidate.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(candidate.id) ||
      ['__proto__', 'constructor', 'prototype'].includes(candidate.id) ||
      seenIds.has(candidate.id)
    ) {
      throw new Error('Identificador de etapa de treinamento inválido ou duplicado.');
    }
    if (typeof candidate.name !== 'string' || !candidate.name.trim() || candidate.name.trim().length > 80) {
      throw new Error('Nome da etapa de treinamento deve conter de 1 a 80 caracteres.');
    }
    if (typeof candidate.bonus !== 'number' || !Number.isFinite(candidate.bonus)) {
      throw new Error('Bônus da etapa de treinamento inválido.');
    }
    const bonusFormula =
      candidate.bonusFormula !== undefined && candidate.bonusFormula !== ''
        ? validateTrainingStepFormula(candidate.bonusFormula)
        : '';
    const rawScope = candidate.formulaScope;
    if (rawScope !== undefined && rawScope !== 'bonus' && rawScope !== 'total') {
      throw new Error('Escopo de fórmula da etapa de treinamento inválido.');
    }
    const formulaScope: TrainingStepFormulaScope | undefined =
      bonusFormula && rawScope === 'total' ? 'total' : undefined;
    const rollExpression =
      candidate.rollExpression !== undefined && candidate.rollExpression !== ''
        ? validateDiceExpression(candidate.rollExpression, { allowEmpty: true })
        : '';
    seenIds.add(candidate.id);
    normalized.push({
      id: candidate.id,
      name: candidate.name.trim(),
      bonus: candidate.bonus,
      ...(bonusFormula ? { bonusFormula } : {}),
      ...(formulaScope ? { formulaScope } : {}),
      ...(rollExpression ? { rollExpression } : {})
    });
  }
  return normalized;
}

export function normalizeTrainingSteps(steps: unknown, templateId: string): SkillTrainingStep[] {
  if (steps === undefined) return defaultTrainingStepsForTemplate(templateId);
  return validateTrainingSteps(steps);
}

export function resolveSkillTrainingStep(
  skill: Pick<SkillTemplateRow, 'trainingSteps'> | { trainingSteps?: SkillTrainingStep[] },
  state?: SkillState | null
): SkillTrainingStep | null {
  if (!state?.trainingStepId || !Array.isArray(skill.trainingSteps)) return null;
  return skill.trainingSteps.find(step => step.id === state.trainingStepId) ?? null;
}

export function migrateLegacySkillState(raw: unknown, steps: SkillTrainingStep[]): SkillState {
  if (raw == null) return { trainingStepId: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Estado de perícia inválido.');
  }
  const candidate = raw as Record<string, unknown>;
  if (Object.hasOwn(candidate, 'trainingStepId')) {
    const stepId = candidate.trainingStepId;
    if (stepId === null || stepId === '' || stepId === undefined) {
      return { trainingStepId: null };
    }
    if (typeof stepId !== 'string') {
      throw new Error('Estado de perícia inválido.');
    }
    return {
      trainingStepId: steps.some(step => step.id === stepId) ? stepId : null
    };
  }
  const hasExpertise = Boolean(candidate.expertise);
  const hasProficient = Boolean(candidate.proficient || hasExpertise);
  if (hasExpertise) {
    const exact = steps.find(step => step.id === 'expertise' || step.id === 'expert');
    if (exact) return { trainingStepId: exact.id };
    if (steps.length >= 2) return { trainingStepId: steps[steps.length - 1]!.id };
    return { trainingStepId: steps[0]?.id ?? null };
  }
  if (hasProficient) {
    const exact = steps.find(step => step.id === 'proficient' || step.id === 'trained');
    if (exact) return { trainingStepId: exact.id };
    const positive = steps.find(step => step.bonus > 0);
    return { trainingStepId: positive?.id ?? steps[0]?.id ?? null };
  }
  return { trainingStepId: null };
}

export function createSkillTables(): SkillTables {
  return {
    activeId: 'dnd5e',
    templates: {
      dnd5e: SKILLS.map(skill => ({
        ...skill,
        bonus: 0,
        trainingSteps: defaultTrainingStepsForTemplate('dnd5e')
      })),
      tormenta20: tormentaGroups.flatMap(([ability, skills]) =>
        skills.map(([key, name]) => ({
          key: `t20_${key}`,
          name,
          ability,
          bonus: 0,
          trainingSteps: defaultTrainingStepsForTemplate('tormenta20')
        }))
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
      if (typedRow.trainingSteps !== undefined) {
        validateTrainingSteps(typedRow.trainingSteps);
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
  for (const [templateId, rows] of Object.entries(character.skillTables.templates)) {
    for (const skill of rows) {
      skill.trainingSteps = normalizeTrainingSteps(skill.trainingSteps, templateId);
      const existing = character.dnd.skills[skill.key];
      character.dnd.skills[skill.key] = migrateLegacySkillState(existing, skill.trainingSteps);
    }
  }
}

export function saveSkillTemplate(character: Character, id: string, skills: SkillTemplateRow[]): void {
  assertSkillTemplate(id);
  if (!Object.hasOwn(character.skillTables.templates, id)) {
    throw new Error('Tabela de perícias inexistente.');
  }
  const tables = structuredClone(character.skillTables);
  tables.templates[id] = structuredClone(skills).map(skill => ({
    ...skill,
    trainingSteps: normalizeTrainingSteps(skill.trainingSteps, id)
  }));
  validateSkillTables(tables);
  for (const skill of tables.templates[id] ?? []) skill.name = skill.name.trim();
  const previous = character.skillTables.templates[id] ?? [];
  const removed = previous.filter(old => !skills.some(skill => skill.key === old.key));
  for (const { key } of removed) {
    if (!SKILLS.some(skill => skill.key === key)) delete character.dnd.skills[key];
    delete character.calculations?.rules[`skill:${key}`];
    if (character.calculations?.rolls) delete character.calculations.rolls[`skill:${key}`];
  }
  character.skillTables = tables;
  initializeSkillTables(character);
}
