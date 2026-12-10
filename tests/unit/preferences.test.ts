import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createPreferences, PREFERENCES_KEY } from '../../packages/web/src/infrastructure/preferences.js';

test('preferências validam tema e persistem separadamente', () => {
  const values = new Map<string, string>();
  const p = createPreferences(() => ({
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => {
      values.set(k, v);
    }
  }));
  assert.equal(p.load().value.theme, null);
  assert.deepEqual(p.load().value.recordViews, { powers: 'grid', spells: 'grid', journal: 'grid' });
  assert.equal(p.save('light').ok, true);
  assert.equal(p.load().value.theme, 'light');
  assert.equal(p.save('pergaminho').ok, false);
  assert.equal(values.size, 1);
  assert.equal(p.saveRecordView('powers', 'list').ok, true);
  assert.deepEqual(p.load().value.recordViews, { powers: 'list', spells: 'grid', journal: 'grid' });
  assert.equal(p.load().value.theme, 'light');
  assert.equal(p.saveRecordView('spells', 'table').ok, false);
  values.set(PREFERENCES_KEY, '{broken');
  assert.equal(p.load().value.theme, null);
});

test('preferências reportam acesso negado sem impedir a aplicação', () => {
  const p = createPreferences(() => {
    throw new Error('denied');
  });
  assert.equal(p.load().ok, false);
  assert.equal(p.save('dark').ok, false);
  assert.equal(p.saveRecordView('powers', 'list').ok, false);
});
