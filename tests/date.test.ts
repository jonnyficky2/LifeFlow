import test from 'node:test';
import assert from 'node:assert/strict';
import { toDateKey } from '../src/utils/date.ts';

test('toDateKey keeps the local day late in the evening', () => {
  // 23:30 local. In UTC+7 this is already the next UTC day, but the key must stay local.
  assert.equal(toDateKey(new Date(2026, 0, 15, 23, 30)), '2026-01-15');
});

test('toDateKey pads month and day', () => {
  assert.equal(toDateKey(new Date(2026, 0, 5)), '2026-01-05');
});

test('toDateKey uses the current local date by default', () => {
  const now = new Date();
  const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  assert.equal(toDateKey(), expected);
});
