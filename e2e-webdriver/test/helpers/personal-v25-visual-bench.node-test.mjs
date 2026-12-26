// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeVisualBenchmark } from '../../../scripts/compare-personal-v25-visual-bench.mjs';

const empty = { runLabel: 'synthetic', conditions: 'Matched fixture and capture', frameResolutionMs: 16.67, samples: [] };
test('does not claim passing comparison on missing data', () => {
  const result = analyzeVisualBenchmark(empty);
  assert.equal(result.metrics.length, 21);
  assert.equal(result.noObservedRegression, false);
  assert.equal(result.allMetricsObservedFaster, false);
});
test('matched observations report actual faster, regression, and failures distinctly', () => {
  const samples = [];
  for (let trial = 1; trial <= 20; trial++) {
    for (const product of ['sigma-v25', 'rustyfiles']) {
      samples.push({ product, fileCount: 100, operation: 'directory-switch', trial, outcome: 'pass', ms: product === 'sigma-v25' ? 100 : 150 });
      samples.push({ product, fileCount: 100, operation: 'context-menu', trial, outcome: 'pass', ms: product === 'sigma-v25' ? 150 : 100 });
    }
  }
  samples.push({ product: 'sigma-v25', fileCount: 100, operation: 'folder-size', trial: 1, outcome: 'fail' });
  const report = analyzeVisualBenchmark({ ...empty, samples });
  assert.equal(report.metrics.find(row => row.count === 100 && row.operation === 'directory-switch').verdict, 'observed-faster');
  assert.equal(report.metrics.find(row => row.count === 100 && row.operation === 'context-menu').verdict, 'observed-regression');
  assert.equal(report.metrics.find(row => row.count === 100 && row.operation === 'folder-size').verdict, 'failed-functional-observation');
});
