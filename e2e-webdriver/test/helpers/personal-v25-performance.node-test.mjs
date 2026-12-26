// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeDurations } from './personal-v25-performance.js';

test('reports all samples including slow tail with sample count', () => {
  assert.deepEqual(summarizeDurations([900, 1, 9, 4, 6]), {
    n: 5, p50Ms: 6, p95Ms: 900, samplesMs: [900, 1, 9, 4, 6],
  });
  assert.deepEqual(summarizeDurations([1, 10]), { n: 2, p50Ms: 5.5, p95Ms: 10, samplesMs: [1, 10] });
});
test('rejects fabricated or missing samples', () => {
  for (const value of [[], [NaN], [-1], [Infinity], null]) assert.throws(() => summarizeDurations(value), TypeError);
});
