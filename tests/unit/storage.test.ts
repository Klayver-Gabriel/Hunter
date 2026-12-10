import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createAutosave } from '@cheets/core';
import {
  BACKUP_KEY,
  createMemoryBackend,
  createSheetRepository,
  SHEET_KEY
} from '../../packages/web/src/infrastructure/sheetRepository.js';

test('repositório distingue vazio, corrupção e acesso negado', () => {
  const backend = createMemoryBackend();
  const repository = createSheetRepository(() => backend);
  assert.equal(repository.load().empty, true);
  backend.setItem(SHEET_KEY, '{broken');
  assert.equal(repository.load().ok, false);
  assert.equal(repository.load().raw, '{broken');
  backend.getItem = () => {
    throw new Error('denied');
  };
  assert.equal(repository.load().ok, false);
});

test('backup preserva texto exato e comunica falha de quota', () => {
  const backend = createMemoryBackend();
  const repository = createSheetRepository(() => backend);
  assert.equal(repository.backup(' original ').ok, true);
  assert.equal(backend.getItem(BACKUP_KEY), ' original ');
  backend.setItem = () => {
    throw new Error('quota');
  };
  assert.equal(repository.backup('novo').ok, false);
  assert.equal(repository.save({}).ok, false);
});

test('autosave reporta falha, captura snapshot e permite cancelar gravação antiga', async () => {
  const statuses: string[] = [];
  const saved: Array<{ name: string }> = [];
  const autosave = createAutosave<{ name: string }>(value => {
    saved.push(value);
    return false;
  });
  const value = { name: 'original' };
  autosave.schedule(value, status => statuses.push(status), 5);
  value.name = 'alterado';
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.deepEqual(statuses, ['saving', 'error']);
  assert.equal(saved[0]!.name, 'original');
  autosave.schedule({ name: 'cancelado' }, () => {}, 5);
  autosave.cancel();
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(saved.length, 1);
});
