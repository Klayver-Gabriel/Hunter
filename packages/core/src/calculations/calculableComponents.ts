import { ABILITIES, ARMOR_TYPES } from '../character/catalog.js';
import type { Character } from '../character/character.js';
import { allSkills } from '../character/skillTemplates.js';
import { displayName, isComponentHidden } from '../character/componentCatalog.js';
import type { SheetAppearance } from '../appearance/sheetAppearance.js';
import { calculationTargets } from './calculationTargets.js';
import type { CalculationRule } from './calculations.js';

export interface FieldOption {
  value: string;
  label: string;
}

export interface ComponentFieldMeta {
  key: string;
  label: string;
  type: 'number' | 'text' | 'select' | 'checkbox';
  options?: readonly FieldOption[];
  min?: number;
  step?: number;
  optional?: boolean;
  formula?: boolean;
  when?: readonly [string, string];
}

export interface CalculableComponent {
  id: string;
  kind: string;
  name: string;
  labelId: string;
  aliases: string[];
  hidden: boolean;
  calculation: CalculationRule;
  nonNegative: boolean;
  parameters: Record<string, unknown>;
  fields: ComponentFieldMeta[];
  inlineManual: boolean;
}

export interface SheetDocumentLike {
  formatVersion: 1;
  character: Character;
  sheetAppearance: SheetAppearance;
}

const field = (key: string, label: string, type: ComponentFieldMeta['type'] = 'number', extra: Partial<ComponentFieldMeta> = {}): ComponentFieldMeta => ({
  key, label, type, ...extra
});

const abilities: FieldOption[] = ABILITIES.map(a => ({ value: a.key, label: a.label }));
const armorFields: ComponentFieldMeta[] = [
  field('dnd.armor.type', 'Tipo de armadura', 'select', { options: ARMOR_TYPES.map(t => ({ value: t.value, label: t.label })) }),
  ...Object.entries({ base: 'Base da CA', armorBonus: 'Bônus de armadura', shield: 'Escudo', buffs: 'Buff manual de CA' }).map(([key, label]) => field(`dnd.armor.${key}`, label))
];
const vitalityFields: ComponentFieldMeta[] = [
  field('dnd.vitality.hitDie', 'Dado de Vida', 'select', { options: [6, 8, 10, 12].map(n => ({ value: `d${n}`, label: `d${n}` })) }),
  field('dnd.vitality.hitDiceRemaining', 'Dados restantes', 'number', { min: 0, step: 1 }),
  field('dnd.vitality.firstLevelFormula', 'Fórmula legada do 1º nível', 'text'),
  field('dnd.vitality.laterLevelFormula', 'Fórmula legada por nível seguinte', 'text'),
  field('dnd.vitality.featBonus', 'PV por talentos'),
  field('dnd.vitality.buffs', 'PV por buffs')
];

const readPath = (c: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), c);

type ComponentTypeResolver = (c: Character, key: string) => { fields: ComponentFieldMeta[]; values?: Record<string, unknown> };

export const COMPONENT_TYPES: Record<string, ComponentTypeResolver> = {
  attribute: () => ({ fields: [] }),
  resource: (c, key) => ({ fields: c.resources.find(r => r.id === key)?.type === 'hp' || key === 'hp' ? vitalityFields : [] }),
  characteristic: () => ({ fields: [] }),
  save: (_c, key) => ({ fields: [field(`dnd.saves.${key}`, 'Proficiência', 'checkbox')] }),
  skill: (c, key) => {
    const skill = allSkills(c).find(s => s.key === key);
    const steps = skill?.trainingSteps || [];
    const trainingOptions = [
      { value: '', label: 'Sem treinamento (+0)' },
      ...steps.map(step => ({
        value: step.id,
        label: `${step.name} (${step.bonus >= 0 ? `+${step.bonus}` : step.bonus})`
      }))
    ];
    const state = c.dnd.skills[key];
    return {
      fields: [
        field('ability', 'Atributo associado', 'select', { options: abilities }),
        field('trainingStepId', 'Nível de treinamento', 'select', { options: trainingOptions }),
        field('bonus', 'Bônus manual')
      ],
      values: {
        ...(skill || {}),
        trainingStepId: state?.trainingStepId ?? ''
      }
    };
  },
  indicator: () => ({ fields: [] }),
  metric: (_c, key) => ({
    fields:
      key === 'armor'
        ? armorFields
        : key === 'initiative'
          ? [field('dnd.initiative.buffs', 'Buff de iniciativa'), field('dnd.initiative.feats', 'Talentos de iniciativa')]
          : []
  }),
  armor: () => ({ fields: [] }),
  attack: () => ({ fields: [] }),
  spellcasting: () => ({
    fields: [
      field('casting.ability', 'Atributo de conjuração', 'select', { options: abilities }),
      field('casting.bonus', 'Bônus global da DT'),
      field('casting.formula', 'Fórmula padrão da DT', 'text', { formula: true })
    ]
  }),
  spell: (c, key) => {
    const s = c.spells.find(item => item.id === key);
    const dt = s?.dt || { mode: 'none' as const, bonus: 0, resistance: '' as const };
    return {
      fields: [
        field('dt.mode', 'DT padrão desta magia', 'select', {
          options: [
            { value: 'global', label: 'Herdar DT global' },
            { value: 'formula', label: 'Fórmula própria' },
            { value: 'fixed', label: 'DT fixa' },
            { value: 'none', label: 'Sem DT' }
          ]
        }),
        field('dt.formula', 'Fórmula própria padrão', 'text', { formula: true, when: ['dt.mode', 'formula'] }),
        field('dt.fixed', 'DT fixa padrão', 'number', { when: ['dt.mode', 'fixed'] }),
        field('dt.bonus', 'Bônus da magia'),
        field('dt.resistance', 'Resistência', 'select', { options: [{ value: '', label: 'Nenhuma' }, ...abilities] }),
        field('circle', 'Círculo numérico', 'number', { optional: true, min: 0, step: 1 })
      ],
      values: {
        'dt.mode': dt.mode,
        'dt.formula': dt.formula || '8 + PROFICIENCIA + MOD_CONJURACAO + BONUS_MAGIA',
        'dt.fixed': dt.fixed ?? 10,
        'dt.bonus': dt.bonus,
        'dt.resistance': dt.resistance || '',
        circle: s?.circle ?? ''
      }
    };
  }
};

export function getCalculableComponents(document: SheetDocumentLike): CalculableComponent[] {
  const c = document.character;
  const appearance = document.sheetAppearance;
  return calculationTargets(c).map(id => {
    const [kind = '', key = ''] = id.split(':');
    const resolver = COMPONENT_TYPES[kind]!;
    const type = resolver(c, key);
    const labelId = kind === 'characteristic' ? `record:characteristics:${key}` : id === 'spellcasting' ? 'metric:dt' : id;
    const hpResource = c.resources.find(r => r.type === 'hp' || r.id === 'hp');
    const aliases = kind === 'resource' && c.resources.find(r => r.id === key) === hpResource ? ['metric:hp'] : [];
    const calculation: CalculationRule = c.calculations.rules[id] || { mode: 'default' };
    const parameters =
      type.values ||
      Object.fromEntries(
        type.fields.map(f => [
          f.key,
          f.key.startsWith('casting.')
            ? (c.calculations.spellcasting as unknown as Record<string, unknown>)[f.key.slice(8)]
            : readPath(c, f.key)
        ])
      );
    const fields = type.fields.map(f => {
      const currentValue = String(parameters[f.key] ?? '');
      const fieldLabel =
        f.key.startsWith('dnd.saves.')
          ? displayName(c, appearance, 'indicator:proficiency', f.label)
          : f.key.startsWith('dnd.')
            ? displayName(c, appearance, `config:${f.key}`, f.label)
            : f.label;
      return {
        ...f,
        label: fieldLabel,
        ...(f.options
          ? {
              options: f.options
                .filter(o => {
                  if (!abilities.some(a => a.value === o.value)) return true;
                  if (o.value === currentValue) return true;
                  const targetPrefix = f.key === 'dt.resistance' ? 'save' : 'attribute';
                  return !isComponentHidden(c, appearance, `${targetPrefix}:${o.value}`);
                })
                .map(o => ({
                  ...o,
                  label: abilities.some(a => a.value === o.value)
                    ? displayName(
                        c,
                        appearance,
                        `${f.key === 'dt.resistance' ? 'save' : 'attribute'}:${o.value}`,
                        o.label
                      )
                    : o.label
                }))
            }
          : {})
      };
    });
    const spell = kind === 'spell' ? c.spells.find(s => s.id === key) : undefined;
    const hidden = isComponentHidden(c, appearance, id) || isComponentHidden(c, appearance, labelId);
    return {
      id,
      kind,
      name: displayName(c, appearance, labelId, spell ? `DT de ${spell.title}` : undefined),
      labelId,
      aliases,
      hidden,
      calculation,
      nonNegative: calculation.nonNegative ?? kind === 'resource',
      parameters,
      fields,
      inlineManual:
        ['attribute', 'resource'].includes(kind) &&
        (calculation.mode === 'manual' ||
          (calculation.mode === 'default' && !(kind === 'resource' && (key === 'hp' || c.resources.find(r => r.id === key)?.type === 'hp'))))
    };
  });
}

export function findCalculableComponent(document: SheetDocumentLike, componentId: string): CalculableComponent {
  const component = getCalculableComponents(document).find(
    c => c.id === componentId || c.labelId === componentId || c.aliases.includes(componentId)
  );
  if (!component) throw new Error('Componente calculável inexistente.');
  return component;
}
