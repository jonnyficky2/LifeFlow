import test from 'node:test';
import assert from 'node:assert/strict';
import { getLevelData } from '../src/utils/level.ts';

test('level 1 at zero XP', () => {
  assert.deepEqual(getLevelData(0), { level: 1, remainingXP: 0, xpNeeded: 100 });
});

test('level stays 1 below the first threshold', () => {
  assert.deepEqual(getLevelData(99), { level: 1, remainingXP: 99, xpNeeded: 100 });
});

test('level 2 at exactly 100 XP', () => {
  assert.deepEqual(getLevelData(100), { level: 2, remainingXP: 0, xpNeeded: 150 });
});

test('level 3 at 250 XP (100 + 150)', () => {
  assert.deepEqual(getLevelData(250), { level: 3, remainingXP: 0, xpNeeded: 200 });
});
