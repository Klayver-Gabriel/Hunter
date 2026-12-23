import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  armorClassBreakdown,
  attackBreakdown,
  calculateCharacter,
  createDefault,
  createDefaultSystems,
  createStore,
  damageBreakdown,
  evaluateCriticalExpression,
  evaluateCriticalRule,
  evaluateEquipmentRegionUnlock,
  executeTargetRoll,
  executeWeaponRoll,
  migrateDocument,
  resolveWeaponRollPlan,
  skillBreakdown,
  validateCriticalExpression,
  validateCriticalDamageEffect,
  validateModification,
  validateSystemProfile,
  type EquipmentRegion,
  type SheetModification
} from '@cheets/core';
import {
  SheetsService,
  type EventBusPort,
  type SheetRepositoryPort,
  type SheetRollBroadcastPayload,
  type SystemRepositoryPort
} from '@cheets/backend';

test('modificações anexáveis: cadastro, validação, anexar/remover e limpeza ao excluir equipamento', () => {
  const store = createStore(createDefault());

  // Rejeita modificação sem nome ou expressão de dado inválida
  assert.throws(() =>
    validateModification({
      id: 'mod_bad',
      name: '   ',
      source: 'Encantamento',
      description: '',
      active: true,
      applyMode: 'auto',
      numericBonus: 0,
      rollScopes: ['all'],
      attachedTargets: []
    })
  );

  assert.throws(() =>
    validateModification({
      id: 'mod_bad_dice',
      name: 'Fogo quebrado',
      source: 'Runa',
      description: '',
      active: true,
      applyMode: 'auto',
      numericBonus: 0,
      diceExpression: '1d0',
      rollScopes: ['damage'],
      attachedTargets: []
    })
  );

  // Cria arma + modificação válida
  store.dispatch('saveWeapon', {
    id: 'wpn_blade',
    data: {
      title: 'Lâmina Solar',
      ability: 'for',
      proficient: true,
      damageDice: '1d8',
      dndElement: 'cortante',
      critMin: 19
    }
  });

  const fireMod: SheetModification = {
    id: 'mod_solar',
    name: 'Chama Sagrada',
    source: 'Encantamento',
    description: 'Imbui a lâmina com calor radiante.',
    active: true,
    applyMode: 'auto',
    numericBonus: 2,
    diceExpression: '1d6',
    rollScopes: ['attack', 'damage'],
    attachedTargets: ['weapon:wpn_blade']
  };
  store.dispatch('saveModification', { modification: fireMod });
  assert.equal(store.getState().modifications?.length, 1);

  // Anexar a um segundo alvo e depois remover
  store.dispatch('setModificationAttachment', {
    id: 'mod_solar',
    target: 'skill:athletics',
    attach: true
  });
  assert.deepEqual(store.getState().modifications?.[0]?.attachedTargets, [
    'weapon:wpn_blade',
    'skill:athletics'
  ]);

  store.dispatch('setModificationAttachment', {
    id: 'mod_solar',
    target: 'skill:athletics',
    attach: false
  });
  assert.deepEqual(store.getState().modifications?.[0]?.attachedTargets, ['weapon:wpn_blade']);

  // Alterna estado ativo/inativo
  store.dispatch('toggleModification', { id: 'mod_solar' });
  assert.equal(store.getState().modifications?.[0]?.active, false);

  // Excluir arma limpa a referência em attachedTargets sem perder a modificação
  store.dispatch('deleteWeapon', { id: 'wpn_blade' });
  assert.deepEqual(store.getState().modifications?.[0]?.attachedTargets, []);

  // Remover modificação
  store.dispatch('deleteModification', { id: 'mod_solar' });
  assert.equal(store.getState().modifications?.length, 0);
});

test('deduplicação e anti-dupla contagem: mesma modificação em múltiplos caminhos entra apenas uma vez', () => {
  const store = createStore(createDefault());
  store.dispatch('setAttribute', { key: 'for', value: 14 }); // mod +2
  store.dispatch('setField', { path: 'info.level', value: 1 }); // prof +2

  store.dispatch('saveWeapon', {
    id: 'wpn_axe',
    data: {
      title: 'Machado Rúnico',
      ability: 'for',
      proficient: true,
      damageDice: '1d10',
      dndElement: 'cortante',
      critMin: 20
    }
  });
  store.dispatch('equipWeapon', { id: 'wpn_axe' });

  // Mesma modificação anexada TANTO na arma quanto em global — não pode somar 2x!
  store.dispatch('saveModification', {
    modification: {
      id: 'mod_dup',
      name: 'Foco de Guerra',
      source: 'Talento',
      description: '+2 em ataque e dano e +1d4.',
      active: true,
      applyMode: 'auto',
      numericBonus: 2,
      diceExpression: '1d4',
      rollScopes: ['attack', 'damage'],
      attachedTargets: ['weapon:wpn_axe', 'global']
    }
  });

  // Modificação contextual NÃO entra automaticamente nem nos cálculos passivos
  store.dispatch('saveModification', {
    modification: {
      id: 'mod_ctx',
      name: 'Ataque Furtivo',
      source: 'Efeito',
      description: 'Dano extra quando houver vantagem.',
      active: true,
      applyMode: 'contextual',
      numericBonus: 3,
      diceExpression: '2d6',
      rollScopes: ['damage'],
      attachedTargets: ['weapon:wpn_axe']
    }
  });

  const c = store.getState();
  const w = c.library.weapons.find(item => item.id === 'wpn_axe')!;

  // Ataque passivo: FOR(+2) + Prof(+2) + Mod auto(+2) = +6 (sem duplicar +2, sem contextual)
  const atk = attackBreakdown(c, w);
  assert.equal(atk.total, 6);

  // Dano passivo: FOR(+2) + Mod auto(+2) = +4 (sem duplicar, sem contextual)
  const dmg = damageBreakdown(c, w);
  assert.equal(dmg.totalBonus, 4);

  // Rolagem de ataque sem selecionar contextual: 1d20 + 1d4 (mod auto) + 6 (bônus total contado 1x)
  const atkPlan = resolveWeaponRollPlan(c, w, 'attack');
  assert.equal(atkPlan.canRoll, true);
  assert.equal(atkPlan.modifier, 6);
  assert.equal(atkPlan.appliedModifications.length, 1);
  assert.equal(atkPlan.appliedModifications[0]?.id, 'mod_dup');

  const atkRoll = executeWeaponRoll(c, w, 'attack', sides => (sides === 20 ? 15 : 3));
  assert.equal(atkRoll.rollKind, 'attack');
  assert.equal(atkRoll.total, 15 + 3 + 6);
  assert.equal(atkRoll.appliedModifications?.length, 1);

  // Rolagem de dano SEM contextual: 1d10 + 1d4 (auto) + 4
  const dmgNoCtx = executeWeaponRoll(c, w, 'damage', sides => (sides === 10 ? 8 : 2));
  assert.equal(dmgNoCtx.rollKind, 'damage');
  assert.equal(dmgNoCtx.total, 8 + 2 + 4);
  assert.equal(dmgNoCtx.appliedModifications?.length, 1);

  // Rolagem de dano COM contextual selecionado: 1d10 + 1d4 (auto) + 2d6 (contextual) + 4 + 3
  const dmgWithCtx = executeWeaponRoll(
    c,
    w,
    'damage',
    sides => (sides === 10 ? 8 : sides === 4 ? 2 : 5),
    { selectedModificationIds: ['mod_ctx'] }
  );
  assert.equal(dmgWithCtx.total, 8 + 2 + 10 + 4 + 3);
  assert.equal(dmgWithCtx.appliedModifications?.length, 2);
  assert.deepEqual(
    dmgWithCtx.appliedModifications?.map(m => m.source),
    ['Talento', 'Efeito']
  );

  // Modificação em perícia entra 1x no skillBreakdown e NÃO duplica na rolagem
  store.dispatch('saveModification', {
    modification: {
      id: 'mod_skill',
      name: 'Luvas de Escalada',
      source: 'Item',
      description: '+3 em Atletismo.',
      active: true,
      applyMode: 'auto',
      numericBonus: 3,
      rollScopes: ['skill'],
      attachedTargets: ['skill:athletics']
    }
  });
  store.dispatch('setRollConfig', {
    target: 'skill:athletics',
    roll: { enabled: true, expression: '1d20', includeTargetModifier: true, autoRules: [] }
  });
  const c2 = store.getState();
  const ath = skillBreakdown(c2, { key: 'athletics' });
  assert.equal(ath.total, 5); // FOR(+2) + Mod(+3)
  const athRoll = executeTargetRoll(c2, 'skill:athletics', 'Atletismo', () => 12);
  assert.equal(athRoll.modifier, 5);
  assert.equal(athRoll.total, 17);

  // Modificação em armadura entra na CA somente quando equipada
  store.dispatch('saveArmor', {
    id: 'arm_plate',
    data: {
      title: 'Couraça',
      slot: 'chest',
      acBonus: 4
    }
  });
  store.dispatch('equipArmor', { id: 'arm_plate', slot: 'chest' });
  store.dispatch('saveModification', {
    modification: {
      id: 'mod_ac',
      name: 'Runa de Proteção',
      source: 'Encantamento',
      description: '+2 na CA.',
      active: true,
      applyMode: 'auto',
      numericBonus: 0,
      armorClassBonus: 2,
      rollScopes: ['all'],
      attachedTargets: ['armor:arm_plate']
    }
  });
  const acEquipped = armorClassBreakdown(store.getState()).total;
  store.dispatch('equipArmor', { id: null, slot: 'chest' });
  const acUnequipped = armorClassBreakdown(store.getState()).total;
  assert.equal(acEquipped - acUnequipped, 6); // 4 da armadura + 2 da modificação anexada
});

test('rolagens configuráveis de ataque e dano por arma funcionam independentemente (incluindo perícia de ataque)', () => {
  const store = createStore(createDefault());
  store.dispatch('setAttribute', { key: 'for', value: 16 }); // +3
  store.dispatch('setAttribute', { key: 'des', value: 18 }); // +4
  store.dispatch('setField', { path: 'info.level', value: 1 }); // prof +2
  store.dispatch('setSkill', { key: 'athletics', trainingStepId: 'proficient' }); // +3 FOR + 2 Prof = +5

  store.dispatch('saveWeapon', {
    id: 'wpn_katana',
    data: {
      title: 'Katana Paranormal',
      ability: 'des',
      proficient: true,
      damageDice: '1d10',
      dndElement: 'cortante',
      critMin: 19,
      attackRoll: {
        enabled: true,
        expression: '2d20',
        selection: 'keep_highest',
        skillKey: 'athletics',
        includeAbility: false,
        includeProficiency: false,
        extraBonus: 2,
        criticalRule: {
          enabled: true,
          successCondition: 'dado >= margem_critico',
          failureCondition: 'dado == 1',
          successLabel: 'Crítico da Katana',
          failureLabel: 'Erro Crítico'
        }
      },
      damageRoll: {
        enabled: true,
        expression: '2d8 + 1d4',
        includeAbility: true,
        extraBonus: 3,
        damageType: 'energia'
      }
    }
  });

  const c = store.getState();
  const katana = c.library.weapons.find(w => w.id === 'wpn_katana')!;

  // Ataque usa 2d20 (maior) + perícia Atletismo(+5) + extraBonus(+2) = +7
  const atkPlan = resolveWeaponRollPlan(c, katana, 'attack');
  assert.equal(atkPlan.rollKind, 'attack');
  assert.equal(atkPlan.modifier, 7);
  assert.equal(atkPlan.selection, 'keep_highest');

  const atkSeq = [7, 19]; // mantém 19 -> >= margem_critico (19) -> Crítico da Katana!
  let i = 0;
  const atkRes = executeWeaponRoll(c, katana, 'attack', () => atkSeq[i++]!);
  assert.equal(atkRes.rollKind, 'attack');
  assert.equal(atkRes.diceSubtotal, 19);
  assert.equal(atkRes.total, 26);
  assert.equal(atkRes.critical?.outcome, 'critical_success');
  assert.equal(atkRes.critical?.label, 'Crítico da Katana');
  assert.equal(atkRes.critical?.ruleUsed, 'dado >= margem_critico');

  // Dano usa fórmula separada: 2d8 + 1d4 + DES(+4) + extraBonus(+3) = +7
  const dmgPlan = resolveWeaponRollPlan(c, katana, 'damage');
  assert.equal(dmgPlan.rollKind, 'damage');
  assert.equal(dmgPlan.modifier, 7);

  const dmgRes = executeWeaponRoll(c, katana, 'damage', sides => (sides === 8 ? 6 : 3));
  assert.equal(dmgRes.rollKind, 'damage');
  assert.equal(dmgRes.diceSubtotal, 6 + 6 + 3);
  assert.equal(dmgRes.total, 15 + 7);
});

test('linguagem declarativa segura de críticos: avalia condições válidas e rejeita expressões inseguras ou malformadas', () => {
  // Expressões válidas
  assert.equal(validateCriticalExpression('dado >= 20'), 'dado >= 20');
  assert.equal(validateCriticalExpression('contar(6) >= 2 ou todos_maximos'), 'contar(6) >= 2 ou todos_maximos');
  assert.equal(validateCriticalExpression('algum_maximo && total >= 25'), 'algum_maximo && total >= 25');
  assert.equal(validateCriticalExpression('dado >= faces - 1'), 'dado >= faces - 1');

  // Rejeita JavaScript arbitrário, eval, variáveis desconhecidas, divisão por zero e erros de sintaxe
  const forbidden = [
    'eval("1+1")',
    'process.exit(1)',
    'window.alert(1)',
    'Function("return 1")()',
    'constructor',
    '__proto__',
    'variavel_inexistente >= 10',
    'dado >=',
    '(dado >= 20',
    'dado >= 20)',
    'contar()',
    'contar(1, 2)',
    'dado / 0 >= 1',
    'a'.repeat(400)
  ];
  for (const expr of forbidden) {
    assert.throws(() => validateCriticalExpression(expr), `Deveria rejeitar: ${expr}`);
  }

  // Avaliação com contexto real de dados
  const evalDoubleSix = evaluateCriticalExpression('contar(6) >= 2', {
    dice: [
      { sides: 6, value: 6, sign: 1, kept: true },
      { sides: 6, value: 6, sign: 1, kept: true },
      { sides: 6, value: 2, sign: 1, kept: true }
    ],
    diceSubtotal: 14,
    modifier: 3,
    total: 17
  });
  assert.equal(evalDoubleSix.matched, true);

  const ruleResult = evaluateCriticalRule(
    {
      enabled: true,
      successCondition: 'dado >= margem_critico',
      failureCondition: 'dado == 1',
      successLabel: 'Sucesso Crítico',
      failureLabel: 'Falha Crítica'
    },
    {
      dice: [{ sides: 20, value: 1, sign: 1, kept: true }],
      diceSubtotal: 1,
      modifier: 5,
      total: 6,
      critMin: 19
    }
  );
  assert.equal(ruleResult?.outcome, 'critical_failure');
  assert.equal(ruleResult?.ruleUsed, 'dado == 1');
  assert.ok(ruleResult?.reason.includes('dado == 1'));

  // Integração via regra padrão da ficha (setCriticalRule) e sistema
  const store = createStore(createDefault());
  store.dispatch('setCriticalRule', {
    criticalRule: {
      enabled: true,
      successCondition: 'dado >= 19',
      failureCondition: 'dado == 1',
      successLabel: 'Crítico Global',
      failureLabel: 'Desastre'
    }
  });
  store.dispatch('setRollConfig', {
    target: 'attribute:for',
    roll: { enabled: true, expression: '1d20', includeTargetModifier: false, autoRules: [] }
  });
  const critRoll = executeTargetRoll(store.getState(), 'attribute:for', 'Força', () => 19);
  assert.equal(critRoll.critical?.outcome, 'critical_success');
  assert.equal(critRoll.critical?.label, 'Crítico Global');

  // Preservação em SystemProfile
  const [dnd] = createDefaultSystems();
  dnd!.config.calculations.criticalRule = {
    enabled: true,
    successCondition: 'dado >= 20',
    failureCondition: 'dado == 1'
  };
  const validatedSystem = validateSystemProfile(dnd!);
  assert.equal(validatedSystem.config.calculations.criticalRule?.successCondition, 'dado >= 20');
});

test('regiões personalizáveis de equipamento: criar, reordenar, ocultar, remover e avaliar desbloqueios sem exigir maestria', () => {
  const store = createStore(createDefault());
  store.dispatch('setLevelingConfig', {
    leveling: {
      mode: 'stepped',
      label: 'NEX',
      stepSize: 5,
      minLevel: 0,
      maxLevel: 99,
      unitSuffix: '%',
      showRank: false,
      showBadge: false
    }
  });
  store.dispatch('setField', { path: 'info.level', value: 25 }); // NEX 25% -> nível efetivo 5

  store.dispatch('saveWeapon', {
    id: 'wpn_rifle',
    data: {
      title: 'Fuzil de Precisão',
      ability: 'des',
      proficient: true,
      damageDice: '2d10',
      dndElement: 'balístico',
      critMin: 19,
      showMastery: false,
      equipmentStage: 2
    }
  });

  const regions: EquipmentRegion[] = [
    {
      id: 'reg_desc',
      title: 'Descrição & Modificações',
      content: 'Cano longo com mira telescópica.',
      showAttachedModifications: true,
      hidden: false,
      unlock: { mode: 'always' }
    },
    {
      id: 'reg_nex',
      title: 'Habilidade de NEX 50%',
      content: 'Ignora cobertura parcial.',
      showAttachedModifications: false,
      hidden: false,
      unlock: { mode: 'character_level', threshold: 50, useRawLevel: true }
    },
    {
      id: 'reg_stage',
      title: 'Etapa 2 — Calibragem',
      content: '+1 na margem de ameaça.',
      showAttachedModifications: false,
      hidden: false,
      unlock: { mode: 'stage', threshold: 2 }
    },
    {
      id: 'reg_req',
      title: 'Segredo Oculto',
      content: 'Ativado após ritual.',
      showAttachedModifications: false,
      hidden: false,
      unlock: { mode: 'requirement', requirementLabel: 'Concluir ritual da Fenda', unlocked: false }
    }
  ];

  store.dispatch('saveEquipmentRegions', {
    kind: 'weapon',
    id: 'wpn_rifle',
    regions
  });

  const c = store.getState();
  const rifle = c.library.weapons.find(w => w.id === 'wpn_rifle')!;
  assert.equal(rifle.showMastery, false);
  assert.equal(rifle.regions?.length, 4);

  const ctx = {
    effectiveLevel: 5,
    rawLevel: 25,
    levelLabel: 'NEX',
    levelUnit: '%',
    masteryLevel: 0,
    equipmentStage: 2
  };
  assert.equal(evaluateEquipmentRegionUnlock(rifle.regions![0]!, ctx).unlocked, true);
  assert.equal(evaluateEquipmentRegionUnlock(rifle.regions![1]!, ctx).unlocked, false); // 25 < 50
  assert.equal(evaluateEquipmentRegionUnlock(rifle.regions![2]!, ctx).unlocked, true); // stage 2 >= 2
  assert.equal(evaluateEquipmentRegionUnlock(rifle.regions![3]!, ctx).unlocked, false);

  // Ao subir NEX para 50%, a região de NEX desbloqueia automaticamente
  assert.equal(
    evaluateEquipmentRegionUnlock(rifle.regions![1]!, { ...ctx, rawLevel: 50, effectiveLevel: 10 }).unlocked,
    true
  );

  // Alternar requisito manual
  store.dispatch('toggleEquipmentRegionUnlock', {
    kind: 'weapon',
    id: 'wpn_rifle',
    regionId: 'reg_req'
  });
  const updatedRifle = store.getState().library.weapons.find(w => w.id === 'wpn_rifle')!;
  assert.equal(evaluateEquipmentRegionUnlock(updatedRifle.regions![3]!, ctx).unlocked, true);

  // Compatibilidade: ficha legada sem modifications, regions, attackRoll, damageRoll ou criticalRule carrega normalmente
  const legacy = createDefault() as unknown as Record<string, unknown>;
  delete legacy.modifications;
  const migrated = migrateDocument(legacy);
  const calc = calculateCharacter(migrated.character);
  assert.ok(Number.isFinite(calc.values['metric:armor']));
  assert.equal(migrated.character.modifications, undefined);
});

test('SheetsService.broadcastRoll valida e repassa rollKind, appliedModifications e critical', async () => {
  const published: Array<{ sheetId: string; payload: SheetRollBroadcastPayload }> = [];
  const repo: Partial<SheetRepositoryPort> = {
    async get(owner, id) {
      if (owner === 'u1' && id === 'sheet-1') {
        return {
          id,
          title: 'Kael',
          schemaVersion: 6,
          revision: 1,
          systemId: 'dnd5e',
          createdAt: '',
          updatedAt: '',
          document: {
            formatVersion: 1,
            character: createDefault(),
            sheetAppearance: { version: 1, components: {}, layouts: { desktop: {}, mobile: {} } }
          },
          fingerprint: 'fp',
          ownerId: 'u1',
          canEdit: true
        };
      }
      return undefined;
    }
  };
  const events: Partial<EventBusPort> = {
    async publishSheetRoll(sheetId, payload) {
      published.push({ sheetId, payload });
    }
  };
  const service = new SheetsService(
    repo as SheetRepositoryPort,
    {} as SystemRepositoryPort,
    undefined,
    undefined,
    events as EventBusPort
  );

  const payload = await service.broadcastRoll({ id: 'u1', name: 'Jogador' }, 'sheet-1', {
    id: 'roll_crit_1',
    targetId: 'weapon:wpn_1:attack',
    targetLabel: 'Espada · Ataque',
    characterName: 'Kael',
    rollKind: 'attack',
    formula: '1d20 + 1d4 + 7',
    dice: [
      { sides: 20, value: 20, sign: 1, kept: true },
      { sides: 4, value: 3, sign: 1, kept: true }
    ],
    modifier: 7,
    total: 30,
    appliedModifications: [
      {
        id: 'mod_1',
        name: 'Chama Sagrada',
        source: 'Encantamento',
        numericBonus: 2,
        diceExpression: '1d4',
        applyMode: 'auto'
      }
    ],
    critical: {
      outcome: 'critical_success',
      label: 'Sucesso Crítico',
      ruleUsed: 'dado >= 20',
      reason: 'Condição "dado >= 20" verdadeira.'
    }
  });

  assert.equal(payload.rollKind, 'attack');
  assert.equal(payload.appliedModifications?.length, 1);
  assert.equal(payload.appliedModifications?.[0]?.source, 'Encantamento');
  assert.equal(payload.critical?.outcome, 'critical_success');
  assert.equal(published.length, 1);
});

test('efeitos de dano crítico configuráveis: multiplicar dados, total, rolagem, máximo+rolagem e dados extras', () => {
  const store = createStore(createDefault());
  store.dispatch('setAttribute', { key: 'for', value: 20 }); // mod +5

  // Validação rejeita multiplicadores fora de 2..10 e extraDice inválido
  assert.throws(() => validateCriticalDamageEffect({ mode: 'multiply_dice', multiplier: 1 }));
  assert.throws(() => validateCriticalDamageEffect({ mode: 'multiply_total', multiplier: 11 }));
  assert.throws(() => validateCriticalDamageEffect({ mode: 'extra_dice', extraDice: '1d0' }));

  // Arma base: 2d6 + 5 (FOR) + modificação auto +1d4 de dano
  store.dispatch('saveWeapon', {
    id: 'wpn_gs',
    data: {
      title: 'Montante Perigosa',
      ability: 'for',
      proficient: true,
      damageDice: '2d6',
      critMin: 18,
      damageRoll: {
        enabled: true,
        expression: '2d6',
        ability: 'for',
        includeAbilityModifier: true,
        criticalEffect: { mode: 'multiply_dice', multiplier: 2, applyToModifications: false }
      }
    }
  });
  store.dispatch('saveModification', {
    modification: {
      id: 'mod_fire',
      name: 'Brasa',
      source: 'Runa',
      description: '+1d4 de fogo.',
      active: true,
      applyMode: 'auto',
      numericBonus: 0,
      diceExpression: '1d4',
      rollScopes: ['damage'],
      attachedTargets: ['weapon:wpn_gs']
    }
  });

  // 1) multiply_dice (×2 dados, sem multiplicar mod): 4d6 + 1d4 + 5
  const c1 = store.getState();
  const w1 = c1.library.weapons.find(w => w.id === 'wpn_gs')!;
  const p1 = resolveWeaponRollPlan(c1, w1, 'damage_crit');
  assert.equal(p1.formula, '4d6 + 1d4 + 5');
  const r1 = executeWeaponRoll(c1, w1, 'damage_crit', sides => (sides === 6 ? 4 : 3));
  assert.equal(r1.dice.length, 5); // 4d6 + 1d4
  assert.equal(r1.total, 16 + 3 + 5);
  assert.equal(r1.critical?.outcome, 'critical_success');

  // 2) multiply_dice (×3 dados, COM applyToModifications: true): 6d6 + 3d4 + 5
  store.dispatch('saveWeapon', {
    id: 'wpn_gs',
    data: {
      damageRoll: {
        enabled: true,
        expression: '2d6',
        ability: 'for',
        includeAbilityModifier: true,
        criticalEffect: { mode: 'multiply_dice', multiplier: 3, applyToModifications: true }
      }
    }
  });
  const c2 = store.getState();
  const w2 = c2.library.weapons.find(w => w.id === 'wpn_gs')!;
  const p2 = resolveWeaponRollPlan(c2, w2, 'damage_crit');
  assert.equal(p2.formula, '6d6 + 3d4 + 5');
  const r2 = executeWeaponRoll(c2, w2, 'damage_crit', sides => (sides === 6 ? 4 : 2));
  assert.equal(r2.total, 24 + 6 + 5);

  // 3) multiply_total (×2 valor total): (2d6 + 1d4 + 5) × 2
  store.dispatch('saveWeapon', {
    id: 'wpn_gs',
    data: {
      damageRoll: {
        enabled: true,
        expression: '2d6',
        ability: 'for',
        includeAbilityModifier: true,
        criticalEffect: { mode: 'multiply_total', multiplier: 2 }
      }
    }
  });
  const c3 = store.getState();
  const w3 = c3.library.weapons.find(w => w.id === 'wpn_gs')!;
  const r3 = executeWeaponRoll(c3, w3, 'damage_crit', sides => (sides === 6 ? 5 : 2));
  assert.equal(r3.total, (10 + 2 + 5) * 2); // 34

  // 4) multiply_dice_result (×2 resultado dos dados da arma, sem multiplicar mod): (10 * 2) + 2 + 5 = 27
  store.dispatch('saveWeapon', {
    id: 'wpn_gs',
    data: {
      damageRoll: {
        enabled: true,
        expression: '2d6',
        ability: 'for',
        includeAbilityModifier: true,
        criticalEffect: { mode: 'multiply_dice_result', multiplier: 2, applyToModifications: false }
      }
    }
  });
  const c4 = store.getState();
  const w4 = c4.library.weapons.find(w => w.id === 'wpn_gs')!;
  const r4 = executeWeaponRoll(c4, w4, 'damage_crit', sides => (sides === 6 ? 5 : 2));
  assert.equal(r4.total, 20 + 2 + 5);

  // 5) max_dice_plus_roll (Crítico Brutal: máx 12 + rolagem 2d6(8) + mod 1d4(3) + 5 = 28)
  store.dispatch('saveWeapon', {
    id: 'wpn_gs',
    data: {
      damageRoll: {
        enabled: true,
        expression: '2d6',
        ability: 'for',
        includeAbilityModifier: true,
        criticalEffect: { mode: 'max_dice_plus_roll', applyToModifications: false }
      }
    }
  });
  const c5 = store.getState();
  const w5 = c5.library.weapons.find(w => w.id === 'wpn_gs')!;
  const r5 = executeWeaponRoll(c5, w5, 'damage_crit', sides => (sides === 6 ? 4 : 3));
  assert.equal(r5.total, 12 + 8 + 3 + 5);

  // 6) extra_dice (+2d8 extra): 2d6(8) + 1d4(3) + 2d8(14) + 5 = 30
  store.dispatch('saveWeapon', {
    id: 'wpn_gs',
    data: {
      damageRoll: {
        enabled: true,
        expression: '2d6',
        ability: 'for',
        includeAbilityModifier: true,
        criticalEffect: { mode: 'extra_dice', extraDice: '2d8' }
      }
    }
  });
  const c6 = store.getState();
  const w6 = c6.library.weapons.find(w => w.id === 'wpn_gs')!;
  const r6 = executeWeaponRoll(c6, w6, 'damage_crit', sides => (sides === 6 ? 4 : sides === 4 ? 3 : 7));
  assert.equal(r6.total, 8 + 3 + 14 + 5);
});
