// Unit tests for public/helpers.mjs. Run them with "npm test". You do not need to change this file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { debounce, pageNumbers } from '../public/helpers.mjs';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

test('debounce: five quick calls run fn once, with the last arguments', async () => {
  const calls = [];
  const typed = debounce((text) => calls.push(text), 50);
  for (const text of ['c', 'cl', 'clo', 'clou', 'cloud']) typed(text);
  assert.deepEqual(calls, [], 'fn ran at once instead of waiting for a pause');
  await wait(200);
  assert.deepEqual(calls, ['cloud']);
});

test('debounce: two calls with a pause between them both run', async () => {
  const calls = [];
  const typed = debounce((text) => calls.push(text), 50);
  typed('sql');
  await wait(200);
  typed('sql joins');
  await wait(200);
  assert.deepEqual(calls, ['sql', 'sql joins']);
});

test('pageNumbers: 7 pages or fewer shows every page', () => {
  assert.deepEqual(pageNumbers(1, 1), [1]);
  assert.deepEqual(pageNumbers(3, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(pageNumbers(7, 7), [1, 2, 3, 4, 5, 6, 7]);
});

test('pageNumbers: near the start', () => {
  assert.deepEqual(pageNumbers(1, 21), [1, 2, 3, 4, 5, 'gap', 21]);
  assert.deepEqual(pageNumbers(4, 21), [1, 2, 3, 4, 5, 'gap', 21]);
});

test('pageNumbers: in the middle', () => {
  assert.deepEqual(pageNumbers(5, 21), [1, 'gap', 4, 5, 6, 'gap', 21]);
  assert.deepEqual(pageNumbers(10, 21), [1, 'gap', 9, 10, 11, 'gap', 21]);
});

test('pageNumbers: near the end', () => {
  assert.deepEqual(pageNumbers(18, 21), [1, 'gap', 17, 18, 19, 20, 21]);
  assert.deepEqual(pageNumbers(21, 21), [1, 'gap', 17, 18, 19, 20, 21]);
});

test('pageNumbers: more than 7 pages always gives 7 items, with the first, current and last page', () => {
  for (let total = 8; total <= 60; total += 1) {
    for (let current = 1; current <= total; current += 1) {
      const items = pageNumbers(current, total);
      const where = `pageNumbers(${current}, ${total}) gave [${items.join(', ')}]`;
      assert.equal(items.length, 7, where);
      assert.equal(items[0], 1, where);
      assert.equal(items[6], total, where);
      assert.ok(items.includes(current), where);
      items.forEach((item, i) => {
        // A gap must hide two pages or more: a gap that hides one page could be that page's button.
        if (item === 'gap') assert.ok(items[i + 1] - items[i - 1] >= 3, where);
      });
    }
  }
});

test('pageNumbers: no pages, no buttons', () => {
  assert.deepEqual(pageNumbers(1, 0), []);
});
