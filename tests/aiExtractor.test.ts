import test from 'node:test';
import assert from 'node:assert/strict';
import { extractTasksLocal } from '../src/utils/aiExtractor.ts';

test('extracts a markdown checkbox line', () => {
  const tasks = extractTasksLocal('- [ ] Buy milk');
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].name, 'Buy milk');
  assert.equal(tasks[0].priority, 'low');
});

test('extracts a TODO prefix and marks urgent as high priority', () => {
  const tasks = extractTasksLocal('TODO: Fix urgent login bug');
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].name, 'Fix urgent login bug');
  assert.equal(tasks[0].priority, 'high');
});

test('ignores plain sentences with no action', () => {
  assert.deepEqual(extractTasksLocal('Just a normal sentence.'), []);
});

test('deduplicates the same task text', () => {
  const tasks = extractTasksLocal('- [ ] Pay rent\n- [ ] Pay rent');
  assert.equal(tasks.length, 1);
});
