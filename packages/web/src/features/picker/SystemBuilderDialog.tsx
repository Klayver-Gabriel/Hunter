import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ABILITIES,
  ATTRS,
  DEFAULT_RESOURCES,
  createAppearance,
  createCalculations,
  createDefaultSystem,
  uid,
  validateDiceExpression,
  validateSystemProfile,
  type AbilityKey,
  type AttributeModifierConfig,
  type AutoDiceRule,
  type CalculationPreset,
  type DicePoolSelection,
  type Resource,
  type RollConfig,
  type SkillTemplateRow,
  type SkillTrainingStep,
  type SystemProfile,
  type ZeroDiceRule
} from '@cheets/core';
import { AttributeModifierEditor } from '../customization/AttributeModifierEditor.js';
import { CalculationPresetsEditor } from '../customization/CalculationPresetsEditor.js';
import { CriticalRuleEditor } from '../customization/CriticalRuleEditor.js';
import { LevelingConfigEditor, ORDEM_NEX_LEVELING_PRESET } from '../customization/LevelingConfigEditor.js';
import { ProficiencyRuleEditor } from '../customization/ProficiencyRuleEditor.js';
import { SkillTrainingStepsEditor } from '../rules/SkillTrainingStepsEditor.js';
import {
  exportSystemTemplateJSONFile,
  readSystemTemplateFile
} from '../../infrastructure/jsonFiles.js';

export type SystemBuilderMode =
  | { kind: 'create' }
  | { kind: 'edit'; profile: SystemProfile };

interface SystemBuilderDialogProps {
  mode: SystemBuilderMode | null;
  existingSystems: SystemProfile[];
  busy: boolean;
  onClose: () => void;
  onCreate: (input: { title: string; config: SystemProfile['config'] }) => Promise<boolean>;
  onSave: (profile: SystemProfile) => Promise<boolean>;
}

type BuilderTab = 'identity' | 'attributes' | 'skills' | 'rolls';

interface StarterBlueprint {
  id: string;
  name: string;
  badge: string;
  description: string;
  build: () => SystemProfile['config'];
}

const STEP_PRESETS: ReadonlyArray<{ id: string; label: string; steps: SkillTrainingStep[] }> = [
  {
    id: 'four-tier',
    label: '4 etapas (0 / +5 / +10 / +15)',
    steps: [
      { id: 'destreinado', name: 'Destreinado', bonus: 0 },
      { id: 'treinado', name: 'Treinado', bonus: 5 },
      { id: 'veterano', name: 'Veterano', bonus: 10 },
      { id: 'expert', name: 'Expert', bonus: 15 }
    ]
  },
  {
    id: 'three-tier',
    label: '3 etapas (+1 / +3 / +5)',
    steps: [
      { id: 'iniciante', name: 'Iniciante', bonus: 1 },
      { id: 'proficiente', name: 'Proficiente', bonus: 3 },
      { id: 'mestre', name: 'Mestre', bonus: 5 }
    ]
  },
  {
    id: 'two-tier',
    label: '2 etapas (+2 / +4)',
    steps: [
      { id: 'treinado', name: 'Treinado', bonus: 2 },
      { id: 'especialista', name: 'Especialista', bonus: 4 }
    ]
  },
  {
    id: 'none',
    label: 'Sem etapas (somente +0)',
    steps: []
  }
];

function makeRollsForSkills(
  skills: SkillTemplateRow[],
  expression: string,
  includeTargetModifier = true,
  autoRules: AutoDiceRule[] = [],
  options: { selection?: DicePoolSelection; zeroRule?: ZeroDiceRule } = {}
): Record<string, RollConfig> {
  const rolls: Record<string, RollConfig> = {};
  const template = (): RollConfig => ({
    enabled: true,
    expression,
    includeTargetModifier,
    ...(options.selection && options.selection !== 'sum' ? { selection: options.selection } : {}),
    autoRules: structuredClone(autoRules),
    ...(options.zeroRule ? { zeroRule: structuredClone(options.zeroRule) } : {})
  });
  for (const attr of ATTRS) {
    rolls[`attribute:${attr}`] = template();
    rolls[`save:${attr}`] = template();
  }
  for (const skill of skills) {
    rolls[`skill:${skill.key}`] = template();
  }
  return rolls;
}

function makeAttributePoolPreset(skills: SkillTemplateRow[]): Record<string, RollConfig> {
  const autoRules: AutoDiceRule[] = [
    {
      id: 'attr_pool',
      enabled: true,
      source: 'attribute_score',
      operator: 'direct',
      parameter: 0,
      sides: 20,
      sign: 1,
      minDice: 0,
      maxDice: 10
    }
  ];
  const zeroRule: ZeroDiceRule = {
    enabled: true,
    count: 2,
    sides: 20,
    selection: 'keep_lowest',
    extraPerNegative: true
  };
  return makeRollsForSkills(skills, '', true, autoRules, {
    selection: 'keep_highest',
    zeroRule
  });
}

const STARTER_BLUEPRINTS: readonly StarterBlueprint[] = [
  {
    id: 'fantasy-d20',
    name: 'Fantasia Clássica (d20)',
    badge: 'd20',
    description: 'Atributos base 10, perícias clássicas, 2 etapas de treinamento e rolagem 1d20 pronta.',
    build: () => {
      const base = createDefaultSystem('dnd5e').config;
      base.calculations.rolls = makeRollsForSkills(base.skills, '1d20', true);
      base.calculations.presets = [
        {
          id: 'preset_guerreiro',
          name: 'Guerreiro',
          className: 'Guerreiro',
          description: 'PV robusto (10 + MOD_CON no 1º nível, +6 + MOD_CON por nível).',
          rules: {
            'resource:hp': {
              mode: 'progression',
              initial: '10 + MOD_CON',
              gain: '6 + MOD_CON',
              policy: 'current',
              bonuses: []
            }
          }
        },
        {
          id: 'preset_mago',
          name: 'Mago',
          className: 'Mago',
          description: 'PV reduzido e reserva arcana escalando com Inteligência.',
          rules: {
            'resource:hp': {
              mode: 'progression',
              initial: '6 + MOD_CON',
              gain: '4 + MOD_CON',
              policy: 'current',
              bonuses: []
            },
            'resource:atp': {
              mode: 'progression',
              initial: '10 + MOD_INT',
              gain: '5 + MOD_INT',
              policy: 'current',
              bonuses: []
            }
          }
        }
      ];
      return base;
    }
  },
  {
    id: 'mystery-4tier',
    name: 'Investigação & Mistério',
    badge: 'Pool Nd20',
    description:
      'NEX de 5 em 5% (sem Rank), sem modificador nos atributos, pool Nd20 (maior; 0 → 2d20 menor), 4 etapas (+0/+5/+10/+15) e PV/Sanidade/PE.',
    build: () => {
      const steps = structuredClone(STEP_PRESETS[0]!.steps);
      const skills: SkillTemplateRow[] = [
        { key: 'inv_atletismo', name: 'Atletismo', ability: 'for', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_luta', name: 'Luta', ability: 'for', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_acrobacia', name: 'Acrobacia', ability: 'des', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_furtividade', name: 'Furtividade', ability: 'des', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_pontaria', name: 'Pontaria', ability: 'des', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_reflexos', name: 'Reflexos', ability: 'des', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_fortitude', name: 'Fortitude', ability: 'con', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_investigacao', name: 'Investigação', ability: 'int', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_ocultismo', name: 'Ocultismo', ability: 'int', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_tecnologia', name: 'Tecnologia', ability: 'int', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_intuicao', name: 'Intuição', ability: 'sab', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_percepcao', name: 'Percepção', ability: 'sab', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_vontade', name: 'Vontade', ability: 'sab', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_diplomacia', name: 'Diplomacia', ability: 'car', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_enganacao', name: 'Enganação', ability: 'car', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'inv_intimidacao', name: 'Intimidação', ability: 'car', bonus: 0, trainingSteps: structuredClone(steps) }
      ];
      const calculations = createCalculations();
      calculations.attributeModifier = { mode: 'none' };
      calculations.leveling = { ...ORDEM_NEX_LEVELING_PRESET };
      calculations.rolls = makeAttributePoolPreset(skills);
      calculations.presets = [
        {
          id: 'preset_combatente',
          name: 'Combatente',
          className: 'Combatente',
          description: 'PV alto (+4+Vigor por NEX), Sanidade 12 (+3/NEX), Esforço 2+Presença (+2+Presença/NEX).',
          rules: {
            'resource:hp': {
              mode: 'progression',
              initial: '20 + CON',
              gain: '4 + CON',
              policy: 'current',
              bonuses: []
            },
            'resource:sanidade': {
              mode: 'progression',
              initial: '12',
              gain: '3',
              policy: 'current',
              bonuses: []
            },
            'resource:atp': {
              mode: 'progression',
              initial: '2 + SAB',
              gain: '2 + SAB',
              policy: 'current',
              bonuses: []
            }
          }
        },
        {
          id: 'preset_especialista',
          name: 'Especialista',
          className: 'Especialista',
          description: 'Equilíbrio entre PV, Sanidade e Esforço por NEX.',
          rules: {
            'resource:hp': {
              mode: 'progression',
              initial: '16 + CON',
              gain: '3 + CON',
              policy: 'current',
              bonuses: []
            },
            'resource:sanidade': {
              mode: 'progression',
              initial: '16',
              gain: '4',
              policy: 'current',
              bonuses: []
            },
            'resource:atp': {
              mode: 'progression',
              initial: '3 + SAB',
              gain: '3 + SAB',
              policy: 'current',
              bonuses: []
            }
          }
        },
        {
          id: 'preset_ocultista',
          name: 'Ocultista',
          className: 'Ocultista',
          description: 'Foco em Sanidade e Esforço por NEX.',
          rules: {
            'resource:hp': {
              mode: 'progression',
              initial: '12 + CON',
              gain: '2 + CON',
              policy: 'current',
              bonuses: []
            },
            'resource:sanidade': {
              mode: 'progression',
              initial: '20',
              gain: '5',
              policy: 'current',
              bonuses: []
            },
            'resource:atp': {
              mode: 'progression',
              initial: '4 + SAB',
              gain: '4 + SAB',
              policy: 'current',
              bonuses: []
            }
          }
        }
      ];
      return {
        skills,
        calculations,
        appearance: createAppearance(),
        attributes: {
          values: { for: 1, des: 1, con: 1, int: 1, sab: 1, car: 1 },
          labels: { for: 'Força', des: 'Agilidade', con: 'Vigor', int: 'Intelecto', sab: 'Presença', car: 'Influência' }
        },
        resources: [
          { id: 'hp', name: 'Vida (PV)', type: 'hp', current: 20, max: 20, removable: false },
          { id: 'sanidade', name: 'Sanidade', type: 'sanidade', current: 15, max: 15, removable: false },
          { id: 'atp', name: 'Esforço (PE)', type: 'atp', current: 6, max: 6, removable: false }
        ]
      };
    }
  },
  {
    id: 'narrative-2d6',
    name: 'Aventura Rápida (2d6)',
    badge: '2d6',
    description: 'Lista enxuta de perícias, 3 estágios (+1/+3/+5), atributos escala 0 e rolagem 2d6.',
    build: () => {
      const steps = structuredClone(STEP_PRESETS[1]!.steps);
      const skills: SkillTemplateRow[] = [
        { key: 'nar_combate', name: 'Combate', ability: 'for', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'nar_agilidade', name: 'Movimento', ability: 'des', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'nar_resistencia', name: 'Resistência', ability: 'con', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'nar_conhecimento', name: 'Conhecimento', ability: 'int', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'nar_percepcao', name: 'Exploração', ability: 'sab', bonus: 0, trainingSteps: structuredClone(steps) },
        { key: 'nar_social', name: 'Persuasão', ability: 'car', bonus: 0, trainingSteps: structuredClone(steps) }
      ];
      const calculations = createCalculations();
      calculations.rolls = makeRollsForSkills(skills, '2d6', true);
      return {
        skills,
        calculations,
        appearance: createAppearance(),
        attributes: {
          values: { for: 10, des: 10, con: 10, int: 10, sab: 10, car: 10 },
          labels: {}
        },
        resources: [
          { id: 'hp', name: 'Vitalidade', type: 'hp', current: 12, max: 12, removable: false },
          { id: 'atp', name: 'Energia', type: 'atp', current: 8, max: 8, removable: false },
          { id: 'evo', name: 'Sorte', type: 'evo', current: 3, max: 5, removable: false }
        ]
      };
    }
  },
  {
    id: 'blank',
    name: 'Começar do Zero',
    badge: 'Livre',
    description: 'Estrutura mínima limpa para montar suas próprias perícias, atributos, recursos e dados.',
    build: () => ({
      skills: [],
      calculations: createCalculations(),
      appearance: createAppearance(),
      attributes: {
        values: { for: 10, des: 10, con: 10, int: 10, sab: 10, car: 10 },
        labels: {}
      },
      resources: DEFAULT_RESOURCES.map(r => ({ ...r }))
    })
  }
];

function slugifySkillKey(name: string): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  return uid(`sk_${cleaned || 'custom'}`);
}

export const SystemBuilderDialog: React.FC<SystemBuilderDialogProps> = ({
  mode,
  existingSystems,
  busy,
  onClose,
  onCreate,
  onSave
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const templateFileRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<BuilderTab>('identity');
  const [selectedBlueprint, setSelectedBlueprint] = useState<string>('fantasy-d20');
  const [title, setTitle] = useState('');
  const [skills, setSkills] = useState<SkillTemplateRow[]>([]);
  const [attrValues, setAttrValues] = useState<Record<AbilityKey, number>>({
    for: 10,
    des: 10,
    con: 10,
    int: 10,
    sab: 10,
    car: 10
  });
  const [attrLabels, setAttrLabels] = useState<Partial<Record<AbilityKey, string>>>({});
  const [resources, setResources] = useState<Resource[]>([]);
  const [calculations, setCalculations] = useState(() => createCalculations());
  const [appearance, setAppearance] = useState(() => createAppearance());
  const [advancedJson, setAdvancedJson] = useState('');
  const [advancedDirty, setAdvancedDirty] = useState(false);

  // Quick helper inputs
  const [skillFilter, setSkillFilter] = useState('');
  const [bulkSkillText, setBulkSkillText] = useState('');
  const [bulkSkillAbility, setBulkSkillAbility] = useState<AbilityKey>('int');
  const [bulkRollExpr, setBulkRollExpr] = useState('1d20');
  const [bulkRollIncludeMod, setBulkRollIncludeMod] = useState(true);
  const [helperNotice, setHelperNotice] = useState('');
  const [error, setError] = useState('');

  const applyConfigToState = (cfg: SystemProfile['config']) => {
    const cloned = structuredClone(cfg);
    setSkills(cloned.skills || []);
    setAttrValues(cloned.attributes?.values || { for: 10, des: 10, con: 10, int: 10, sab: 10, car: 10 });
    setAttrLabels(cloned.attributes?.labels || {});
    setResources(cloned.resources || DEFAULT_RESOURCES.map(r => ({ ...r })));
    setCalculations({ ...createCalculations(), ...(cloned.calculations || {}) });
    setAppearance(cloned.appearance || createAppearance());
    setAdvancedJson(
      JSON.stringify(
        {
          calculations: cloned.calculations,
          appearance: cloned.appearance
        },
        null,
        2
      )
    );
    setAdvancedDirty(false);
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (mode && !dialog.open) {
      setTab('identity');
      setSkillFilter('');
      setBulkSkillText('');
      setHelperNotice('');
      setError('');
      if (mode.kind === 'edit') {
        setTitle(mode.profile.title);
        setSelectedBlueprint('');
        applyConfigToState(mode.profile.config);
      } else {
        setTitle('Meu sistema de RPG');
        setSelectedBlueprint('fantasy-d20');
        applyConfigToState(STARTER_BLUEPRINTS[0]!.build());
      }
      dialog.showModal();
    } else if (!mode && dialog.open) {
      dialog.close();
    }
  }, [mode]);

  const filteredSkills = useMemo(() => {
    const q = skillFilter.trim().toLowerCase();
    if (!q) return skills.map((skill, idx) => ({ skill, idx }));
    return skills
      .map((skill, idx) => ({ skill, idx }))
      .filter(({ skill }) => skill.name.toLowerCase().includes(q));
  }, [skills, skillFilter]);

  const activeRollCount = useMemo(() => {
    return Object.values(calculations.rolls || {}).filter(r => r?.enabled).length;
  }, [calculations.rolls]);

  const handleApplyBlueprint = (id: string) => {
    setSelectedBlueprint(id);
    const bp = STARTER_BLUEPRINTS.find(b => b.id === id);
    if (bp) {
      applyConfigToState(bp.build());
      setHelperNotice(`Modelo "${bp.name}" aplicado. Personalize nas próximas abas.`);
      return;
    }
    const existing = existingSystems.find(s => s.id === id);
    if (existing) {
      applyConfigToState(existing.config);
      setHelperNotice(`Base copiada de "${existing.title}".`);
    }
  };

  const handleBulkAddSkills = () => {
    const names = bulkSkillText
      .split(/[\n,;]+/)
      .map(s => s.trim())
      .filter(Boolean);
    if (names.length === 0) return;
    const baseSteps =
      skills[0]?.trainingSteps?.map(step => ({ ...step })) || structuredClone(STEP_PRESETS[2]!.steps);
    const created: SkillTemplateRow[] = names.map(name => ({
      key: slugifySkillKey(name),
      name: name.slice(0, 120),
      ability: bulkSkillAbility,
      bonus: 0,
      trainingSteps: structuredClone(baseSteps)
    }));
    setSkills(prev => [...prev, ...created].slice(0, 100));
    setBulkSkillText('');
    setHelperNotice(`${created.length} perícia${created.length === 1 ? '' : 's'} adicionada${created.length === 1 ? '' : 's'}.`);
  };

  const handleApplyBulkRoll = (scope: 'all' | 'skills' | 'clear') => {
    try {
      if (scope === 'clear') {
        setCalculations(prev => ({ ...prev, rolls: {} }));
        setHelperNotice('Rolagens padrão removidas.');
        setError('');
        return;
      }
      const normalized = validateDiceExpression(bulkRollExpr, { allowEmpty: false });
      setBulkRollExpr(normalized);
      setCalculations(prev => {
        const nextRolls: Record<string, RollConfig> = { ...(prev.rolls || {}) };
        for (const skill of skills) {
          nextRolls[`skill:${skill.key}`] = {
            enabled: true,
            expression: normalized,
            includeTargetModifier: bulkRollIncludeMod,
            autoRules: []
          };
        }
        if (scope === 'all') {
          for (const attr of ATTRS) {
            nextRolls[`attribute:${attr}`] = {
              enabled: true,
              expression: normalized,
              includeTargetModifier: bulkRollIncludeMod,
              autoRules: []
            };
            nextRolls[`save:${attr}`] = {
              enabled: true,
              expression: normalized,
              includeTargetModifier: bulkRollIncludeMod,
              autoRules: []
            };
          }
        }
        return { ...prev, rolls: nextRolls };
      });
      setError('');
      setHelperNotice(
        scope === 'all'
          ? `Rolagem ${normalized} aplicada a todas as perícias, atributos e salvaguardas.`
          : `Rolagem ${normalized} aplicada a todas as perícias.`
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Expressão de dados inválida.');
    }
  };

  const buildCurrentCandidateProfile = (): SystemProfile => {
    let finalCalculations = calculations;
    let finalAppearance = appearance;
    if (advancedDirty && advancedJson.trim()) {
      const parsed = JSON.parse(advancedJson) as {
        calculations?: SystemProfile['config']['calculations'];
        appearance?: SystemProfile['config']['appearance'];
      };
      if (parsed.calculations) finalCalculations = parsed.calculations;
      if (parsed.appearance) finalAppearance = parsed.appearance;
    }

    const validSkillKeys = new Set(skills.map(s => `skill:${s.key}`));
    const cleanedRolls: Record<string, RollConfig> = {};
    for (const [key, roll] of Object.entries(finalCalculations.rolls || {})) {
      if (!key.startsWith('skill:') || validSkillKeys.has(key)) {
        cleanedRolls[key] = roll;
      }
    }

    const cleanedLabels: Partial<Record<AbilityKey, string>> = {};
    for (const key of ATTRS) {
      const trimmed = (attrLabels[key] || '').trim();
      if (trimmed) cleanedLabels[key] = trimmed;
    }

    const assembledConfig: SystemProfile['config'] = {
      skills: skills.map(s => ({
        key: s.key,
        name: s.name.trim(),
        ability: s.ability,
        bonus: Number(s.bonus) || 0,
        trainingSteps: (s.trainingSteps || []).map(step => ({
          id: step.id,
          name: step.name.trim(),
          bonus: Number(step.bonus) || 0,
          ...(step.bonusFormula?.trim() ? { bonusFormula: step.bonusFormula.trim() } : {}),
          ...(step.bonusFormula?.trim() && step.formulaScope === 'total'
            ? { formulaScope: 'total' as const }
            : {}),
          ...(step.rollExpression?.trim() ? { rollExpression: step.rollExpression.trim() } : {})
        }))
      })),
      attributes: {
        values: Object.fromEntries(ATTRS.map(k => [k, Number(attrValues[k]) || 0])) as Record<
          AbilityKey,
          number
        >,
        labels: cleanedLabels
      },
      resources: resources.map(r => ({
        ...r,
        name: r.name.trim() || 'Recurso',
        max: Number(r.max) || 0,
        current: Math.min(Number(r.current) || 0, Number(r.max) || 0)
      })),
      calculations: {
        ...finalCalculations,
        rolls: cleanedRolls
      },
      appearance: finalAppearance
    };

    return validateSystemProfile({
      id: mode?.kind === 'edit' ? mode.profile.id : 'sys_preview',
      title: title.trim() || 'Sistema personalizado',
      revision: mode?.kind === 'edit' ? mode.profile.revision : 1,
      config: assembledConfig
    });
  };

  const handleImportTemplateFile = async (file: File) => {
    setError('');
    try {
      const imported = await readSystemTemplateFile(file);
      applyConfigToState(imported.config);
      if (mode?.kind === 'create' || !title.trim()) {
        setTitle(imported.title);
      }
      setSelectedBlueprint('');
      setHelperNotice(`Template "${imported.title}" carregado no construtor. Revise e salve.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Arquivo de template inválido.');
    }
  };

  const handleExportTemplate = () => {
    setError('');
    try {
      const candidate = buildCurrentCandidateProfile();
      exportSystemTemplateJSONFile(candidate);
      setHelperNotice(`Template "${candidate.title}" exportado (.json).`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!mode) return;
    setError('');
    try {
      const candidateProfile = buildCurrentCandidateProfile();

      const ok =
        mode.kind === 'create'
          ? await onCreate({ title: candidateProfile.title, config: candidateProfile.config })
          : await onSave(candidateProfile);

      if (ok) onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const tabs: Array<{ id: BuilderTab; label: string; count?: string }> = [
    { id: 'identity', label: '1. Modelo' },
    { id: 'attributes', label: '2. Atributos & Recursos', count: `${resources.length}` },
    { id: 'skills', label: '3. Perícias & Etapas', count: `${skills.length}` },
    { id: 'rolls', label: '4. Rolagens', count: `${activeRollCount}` }
  ];

  const currentTabIndex = tabs.findIndex(t => t.id === tab);

  return (
    <dialog
      ref={dialogRef}
      className="system-editor system-builder"
      id="system-editor"
      aria-labelledby="system-editor-title"
      onClose={onClose}
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form id="system-editor-form" onSubmit={e => void handleSubmit(e)}>
        <header>
          <div>
            <span className="sheet-eyebrow">
              {mode?.kind === 'create' ? 'Novo sistema da conta' : 'Construtor de sistema'}
            </span>
            <h2 id="system-editor-title">
              {mode?.kind === 'create' ? 'Criar sistema de RPG' : `Editar — ${mode?.profile.title || ''}`}
            </h2>
          </div>
          <button
            type="button"
            className="sheet-dialog-close"
            data-system-close=""
            aria-label="Fechar"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <nav className="builder-tabs" role="tablist" aria-label="Etapas do sistema">
          {tabs.map(item => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className="builder-tab"
              onClick={() => setTab(item.id)}
            >
              <span>{item.label}</span>
              {item.count !== undefined && <small>{item.count}</small>}
            </button>
          ))}
        </nav>

        {/* TAB 1: IDENTITY & STARTER BLUEPRINTS */}
        <section className="builder-panel" hidden={tab !== 'identity'}>
          <label className="system-title-field">
            Nome do sistema
            <input
              name="title"
              maxLength={120}
              required
              placeholder="Ex.: Ordem da Fenda, Crônicas de Arton..."
              value={title}
              onChange={e => setTitle(e.target.value)}
            />
          </label>

          {mode?.kind === 'create' && (
            <div className="builder-blueprints">
              <div className="builder-block-head">
                <h3>Escolha um ponto de partida</h3>
                <p>Você pode personalizar todos os atributos, perícias, etapas e dados nas próximas abas.</p>
              </div>
              <div className="blueprint-grid">
                {STARTER_BLUEPRINTS.map(bp => (
                  <button
                    key={bp.id}
                    type="button"
                    className={`blueprint-card${selectedBlueprint === bp.id ? ' is-selected' : ''}`}
                    onClick={() => handleApplyBlueprint(bp.id)}
                  >
                    <div className="blueprint-card__top">
                      <strong>{bp.name}</strong>
                      <span className="blueprint-card__badge">{bp.badge}</span>
                    </div>
                    <p>{bp.description}</p>
                  </button>
                ))}
              </div>

              {existingSystems.length > 0 && (
                <label className="builder-clone-field">
                  Ou copiar a estrutura de um sistema existente na sua conta:
                  <select
                    value={existingSystems.some(s => s.id === selectedBlueprint) ? selectedBlueprint : ''}
                    onChange={e => {
                      if (e.target.value) handleApplyBlueprint(e.target.value);
                    }}
                  >
                    <option value="">Selecionar sistema existente…</option>
                    {existingSystems.map(sys => (
                      <option key={sys.id} value={sys.id}>
                        {sys.title} ({sys.config.skills.length} perícias)
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

          <div className="builder-quick-box">
            <strong>Importar ou exportar template (.json)</strong>
            <div className="btn-row">
              <input
                ref={templateFileRef}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={e => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleImportTemplateFile(file);
                }}
              />
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => templateFileRef.current?.click()}
              >
                Importar arquivo de template (.json)
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={handleExportTemplate}
              >
                Exportar template atual (.json)
              </button>
            </div>
          </div>

          <div className="builder-summary-strip">
            <div>
              <small>Perícias</small>
              <strong>{skills.length}</strong>
            </div>
            <div>
              <small>Recursos</small>
              <strong>{resources.length}</strong>
            </div>
            <div>
              <small>Rolagens prontas</small>
              <strong>{activeRollCount}</strong>
            </div>
          </div>
        </section>

        {/* TAB 2: ATTRIBUTES & RESOURCES */}
        <section className="builder-panel" hidden={tab !== 'attributes'}>
          <div className="builder-block-head">
            <h3>Atributos padrão</h3>
            <div className="btn-row">
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={() =>
                  setAttrValues({ for: 10, des: 10, con: 10, int: 10, sab: 10, car: 10 })
                }
              >
                Todos = 10
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={() => setAttrValues({ for: 1, des: 1, con: 1, int: 1, sab: 1, car: 1 })}
              >
                Todos = 1
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={() => setAttrValues({ for: 0, des: 0, con: 0, int: 0, sab: 0, car: 0 })}
              >
                Todos = 0
              </button>
            </div>
          </div>

          <div className="builder-attr-grid">
            {ABILITIES.map(ability => (
              <div className="builder-attr-row" key={ability.key}>
                <span className="builder-attr-code">{ability.short}</span>
                <label>
                  Nome exibido
                  <input
                    type="text"
                    maxLength={120}
                    placeholder={ability.label}
                    value={attrLabels[ability.key] ?? ''}
                    onChange={e =>
                      setAttrLabels(prev => ({ ...prev, [ability.key]: e.target.value }))
                    }
                  />
                </label>
                <label>
                  Valor inicial
                  <input
                    type="number"
                    step="any"
                    value={attrValues[ability.key] ?? 10}
                    onChange={e =>
                      setAttrValues(prev => ({ ...prev, [ability.key]: Number(e.target.value) }))
                    }
                  />
                </label>
              </div>
            ))}
          </div>

          <AttributeModifierEditor
            value={(calculations.attributeModifier as AttributeModifierConfig | undefined) || { mode: 'dnd5e' }}
            onChange={next =>
              setCalculations(prev => ({
                ...prev,
                attributeModifier: next
              }))
            }
          />

          <LevelingConfigEditor
            value={calculations.leveling}
            onChange={next =>
              setCalculations(prev => ({
                ...prev,
                leveling: next
              }))
            }
          />

          <div className="builder-block-head builder-block-head--spaced">
            <h3>Recursos da ficha (HP, Mana, Sanidade, PE…)</h3>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() =>
                setResources(prev => [
                  ...prev,
                  {
                    id: uid('res'),
                    name: 'Novo Recurso',
                    type: 'custom',
                    current: 10,
                    max: 10,
                    removable: true
                  }
                ])
              }
            >
              + Recurso
            </button>
          </div>

          <div className="builder-resource-list">
            {resources.map((res, idx) => (
              <div className="builder-resource-row" key={res.id}>
                <label>
                  Nome do recurso
                  <input
                    type="text"
                    maxLength={120}
                    required
                    value={res.name}
                    onChange={e =>
                      setResources(prev =>
                        prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                      )
                    }
                  />
                </label>
                <label>
                  Máximo inicial
                  <input
                    type="number"
                    step="any"
                    value={res.max}
                    onChange={e => {
                      const val = Number(e.target.value);
                      setResources(prev =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, max: val, current: val } : item
                        )
                      );
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  disabled={resources.length <= 1}
                  onClick={() => setResources(prev => prev.filter((_, i) => i !== idx))}
                >
                  Remover
                </button>
              </div>
            ))}
          </div>

          <div className="builder-block-head builder-block-head--spaced">
            <h3>Presets de cálculo por classe (Vida, Mana, Sanidade…)</h3>
          </div>
          <CalculationPresetsEditor
            presets={(calculations.presets as CalculationPreset[] | undefined) || []}
            usesAttributeMods={calculations.attributeModifier?.mode !== 'none'}
            attributeOptions={ABILITIES.map(a => {
              const score = Number(attrValues[a.key] ?? 10);
              return {
                key: a.key,
                short: a.short,
                label: attrLabels[a.key]?.trim() || a.label,
                score,
                mod:
                  calculations.attributeModifier?.mode === 'none'
                    ? null
                    : Math.floor((score - 10) / 2)
              };
            })}
            targetOptions={[
              ...resources.map(r => ({ id: `resource:${r.id}`, label: r.name })),
              { id: 'metric:armor', label: 'Classe de Armadura / Defesa' },
              { id: 'metric:initiative', label: 'Iniciativa' },
              { id: 'indicator:proficiency', label: 'Proficiência' }
            ]}
            onSavePreset={preset =>
              setCalculations(prev => {
                const list = [...(prev.presets || [])];
                const existingIdx = list.findIndex(item => item.id === preset.id);
                if (existingIdx >= 0) list[existingIdx] = preset;
                else list.push(preset);
                return { ...prev, presets: list };
              })
            }
            onDeletePreset={id =>
              setCalculations(prev => ({
                ...prev,
                presets: (prev.presets || []).filter(item => item.id !== id)
              }))
            }
          />
        </section>

        {/* TAB 3: SKILLS & TRAINING STEPS */}
        <section className="builder-panel" hidden={tab !== 'skills'}>
          <details className="prof-collapsible">
            <summary>
              <span>Cálculo padrão de Proficiência do sistema</span>
              <span className="prof-collapsible__badge">
                {calculations.rules?.['indicator:proficiency']?.mode === 'formula'
                  ? calculations.rules['indicator:proficiency']!.formula
                  : calculations.rules?.['indicator:proficiency']?.mode === 'manual'
                    ? `Fixo ${calculations.rules['indicator:proficiency']!.value ?? 0}`
                    : 'Padrão D&D (+2..+6)'}
              </span>
            </summary>
            <div className="prof-collapsible__body">
              <ProficiencyRuleEditor
                compact
                levelLabel={calculations.leveling?.label || 'Nível'}
                value={calculations.rules?.['indicator:proficiency']}
                onChange={next =>
                  setCalculations(prev => {
                    const nextRules = { ...(prev.rules || {}) };
                    if (next && next.mode !== 'default') nextRules['indicator:proficiency'] = next;
                    else delete nextRules['indicator:proficiency'];
                    return { ...prev, rules: nextRules };
                  })
                }
              />
            </div>
          </details>
          <div className="builder-quick-box">
            <strong>Progressão rápida de etapas (aplica a todas as perícias)</strong>
            <div className="btn-row">
              {STEP_PRESETS.map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  className="btn btn--ghost btn--xs"
                  onClick={() => {
                    setSkills(prev =>
                      prev.map(s => ({
                        ...s,
                        trainingSteps: structuredClone(preset.steps)
                      }))
                    );
                    setHelperNotice(`Progressão "${preset.label}" aplicada a todas as perícias.`);
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <SkillTrainingStepsEditor
            variant="global"
            skillKey="system_global"
            skillName={skills[0]?.name || 'Perícia'}
            sampleSkillName={skills[0]?.name || 'Perícia'}
            skillAbility={skills[0]?.ability || 'for'}
            steps={skills[0]?.trainingSteps || []}
            onChange={nextSteps =>
              setSkills(prev =>
                prev.map(s => ({
                  ...s,
                  trainingSteps: nextSteps.map(step => ({ ...step }))
                }))
              )
            }
          />

          <div className="builder-quick-box">
            <strong>Adicionar várias perícias de uma vez</strong>
            <div className="builder-bulk-row">
              <input
                type="text"
                placeholder="Ex.: Atletismo, Ocultismo, Pilotagem, Pontaria"
                value={bulkSkillText}
                onChange={e => setBulkSkillText(e.target.value)}
              />
              <select
                aria-label="Atributo padrão do lote"
                value={bulkSkillAbility}
                onChange={e => setBulkSkillAbility(e.target.value as AbilityKey)}
              >
                {ABILITIES.map(a => (
                  <option key={a.key} value={a.key}>
                    {attrLabels[a.key]?.trim() || a.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={handleBulkAddSkills}
              >
                + Adicionar lote
              </button>
            </div>
          </div>

          <div className="system-skills-heading">
            <div className="builder-skill-filter">
              <h3>Perícias ({skills.length})</h3>
              <input
                type="search"
                placeholder="Filtrar perícias…"
                value={skillFilter}
                onChange={e => setSkillFilter(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              id="system-skill-add"
              onClick={() =>
                setSkills(prev => [
                  ...prev,
                  {
                    key: uid('skill'),
                    name: 'Nova perícia',
                    ability: 'int',
                    bonus: 0,
                    trainingSteps:
                      prev[0]?.trainingSteps?.map(s => ({ ...s })) || [
                        { id: uid('step'), name: 'Treinado', bonus: 2 }
                      ]
                  }
                ])
              }
            >
              + Perícia
            </button>
          </div>

          <div className="system-skill-rows" id="system-skill-rows">
            {filteredSkills.length === 0 ? (
              <p className="builder-empty-hint">
                {skills.length === 0
                  ? 'Nenhuma perícia ainda. Use "+ Perícia" ou adicione várias de uma vez acima.'
                  : 'Nenhuma perícia encontrada com esse filtro.'}
              </p>
            ) : (
              filteredSkills.map(({ skill, idx }) => (
                <div className="system-skill-row" data-skill-key={skill.key} key={skill.key}>
                  <label>
                    Perícia
                    <input
                      data-skill-name=""
                      value={skill.name}
                      maxLength={120}
                      required
                      onChange={e =>
                        setSkills(prev =>
                          prev.map((s, i) => (i === idx ? { ...s, name: e.target.value } : s))
                        )
                      }
                    />
                  </label>
                  <label>
                    Atributo
                    <select
                      data-skill-ability=""
                      value={skill.ability}
                      onChange={e =>
                        setSkills(prev =>
                          prev.map((s, i) =>
                            i === idx ? { ...s, ability: e.target.value as AbilityKey } : s
                          )
                        )
                      }
                    >
                      {ABILITIES.map(a => (
                        <option key={a.key} value={a.key}>
                          {attrLabels[a.key]?.trim() || a.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Bônus
                    <input
                      data-skill-bonus=""
                      type="number"
                      step="any"
                      value={skill.bonus}
                      required
                      onChange={e =>
                        setSkills(prev =>
                          prev.map((s, i) => (i === idx ? { ...s, bonus: Number(e.target.value) } : s))
                        )
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    data-skill-remove=""
                    onClick={() => setSkills(prev => prev.filter((_, i) => i !== idx))}
                  >
                    Remover
                  </button>
                  <SkillTrainingStepsEditor
                    variant="skill"
                    skillKey={skill.key}
                    skillName={skill.name}
                    skillAbility={skill.ability}
                    steps={skill.trainingSteps || []}
                    isCustomized={
                      JSON.stringify(skill.trainingSteps || []) !==
                      JSON.stringify(skills[0]?.trainingSteps || [])
                    }
                    onChange={nextSteps =>
                      setSkills(prev =>
                        prev.map((s, i) => (i === idx ? { ...s, trainingSteps: nextSteps } : s))
                      )
                    }
                    onApplyToAll={templateSteps =>
                      setSkills(prev =>
                        prev.map(s => ({
                          ...s,
                          trainingSteps: templateSteps.map(step => ({ ...step }))
                        }))
                      )
                    }
                  />
                </div>
              ))
            )}
          </div>
        </section>

        {/* TAB 4: DEFAULT ROLLS & OPTIONAL ADVANCED JSON */}
        <section className="builder-panel" hidden={tab !== 'rolls'}>
          <div className="builder-quick-box">
            <strong>Rolagem padrão do sistema</strong>
            <p className="builder-empty-hint">
              Aplique uma expressão de dados (como <code>1d20</code>, <code>2d6</code>, <code>1d100</code> ou{' '}
              <code>1d5 + 1</code>) para todas as perícias, atributos e salvaguardas de uma só vez.
              Regras individuais e automáticas também podem ser ajustadas depois em cada ficha.
            </p>
            <div className="builder-bulk-row">
              <input
                type="text"
                value={bulkRollExpr}
                placeholder="Ex.: 1d20, 2d6, 1d4 + 1d6"
                onChange={e => setBulkRollExpr(e.target.value)}
              />
              <label className="component-checkbox">
                <input
                  type="checkbox"
                  checked={bulkRollIncludeMod}
                  onChange={e => setBulkRollIncludeMod(e.target.checked)}
                />
                Somar bônus da ficha
              </label>
            </div>
            <div className="btn-row">
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => handleApplyBulkRoll('all')}
              >
                Aplicar a tudo (perícias, atributos e salvaguardas)
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => handleApplyBulkRoll('skills')}
              >
                Aplicar somente às perícias
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => handleApplyBulkRoll('clear')}
              >
                Desativar todas
              </button>
            </div>
            <div className="btn-row">
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => {
                  setCalculations(prev => ({
                    ...prev,
                    rolls: makeAttributePoolPreset(skills)
                  }));
                  setError('');
                  setHelperNotice(
                    'Pool por atributo aplicado: rola Nd20 pegando o maior (e com atributo ≤ 0, rola 2d20+ pegando o menor).'
                  );
                }}
              >
                Pool por Atributo (Nd20 maior · 0 → 2d20 menor)
              </button>
            </div>
            <p className="builder-empty-hint">
              Rolagens ativas configuradas neste sistema: <strong>{activeRollCount}</strong>
            </p>
          </div>

          <CriticalRuleEditor
            title="Regra padrão de crítico do sistema"
            value={calculations.criticalRule}
            onChange={next =>
              setCalculations(prev => ({
                ...prev,
                criticalRule: next
              }))
            }
          />

          <details className="system-advanced">
            <summary>Modo avançado (JSON de cálculos e aparência — opcional)</summary>
            <p>
              Somente se quiser editar regras avançadas de fórmula/aparência manualmente em JSON.
            </p>
            <label htmlFor="system-config-json">Configuração adicional</label>
            <textarea
              id="system-config-json"
              rows={12}
              spellCheck={false}
              value={advancedJson}
              onChange={e => {
                setAdvancedJson(e.target.value);
                setAdvancedDirty(true);
              }}
            />
          </details>
        </section>

        <p className="share-dialog-status" role="status" aria-live="polite" hidden={!helperNotice}>
          {helperNotice}
        </p>
        <p className="system-editor-error" id="system-editor-error" role="alert" hidden={!error}>
          {error}
        </p>

        <footer className="builder-footer">
          <div className="btn-row">
            {currentTabIndex > 0 && (
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => setTab(tabs[currentTabIndex - 1]!.id)}
              >
                ← Anterior
              </button>
            )}
            {currentTabIndex < tabs.length - 1 && (
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => setTab(tabs[currentTabIndex + 1]!.id)}
              >
                Próximo →
              </button>
            )}
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn--ghost"
              data-system-close=""
              onClick={onClose}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {mode?.kind === 'create' ? 'Criar sistema' : 'Salvar sistema'}
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
};
