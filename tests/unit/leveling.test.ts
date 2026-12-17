import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  buildSystemConfigFromSheet,
  calculateCharacter,
  characterLevel,
  componentCatalog,
  computeEffectiveLevel,
  createDefault,
  createDefaultSystem,
  createStore,
  displayName,
  emptyDocument,
  evaluateAutoDiceQuantity,
  executeTargetRoll,
  exportSystemTemplateBundle,
  getCalculableComponents,
  isComponentHidden,
  migrateDocument,
  normalizeLevelingConfig,
  parseSystemTemplateBundle,
  proficiency,
  resolveLevelingConfig,
  resolveSystemDocument,
  validateSystemProfile
} from '@cheets/core';

test('sistema de nível em degraus (NEX a cada 5%) converte corretamente para níveis efetivos de progressão', () => {
  const nexConfig = normalizeLevelingConfig({
    mode: 'stepped',
    label: 'NEX',
    unit: '%',
    minValue: 0,
    maxValue: 99,
    step: 5,
    startValue: 5,
    maxEffectiveLevel: 20,
    showSeal: true,
    showRank: false
  });

  assert.equal(computeEffectiveLevel(0, nexConfig), 1);
  assert.equal(computeEffectiveLevel(5, nexConfig), 1);
  assert.equal(computeEffectiveLevel(9, nexConfig), 1);
  assert.equal(computeEffectiveLevel(10, nexConfig), 2);
  assert.equal(computeEffectiveLevel(15, nexConfig), 3);
  assert.equal(computeEffectiveLevel(20, nexConfig), 4);
  assert.equal(computeEffectiveLevel(50, nexConfig), 10);
  assert.equal(computeEffectiveLevel(95, nexConfig), 19);

  // Rejeita passo <= 0 ou mínimo > máximo
  assert.throws(() => normalizeLevelingConfig({ mode: 'stepped', label: 'NEX', minValue: 0, maxValue: 99, step: 0 }));
  assert.throws(() => normalizeLevelingConfig({ mode: 'stepped', label: 'NEX', minValue: 50, maxValue: 10, step: 5 }));
});

test('progressão por nível, fórmulas (NIVEL e NIVEL_BRUTO), proficiência e dados automáticos sobem a cada 5 NEX', () => {
  const store = createStore(createDefault());
  store.dispatch('setLevelingConfig', {
    leveling: {
      mode: 'stepped',
      label: 'NEX',
      unit: '%',
      minValue: 0,
      maxValue: 99,
      step: 5,
      startValue: 5,
      maxEffectiveLevel: 20,
      showSeal: true,
      showRank: false
    }
  });
  store.dispatch('setAttributeModifier', { attributeModifier: { mode: 'none' } });
  store.dispatch('setAttribute', { key: 'con', value: 2 }); // Vigor = 2

  // Progressão de PV: 20 + CON no 1º patamar (5% NEX), +4 + CON a cada novo degrau (+5% NEX)
  store.dispatch('setCalculationRule', {
    target: 'resource:hp',
    rule: {
      mode: 'progression',
      initial: '20 + CON',
      gain: '4 + CON',
      policy: 'current',
      bonuses: []
    }
  });

  // Fórmula usando NIVEL_BRUTO (valor literal do NEX)
  store.dispatch('addCharacteristic', { name: 'Limite de PE por turno' });
  const statId = store.getState().calculations.characteristics[0]!.id;
  store.dispatch('setCalculationRule', {
    target: `characteristic:${statId}`,
    rule: { mode: 'formula', formula: 'NIVEL_BRUTO / 5' }
  });

  // Regra automática de dados baseada em nível efetivo
  store.dispatch('setRollConfig', {
    target: 'attribute:for',
    roll: {
      enabled: true,
      expression: '',
      includeTargetModifier: false,
      autoRules: [
        {
          id: 'by_nex_tier',
          enabled: true,
          source: 'level',
          operator: 'direct',
          parameter: 0,
          sides: 6,
          sign: 1,
          minDice: 1,
          maxDice: 10
        }
      ]
    }
  });

  // NEX 5% -> patamar 1 -> PV = 22, limite = 1, 1d6
  store.dispatch('setField', { path: 'info.level', value: 5 });
  assert.equal(characterLevel(store.getState()), 1);
  assert.equal(calculateCharacter(store.getState()).values['resource:hp'], 22);
  assert.equal(calculateCharacter(store.getState()).values[`characteristic:${statId}`], 1);
  assert.equal(proficiency(store.getState()), 2);
  assert.equal(executeTargetRoll(store.getState(), 'attribute:for', 'Força', () => 3).dice.length, 1);

  // NEX 15% -> patamar 3 -> PV = 22 + 2 * 6 = 34, limite = 3, 3d6
  store.dispatch('setField', { path: 'info.level', value: 15 });
  assert.equal(characterLevel(store.getState()), 3);
  assert.equal(calculateCharacter(store.getState()).values['resource:hp'], 34);
  assert.equal(calculateCharacter(store.getState()).values[`characteristic:${statId}`], 3);
  assert.equal(executeTargetRoll(store.getState(), 'attribute:for', 'Força', () => 3).dice.length, 3);

  // NEX 25% -> patamar 5 -> proficiência sobe para +3 (nível efetivo 5)
  store.dispatch('setField', { path: 'info.level', value: 25 });
  assert.equal(characterLevel(store.getState()), 5);
  assert.equal(proficiency(store.getState()), 3);
});

test('modo sem nível desativa selo/rank e brasão lateral é um componente removível no catálogo', () => {
  const store = createStore(createDefault());
  const catalog = componentCatalog(store.getState(), store.getDocument().sheetAppearance);
  assert.ok(catalog.some(entry => entry.id === 'badge:guild-seal'));

  // Remoção direta do brasão via customização de componentes
  store.setComponentHidden('badge:guild-seal', true);
  assert.equal(store.getDocument().sheetAppearance.components['badge:guild-seal']?.hidden, true);

  // Modo sem nível desabilita selo e rank e mantém nível efetivo seguro em 1
  store.dispatch('setLevelingConfig', {
    leveling: { mode: 'none', label: 'Nível', minValue: 1, maxValue: 1, step: 1, showSeal: false, showRank: false }
  });
  const resolved = resolveLevelingConfig(store.getState().calculations.leveling);
  assert.equal(resolved.mode, 'none');
  assert.equal(resolved.showSeal, false);
  assert.equal(resolved.showRank, false);
  assert.equal(characterLevel(store.getState()), 1);

  // Criação de ficha em sistema com NEX inicia no startValue (5) e sobrevive à validação/migração
  const sys = createDefaultSystem('dnd5e');
  sys.config.calculations.leveling = {
    mode: 'stepped',
    label: 'NEX',
    unit: '%',
    minValue: 0,
    maxValue: 99,
    step: 5,
    startValue: 5,
    maxEffectiveLevel: 20,
    showSeal: true,
    showRank: false
  };
  const validated = validateSystemProfile(sys);
  const doc = emptyDocument(validated.id, validated);
  assert.equal(doc.character.info.level, 5);
  const migrated = migrateDocument(JSON.parse(JSON.stringify(doc)));
  assert.equal(migrated.character.calculations.leveling?.step, 5);
  assert.equal(migrated.character.calculations.leveling?.showRank, false);
});

test('nomes renomeados e componentes ocultos refletem de forma transparente em cálculos, seletores e rolagens', () => {
  const store = createStore(createDefault());
  store.dispatch('setLevelingConfig', {
    leveling: {
      mode: 'stepped',
      label: 'NEX',
      unit: '%',
      minValue: 0,
      maxValue: 99,
      step: 5,
      startValue: 5,
      showSeal: true,
      showRank: false
    }
  });
  store.renameComponent('attribute:des', 'Agilidade');
  store.renameComponent('indicator:proficiency', 'Treino Base');
  store.setComponentHidden('attribute:car', true);
  store.setComponentHidden('subsection:saves', true);

  const doc = store.getDocument();
  const c = doc.character;
  const app = doc.sheetAppearance;

  // displayName herda label configurado do sistema de nível (NEX) e nomes renomeados
  assert.equal(displayName(c, app, 'field:info.level'), 'NEX');
  assert.equal(displayName(c, app, 'attribute:des'), 'Agilidade');

  // isComponentHidden propaga seções ocultas e flags do sistema de nível
  assert.equal(isComponentHidden(c, app, 'attribute:car'), true);
  assert.equal(isComponentHidden(c, app, 'attribute:des'), false);
  assert.equal(isComponentHidden(c, app, 'save:for'), true);
  assert.equal(isComponentHidden(c, app, 'field:info.guildRank'), true);

  // getCalculableComponents marca ocultos, usa nomes renomeados e filtra atributos ocultos nas opções
  const components = getCalculableComponents(doc);
  const athletics = components.find(item => item.id === 'skill:athletics')!;
  const abilityField = athletics.fields.find(f => f.key === 'ability')!;
  assert.equal(abilityField.options?.find(o => o.value === 'des')?.label, 'Agilidade');
  assert.equal(abilityField.options?.some(o => o.value === 'car'), false);
  const saveFor = components.find(item => item.id === 'save:for')!;
  assert.equal(saveFor.hidden, true);
  assert.equal(saveFor.fields[0]?.label, 'Treino Base');

  // evaluateAutoDiceQuantity usa os nomes renomeados na descrição
  const summaryDes = evaluateAutoDiceQuantity(
    c,
    'skill:stealth',
    {
      id: 'r1',
      enabled: true,
      source: 'attribute_score',
      attributeKey: 'des',
      operator: 'direct',
      parameter: 0,
      sides: 20,
      sign: 1,
      minDice: 1,
      maxDice: 10
    },
    app
  ).summary;
  assert.ok(summaryDes.includes('Agilidade'), `Esperava "Agilidade" em: ${summaryDes}`);

  const summaryLevel = evaluateAutoDiceQuantity(
    c,
    'skill:stealth',
    {
      id: 'r2',
      enabled: true,
      source: 'level',
      operator: 'direct',
      parameter: 0,
      sides: 6,
      sign: 1,
      minDice: 1,
      maxDice: 10
    },
    app
  ).summary;
  assert.ok(summaryLevel.includes('NEX'), `Esperava "NEX" em: ${summaryLevel}`);
});

test('exportar personalizações da ficha para o padrão do sistema preserva nomes, ocultos, NEX, cálculos e limpa dados exclusivos do personagem', () => {
  const store = createStore(createDefault());
  store.dispatch('setAttributeModifier', { attributeModifier: { mode: 'none' } });
  store.dispatch('setLevelingConfig', {
    leveling: {
      mode: 'stepped',
      label: 'NEX',
      unit: '%',
      minValue: 0,
      maxValue: 99,
      step: 5,
      startValue: 5,
      maxEffectiveLevel: 20,
      showSeal: false,
      showRank: false
    }
  });
  store.dispatch('setAttribute', { key: 'des', value: 2 });
  store.renameComponent('attribute:des', 'Agilidade');
  store.renameComponent('skill:athletics', 'Esforço Físico');
  store.setComponentHidden('badge:guild-seal', true);
  store.setComponentHidden('subsection:saves', true);

  // Danifica um recurso e cria uma magia com regra exclusiva do personagem (devem ser saneados)
  store.dispatch('setResource', { id: 'hp', key: 'current', value: 3 });
  store.dispatch('saveEntry', {
    list: 'spells',
    data: { title: 'Ritual Pessoal', dt: { mode: 'fixed', fixed: 14, bonus: 0, resistance: '' } }
  });
  const spellId = store.getState().spells[0]!.id;
  store.dispatch('setCalculationRule', {
    target: `spell:${spellId}`,
    rule: { mode: 'manual', value: 16 }
  });

  const baseSystem = createDefaultSystem('dnd5e');
  const promotedConfig = buildSystemConfigFromSheet(store.getDocument(), baseSystem.config);

  assert.equal(promotedConfig.calculations.attributeModifier?.mode, 'none');
  assert.equal(promotedConfig.calculations.leveling?.label, 'NEX');
  assert.equal(promotedConfig.attributes.labels.des, 'Agilidade');
  assert.equal(promotedConfig.attributes.values.des, 2);
  assert.equal(promotedConfig.skills.find(s => s.key === 'athletics')?.name, 'Esforço Físico');
  assert.equal(promotedConfig.appearance.components['badge:guild-seal']?.hidden, true);
  assert.equal(promotedConfig.appearance.components['subsection:saves']?.hidden, true);
  // Regra exclusiva de magia do personagem não vaza para o template do sistema
  assert.equal(Object.keys(promotedConfig.calculations.rules).some(k => k.startsWith('spell:')), false);
  // Recurso volta cheio no template
  const hpRes = promotedConfig.resources.find(r => r.id === 'hp')!;
  assert.equal(hpRes.current, hpRes.max);

  // Opção seletiva preserva atributos do sistema base quando includeAttributes = false
  const partialConfig = buildSystemConfigFromSheet(store.getDocument(), baseSystem.config, {
    includeAttributes: false
  });
  assert.equal(partialConfig.attributes.values.des, 10);
  assert.equal(partialConfig.calculations.leveling?.label, 'NEX');

  // Round-trip de exportação e importação do arquivo JSON de template
  const exported = exportSystemTemplateBundle({ title: 'Ordem Custom', config: promotedConfig });
  assert.equal(exported.format, 'cheets-system-template');
  assert.equal(exported.version, 1);
  const imported = parseSystemTemplateBundle(JSON.parse(JSON.stringify(exported)));
  assert.equal(imported.title, 'Ordem Custom');
  assert.equal(imported.config.attributes.labels.des, 'Agilidade');

  // Nova ficha criada a partir do template herda tudo automaticamente
  const profile = validateSystemProfile({ id: 'ordem_custom', title: imported.title, revision: 1, config: imported.config });
  const freshDoc = resolveSystemDocument(emptyDocument(profile.id, profile), profile);
  assert.equal(freshDoc.character.info.level, 5);
  assert.equal(displayName(freshDoc.character, freshDoc.sheetAppearance, 'attribute:des'), 'Agilidade');
  assert.equal(isComponentHidden(freshDoc.character, freshDoc.sheetAppearance, 'badge:guild-seal'), true);
  assert.equal(isComponentHidden(freshDoc.character, freshDoc.sheetAppearance, 'save:for'), true);

  // Rejeita arquivo malformado
  assert.throws(() => parseSystemTemplateBundle({ title: 'Quebrado' }));
});

test('presets de cálculo por classe (Guerreiro / Mago / Combatente) aplicam fórmulas, capturam estado atual e exportam no template do sistema', () => {
  const store = createStore(createDefault());
  store.dispatch('setAttribute', { key: 'con', value: 14 }); // MOD_CON = +2
  store.dispatch('setAttribute', { key: 'int', value: 16 }); // MOD_INT = +3
  store.dispatch('setField', { path: 'info.level', value: 3 });

  // Configura manualmente cálculos de Guerreiro na ficha e captura como preset
  store.dispatch('setCalculationRule', {
    target: 'resource:hp',
    rule: { mode: 'progression', initial: '10 + MOD_CON', gain: '6 + MOD_CON', policy: 'current', bonuses: [] }
  });
  store.dispatch('saveCalculationPreset', {
    captureFromCurrent: true,
    id: 'preset_guerreiro',
    name: 'Guerreiro',
    className: 'Guerreiro'
  });

  // Cria manualmente preset de Mago (Vida menor + Mana/ATP escalando com MOD_INT)
  store.dispatch('saveCalculationPreset', {
    preset: {
      id: 'preset_mago',
      name: 'Mago',
      className: 'Mago',
      rules: {
        'resource:hp': { mode: 'progression', initial: '6 + MOD_CON', gain: '4 + MOD_CON', policy: 'current', bonuses: [] },
        'resource:atp': { mode: 'progression', initial: '10 + MOD_INT', gain: '5 + MOD_INT', policy: 'current', bonuses: [] }
      }
    }
  });

  // Aplica Mago: nível 3, MOD_CON=+2 -> HP = 8 + 2*6 = 20; MOD_INT=+3 -> ATP = 13 + 2*8 = 29
  store.dispatch('applyCalculationPreset', { id: 'preset_mago' });
  assert.equal(store.getState().info.class, 'Mago');
  assert.equal(store.getState().calculations.activePresetId, 'preset_mago');
  assert.equal(calculateCharacter(store.getState()).values['resource:hp'], 20);
  assert.equal(calculateCharacter(store.getState()).values['resource:atp'], 29);

  // Alterna de volta para Guerreiro: nível 3, MOD_CON=+2 -> HP = 12 + 2*8 = 28
  store.dispatch('applyCalculationPreset', { id: 'preset_guerreiro' });
  assert.equal(store.getState().info.class, 'Guerreiro');
  assert.equal(store.getState().calculations.activePresetId, 'preset_guerreiro');
  assert.equal(calculateCharacter(store.getState()).values['resource:hp'], 28);

  // Presets são exportados para o template do sistema (sem activePresetId fixado)
  const promoted = buildSystemConfigFromSheet(store.getDocument());
  assert.equal(promoted.calculations.presets?.length, 2);
  assert.equal(promoted.calculations.activePresetId, null);

  // Excluir preset ativo limpa activePresetId
  store.dispatch('deleteCalculationPreset', { id: 'preset_guerreiro' });
  assert.equal(store.getState().calculations.presets?.length, 1);
  assert.equal(store.getState().calculations.activePresetId, null);
});

test('presets adicionados a um sistema propagam para fichas antigas (mesmo com override legado) e aplicam por nome/tipo de recurso atualizando saldo cheio', () => {
  const sys = createDefaultSystem('dnd5e');
  // Simula Ficha B criada e salva ANTES do sistema ter presets (com override legado `presets: null`)
  const sheetB = emptyDocument(sys.id, sys);
  sheetB.character.attributes.con = 14; // MOD_CON = +2
  sheetB.character.info.level = 2;
  sheetB.character.resources.push({
    id: 'res_mana_ficha_b',
    name: 'Mana',
    type: 'custom',
    current: 10,
    max: 10,
    removable: true
  });
  sheetB.character.systemOverrides = {
    profiles: {
      [sys.id]: {
        attributes: { con: 14 },
        resources: [
          {
            id: 'hp',
            current: 20
          },
          {
            id: 'res_mana_ficha_b',
            name: 'Mana',
            type: 'custom',
            current: 10,
            max: 10,
            removable: true
          }
        ],
        calculations: { presets: null }
      }
    }
  };

  // Agora o sistema recebe presets vindos da Ficha A (onde Mana tinha outro ID: `res_mana_ficha_a`)
  const updatedSys = structuredClone(sys);
  updatedSys.config.calculations.presets = [
    {
      id: 'preset_paladino',
      name: 'Paladino',
      className: 'Paladino',
      rules: {
        'resource:hp': { mode: 'progression', initial: '14 + MOD_CON', gain: '8 + MOD_CON', policy: 'current', bonuses: [] },
        'resource:res_mana_ficha_a': { mode: 'progression', initial: '8', gain: '4', policy: 'current', bonuses: [] }
      },
      targetNames: {
        'resource:hp': 'Vida',
        'resource:res_mana_ficha_a': 'Mana'
      }
    }
  ];

  // Ficha B carrega com o sistema atualizado e HERDA o preset Paladino (sem ser apagado por `presets: null`)
  const storeB = createStore(sheetB);
  storeB.setSystemProfiles([updatedSys]);
  assert.equal(storeB.getState().calculations.presets?.length, 1);
  assert.equal(storeB.getState().calculations.presets?.[0]?.name, 'Paladino');

  // Aplica Paladino na Ficha B -> encontra HP e encontra Mana pelo nome ("Mana"), e ajusta saldo cheio!
  storeB.dispatch('applyCalculationPreset', { id: 'preset_paladino' });
  const hpB = storeB.getState().resources.find(r => r.id === 'hp')!;
  const manaB = storeB.getState().resources.find(r => r.id === 'res_mana_ficha_b')!;
  assert.equal(hpB.max, 26); // Nv 2, MOD_CON +2 -> 16 + 10 = 26
  assert.equal(hpB.current, 26); // estava cheio (20/20) -> acompanha o novo máximo (26/26)
  assert.equal(manaB.max, 12); // Nv 2 -> 8 + 4 = 12
  assert.equal(manaB.current, 12);
});

test('regressão: regras em modo default nunca viram formula com CON ao capturar ou aplicar presets', () => {
  const store = createStore(createDefault());
  // Simula componentes que passaram pelo ComponentEditorDialog mantendo modo Padrão
  store.dispatch('setCalculationRule', { target: 'metric:armor', rule: { mode: 'default' } });
  store.dispatch('setCalculationRule', { target: 'skill:athletics', rule: { mode: 'default' } });
  // Apenas HP tem regra personalizada
  store.dispatch('setCalculationRule', {
    target: 'resource:hp',
    rule: { mode: 'progression', initial: '10 + MOD_CON', gain: '6 + MOD_CON', policy: 'current', bonuses: [] }
  });

  // Capturar cálculos atuais deve ignorar metric:armor e skill:athletics (ambos mode: 'default')
  store.dispatch('saveCalculationPreset', {
    captureFromCurrent: true,
    id: 'preset_clean',
    name: 'Limpo'
  });
  const saved = store.getState().calculations.presets!.find(p => p.id === 'preset_clean')!;
  assert.deepEqual(Object.keys(saved.rules), ['resource:hp']);
  assert.equal(saved.rules['metric:armor'], undefined);
  assert.equal(saved.rules['skill:athletics'], undefined);

  // Preset contendo explicitamente mode: 'default' restaura para padrão sem virar formula
  store.dispatch('saveCalculationPreset', {
    preset: {
      id: 'preset_reset_armor',
      name: 'Reset CA',
      rules: {
        'metric:armor': { mode: 'default' }
      }
    }
  });
  store.dispatch('setCalculationRule', { target: 'metric:armor', rule: { mode: 'formula', formula: '15' } });
  assert.equal(store.getState().calculations.rules['metric:armor']?.mode, 'formula');

  store.dispatch('applyCalculationPreset', { id: 'preset_reset_armor' });
  assert.equal(store.getState().calculations.rules['metric:armor'], undefined);
  assert.equal(store.getState().calculations.rules['skill:athletics']?.mode, 'default');
});
