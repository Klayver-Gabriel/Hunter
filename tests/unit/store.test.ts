import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createDefault, createStore } from '@cheets/core';

test('comandos publicam um snapshot imutável e recalculam HP antes de notificar', () => {
  const store = createStore(createDefault());
  const previous = store.getState();
  let notifications = 0;
  store.subscribe(c => {
    notifications++;
    assert.equal(c.resources[0]!.max, 12);
  });
  store.dispatch('setAttribute', { key: 'con', value: 14 });
  assert.equal(previous.attributes.con, 10);
  assert.equal(store.getState().attributes.con, 14);
  assert.equal(notifications, 1);
  assert.throws(() => {
    (store.getState().attributes as Record<string, number>).con = 20;
  });
});

test('etapas de treinamento válidas atualizam estado; comandos inválidos não publicam estado', () => {
  const store = createStore(createDefault());
  store.dispatch('setSkill', { key: 'acrobatics', trainingStepId: 'expertise' });
  assert.equal(store.getState().dnd.skills.acrobatics!.trainingStepId, 'expertise');
  store.dispatch('setSkill', { key: 'acrobatics', trainingStepId: null });
  assert.equal(store.getState().dnd.skills.acrobatics!.trainingStepId, null);
  const before = store.getState();
  assert.throws(() => store.dispatch('setSkill', { key: 'acrobatics', trainingStepId: 'inexistente' }));
  assert.throws(() => store.dispatch('setField', { path: '__proto__.polluted', value: true }));
  assert.equal(store.getState(), before);
});

test('remoção de equipamento limpa referências', () => {
  const store = createStore(createDefault());
  const id = store.getState().equipment.weaponId!;
  store.dispatch('deleteWeapon', { id });
  assert.equal(store.getState().equipment.weaponId, null);
  assert.equal(store.getState().masteries[id], undefined);
});

test('renomear altera apenas o rótulo e publica aparência imutável', () => {
  const store = createStore(createDefault());
  const character = store.getState();
  const previous = store.getDocument().sheetAppearance;
  let notifications = 0;
  store.subscribe((state, scope) => {
    notifications++;
    assert.equal(state, character);
    assert.equal(scope, 'renameComponent');
  });
  store.renameComponent('resource:hp', '  Vitalidade  ');
  assert.equal(store.getState(), character);
  assert.deepEqual(previous.components, {});
  assert.deepEqual(store.getDocument().sheetAppearance.components['resource:hp'], { label: 'Vitalidade' });
  assert.throws(() => {
    (store.getDocument().sheetAppearance.components['resource:hp'] as { label?: string }).label = 'Outro';
  });
  assert.equal(store.renameComponent('resource:hp', 'Vitalidade'), false);
  assert.equal(notifications, 1);
  for (const label of ['', '   ', 'x'.repeat(121), undefined, { label: 'Nome', x: 100 }]) {
    assert.throws(() => store.renameComponent('resource:hp', label as unknown as string));
  }
  assert.throws(() => store.renameComponent('__proto__', 'Nome'));
  assert.equal(notifications, 1);
});

test('restaurar o nome preserva cores e posições legadas', () => {
  const store = createStore(createDefault());
  const document = structuredClone(store.getDocument());
  document.sheetAppearance.components['resource:hp'] = { label: 'Vida', colors: { dark: { accent: '#123456' } } };
  document.sheetAppearance.layouts.desktop['resource:hp'] = { parent: 'root', x: 0, y: 0, w: 50, h: 50 };
  store.replaceDocument(document);
  store.renameComponent('resource:hp', null);
  assert.deepEqual(store.getDocument().sheetAppearance.components['resource:hp'], { colors: { dark: { accent: '#123456' } } });
  assert.deepEqual(store.getDocument().sheetAppearance.layouts, document.sheetAppearance.layouts);
  store.renameComponent('attribute:con', 'Vigor');
  store.renameComponent('attribute:con', null);
  assert.equal(store.getDocument().sheetAppearance.components['attribute:con'], undefined);
});

test('remoção visual é reversível, imutável e preserva dados e rótulos', () => {
  const store = createStore(createDefault());
  store.renameComponent('resource:hp', 'Vitalidade');
  const original = store.getDocument();
  let notifications = 0;
  store.subscribe((state, scope) => {
    assert.equal(state, original.character);
    assert.equal(scope, 'setComponentHidden');
    notifications++;
  });
  store.setComponentHidden('resource:hp', true);
  assert.deepEqual(store.getDocument().sheetAppearance.components['resource:hp'], { label: 'Vitalidade', hidden: true });
  assert.deepEqual(original.sheetAppearance.components['resource:hp'], { label: 'Vitalidade' });
  assert.equal(store.setComponentHidden('resource:hp', true), false);
  assert.throws(() => store.setComponentHidden('resource:hp', 'true' as unknown as boolean));
  assert.throws(() => store.setComponentHidden('__proto__', true));
  assert.equal(notifications, 1);
  store.setComponentHidden('resource:hp', false);
  assert.deepEqual(store.getDocument(), original);
  store.setComponentHidden('section:attributes', true);
  store.setComponentHidden('attribute:con', true);
  store.setComponentHidden('section:attributes', false);
  assert.equal(store.getDocument().sheetAppearance.components['attribute:con']!.hidden, true);
});

test('grupos de poderes permitem criar, renomear, reordenar, colapsar e excluir sem perder poderes', () => {
  const store = createStore(createDefault());
  store.dispatch('createPowerGroup', { id: 'grp_combate', title: 'Combate' });
  store.dispatch('createPowerGroup', { id: 'grp_exploracao', title: 'Exploração' });
  assert.deepEqual(store.getState().powerGroups.map(g => g.title), ['Combate', 'Exploração']);

  assert.throws(() => store.dispatch('createPowerGroup', { title: '   ' }), /1 a 120/);
  assert.throws(
    () => store.dispatch('saveEntry', { list: 'powers', data: { title: 'Inválido', groupId: 'inexistente' } }),
    /Grupo/
  );

  store.dispatch('saveEntry', {
    list: 'powers',
    data: { id: 'p1', title: 'Postura defensiva', groupId: 'grp_combate', description: 'Linha 1\nLinha 2' }
  });
  store.dispatch('saveEntry', { list: 'powers', data: { id: 'p2', title: 'Golpe firme', groupId: 'grp_combate' } });
  store.dispatch('saveEntry', { list: 'powers', data: { id: 'p3', title: 'Passo silencioso', groupId: 'grp_exploracao' } });

  store.dispatch('moveEntry', { list: 'powers', id: 'p2', groupId: 'grp_combate', beforeId: 'p1' });
  assert.deepEqual(
    store.getState().powers.filter(p => p.groupId === 'grp_combate').map(p => p.id),
    ['p2', 'p1']
  );

  store.dispatch('moveEntry', { list: 'powers', id: 'p3', groupId: 'grp_combate', beforeId: 'p1' });
  assert.deepEqual(
    store.getState().powers.filter(p => p.groupId === 'grp_combate').map(p => p.id),
    ['p2', 'p3', 'p1']
  );

  store.dispatch('moveEntry', { list: 'powers', id: 'p2', groupId: null, beforeId: null });
  assert.equal(store.getState().powers.find(p => p.id === 'p2')!.groupId, undefined);

  store.dispatch('renamePowerGroup', { id: 'grp_combate', title: 'Marcial' });
  store.dispatch('togglePowerGroup', { id: 'grp_combate' });
  store.dispatch('movePowerGroup', { id: 'grp_exploracao', beforeId: 'grp_combate' });
  assert.deepEqual(
    store.getState().powerGroups.map(g => [g.id, g.title, g.collapsed]),
    [
      ['grp_exploracao', 'Exploração', false],
      ['grp_combate', 'Marcial', true]
    ]
  );

  store.dispatch('deletePowerGroup', { id: 'grp_combate' });
  assert.deepEqual(store.getState().powerGroups.map(g => g.id), ['grp_exploracao']);
  assert.equal(store.getState().powers.length, 3);
  assert.equal(store.getState().powers.every(p => p.groupId == null), true);
});
