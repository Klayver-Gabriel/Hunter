import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  createDefault,
  createDefaultSystems,
  createStore,
  DICE_LIMITS,
  executeTargetRoll,
  migrateDocument,
  parseDiceExpression,
  resolveTargetRollPlan,
  validateAutoDiceRule,
  validateDiceExpression,
  validateSystemProfile
} from '@cheets/core';
import {
  SheetsService,
  type EventBusPort,
  type SheetRepositoryPort,
  type SheetRollBroadcastPayload,
  type SystemRepositoryPort
} from '@cheets/backend';

test('parser de dados aceita expressões compostas com faces livres e normaliza o formato', () => {
  assert.equal(validateDiceExpression('1d4 + 1d6'), '1d4 + 1d6');
  assert.equal(validateDiceExpression('1d5 - 1d2'), '1d5 - 1d2');
  assert.equal(validateDiceExpression('1d5 + 1'), '1d5 + 1');
  assert.equal(validateDiceExpression('d20 + 2d7 - 3'), '1d20 + 2d7 - 3');
  assert.deepEqual(parseDiceExpression('1d5 - 1d2 + 3'), [
    { kind: 'dice', sign: 1, count: 1, sides: 5 },
    { kind: 'dice', sign: -1, count: 1, sides: 2 },
    { kind: 'constant', sign: 1, value: 3 }
  ]);
});

test('parser rejeita dados inválidos, malformados, código arbitrário e limites excessivos', () => {
  const invalid = [
    '1d0',
    '1d1',
    '0d6',
    `1d${DICE_LIMITS.maxSides + 1}`,
    `${DICE_LIMITS.maxDicePerTerm + 1}d6`,
    '50d6 + 50d6 + 1d6',
    '1d6 +',
    '1d',
    '1d6 * 2',
    'alert(1)',
    'process.exit(1)',
    '1d6 + 10001',
    '1d6 + '.repeat(13) + '1d6',
    '1d6 '.repeat(40)
  ];
  for (const expr of invalid) {
    assert.throws(() => parseDiceExpression(expr), `Deveria rejeitar: ${expr}`);
  }
});

test('regras automáticas calculam quantidade de dados por atributo, estágio e limites sem abuso', () => {
  const store = createStore(createDefault());
  store.dispatch('setAttribute', { key: 'for', value: 2 });
  store.dispatch('setRollConfig', {
    target: 'attribute:for',
    roll: {
      enabled: true,
      expression: '',
      includeTargetModifier: false,
      autoRules: [
        {
          id: 'auto_for',
          enabled: true,
          source: 'attribute_score',
          attributeKey: 'for',
          operator: 'direct',
          parameter: 1,
          sides: 6,
          sign: 1,
          minDice: 1,
          maxDice: 8
        }
      ]
    }
  });

  const plan = resolveTargetRollPlan(store.getState(), 'attribute:for', 'Força');
  assert.equal(plan.canRoll, true);
  assert.equal(plan.formula, '2d6');

  const roll = executeTargetRoll(store.getState(), 'attribute:for', 'Força', () => 4);
  assert.equal(roll.dice.length, 2);
  assert.equal(roll.total, 8);

  // Limite máximo respeitado quando o atributo sobe acima do teto
  store.dispatch('setAttribute', { key: 'for', value: 20 });
  const cappedPlan = resolveTargetRollPlan(store.getState(), 'attribute:for', 'Força');
  assert.equal(cappedPlan.formula, '8d6');

  // Rejeita divisor <= 0 e min > max
  assert.throws(() =>
    validateAutoDiceRule({
      id: 'bad_div',
      enabled: true,
      source: 'level',
      operator: 'divide_floor',
      parameter: 0,
      sides: 6,
      minDice: 1,
      maxDice: 5
    })
  );
  assert.throws(() =>
    validateAutoDiceRule({
      id: 'bad_bounds',
      enabled: true,
      source: 'level',
      operator: 'direct',
      parameter: 1,
      sides: 6,
      minDice: 5,
      maxDice: 2
    })
  );
});

test('perícia combina dados base, regra por estágio, dados do estágio e modificador calculado sem duplicar bônus', () => {
  const store = createStore(createDefault());
  const skills = structuredClone(store.getState().skillTables.templates.dnd5e!);
  const athletics = skills.find(s => s.key === 'athletics')!;
  athletics.bonus = 1;
  athletics.trainingSteps = [
    { id: 'trained', name: 'Treinado', bonus: 5, rollExpression: '1d4' },
    { id: 'expert', name: 'Expert', bonus: 10, rollExpression: '1d8' }
  ];
  store.dispatch('saveSkillTemplate', { id: 'dnd5e', skills });
  store.dispatch('setAttribute', { key: 'for', value: 14 }); // mod +2
  store.dispatch('setSkill', { key: 'athletics', trainingStepId: 'expert' }); // training +10, stage dice 1d8
  store.dispatch('setRollConfig', {
    target: 'skill:athletics',
    roll: {
      enabled: true,
      expression: '1d20',
      includeTargetModifier: true,
      autoRules: [
        {
          id: 'by_stage',
          enabled: true,
          source: 'skill_stage_index',
          operator: 'direct',
          parameter: 1,
          sides: 6,
          sign: 1,
          minDice: 0,
          maxDice: 5
        }
      ]
    }
  });

  // Modificador esperado da perícia: +2 (FOR) +10 (Expert) +1 (manual) = +13 (somado UMA única vez)
  // Dados esperados: 1d20 (base) + 2d6 (estágio 2) + 1d8 (estágio Expert) + 13
  const plan = resolveTargetRollPlan(store.getState(), 'skill:athletics', 'Atletismo');
  assert.equal(plan.canRoll, true);
  assert.equal(plan.modifier, 13);
  assert.equal(plan.formula, '1d20 + 2d6 + 1d8 + 13');

  const fixedValues = [15, 3, 5, 6];
  let idx = 0;
  const result = executeTargetRoll(store.getState(), 'skill:athletics', 'Atletismo', () => fixedValues[idx++]!);
  assert.equal(result.dice.length, 4);
  assert.equal(result.diceSubtotal, 29);
  assert.equal(result.modifier, 13);
  assert.equal(result.total, 42);

  // Salvaguarda também combina sem duplicar atributo/proficiência
  store.dispatch('setSave', { key: 'for', value: true }); // +2 (FOR) +2 (prof) = +4
  store.dispatch('setRollConfig', {
    target: 'save:for',
    roll: { enabled: true, expression: '1d5 - 1d2', includeTargetModifier: true, autoRules: [] }
  });
  const saveRoll = executeTargetRoll(store.getState(), 'save:for', 'Força', sides => (sides === 5 ? 4 : 1));
  assert.equal(saveRoll.formula, '1d5 - 1d2 + 4');
  assert.equal(saveRoll.total, 7);

  // Elementos não configurados continuam opcionais (canRoll = false)
  assert.equal(resolveTargetRollPlan(store.getState(), 'save:car', 'Carisma').canRoll, false);
});

test('compatibilidade: fichas legadas sem rolls migram e sistemas preservam expressões de dados', () => {
  const legacy = createDefault() as unknown as Record<string, unknown>;
  legacy.schemaVersion = 5;
  delete (legacy.calculations as Record<string, unknown>).rolls;
  const migrated = migrateDocument(legacy);
  assert.deepEqual(migrated.character.calculations.rolls, {});

  const [dnd] = createDefaultSystems();
  dnd!.config.calculations.rolls = {
    'skill:athletics': { enabled: true, expression: '1d20', includeTargetModifier: true, autoRules: [] }
  };
  dnd!.config.skills.find(s => s.key === 'athletics')!.trainingSteps[0]!.rollExpression = '1d4 + 1';
  const validated = validateSystemProfile(dnd!);
  assert.equal(validated.config.calculations.rolls?.['skill:athletics']?.expression, '1d20');
  assert.equal(
    validated.config.skills.find(s => s.key === 'athletics')!.trainingSteps[0]!.rollExpression,
    '1d4 + 1'
  );
});

test('SheetsService.broadcastRoll exige acesso à ficha, valida dados e transmite via EventBusPort', async () => {
  const published: Array<{ sheetId: string; payload: SheetRollBroadcastPayload }> = [];
  const repo: Partial<SheetRepositoryPort> = {
    async get(owner, id) {
      if (owner === 'u1' && id === 'sheet-1') {
        return {
          id,
          title: 'Aldric',
          schemaVersion: 6,
          revision: 1,
          systemId: 'dnd5e',
          createdAt: '',
          updatedAt: '',
          document: { formatVersion: 1, character: createDefault(), sheetAppearance: { version: 1, components: {}, layouts: { desktop: {}, mobile: {} } } },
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

  await assert.rejects(
    () =>
      service.broadcastRoll({ id: 'intruder', name: 'Outro' }, 'sheet-1', {
        targetId: 'skill:athletics',
        targetLabel: 'Atletismo',
        formula: '1d20',
        dice: [{ sides: 20, value: 15, sign: 1 }],
        modifier: 0,
        total: 15
      }),
    { status: 404 }
  );

  await assert.rejects(
    () =>
      service.broadcastRoll({ id: 'u1', name: 'Jogador 1' }, 'sheet-1', {
        targetId: 'skill:athletics',
        targetLabel: 'Atletismo',
        formula: '1d6',
        dice: [{ sides: 6, value: 99, sign: 1 }],
        modifier: 0,
        total: 99
      }),
    { status: 400 }
  );

  const result = await service.broadcastRoll({ id: 'u1', name: 'Jogador 1' }, 'sheet-1', {
    id: 'roll_abc',
    targetId: 'skill:athletics',
    targetLabel: 'Atletismo',
    characterName: 'Aldric',
    formula: '1d20 + 5',
    dice: [{ sides: 20, value: 18, sign: 1 }],
    modifier: 5,
    modifierLabel: 'Bônus da perícia',
    total: 23
  });

  assert.equal(result.rollerId, 'u1');
  assert.equal(result.rollerName, 'Jogador 1');
  assert.equal(published.length, 1);
  assert.equal(published[0]!.sheetId, 'sheet-1');
  assert.equal(published[0]!.payload.total, 23);
});
