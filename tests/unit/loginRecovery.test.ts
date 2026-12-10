import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createLoginRecovery, LOGIN_RECOVERY_KEY } from '../../packages/web/src/infrastructure/loginRecovery.js';

function storageFixture() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    }
  };
}

test('login recovery is isolated by account and removed after recovery or expiry', () => {
  let time = 1000;
  const storage = storageFixture();
  const recovery = createLoginRecovery(() => storage, () => time);
  const checkpoint = { version: 1, document: { private: true } };
  recovery.save('A', checkpoint);
  assert.equal(recovery.load('B'), null);
  recovery.clear('B');
  assert.deepEqual(recovery.load('A'), checkpoint);
  recovery.clear('A');
  assert.equal(storage.getItem(LOGIN_RECOVERY_KEY), null);
  recovery.save('A', checkpoint);
  time += 15 * 60 * 1000;
  assert.equal(recovery.load('A'), null);
  assert.equal(storage.getItem(LOGIN_RECOVERY_KEY), null);
});

test('unavailable recovery storage refuses to discard pending edits before redirect', () => {
  const recovery = createLoginRecovery(() => {
    throw new Error('storage blocked');
  });
  assert.throws(() => recovery.save('A', {}), /blocked/);
  assert.equal(recovery.load('A'), null);
  assert.doesNotThrow(() => recovery.clear('A'));
});
