// SPDX-License-Identifier: GPL-3.0-or-later
// Analyze independently observed matched-device visual timings ONLY. Nothing
// is recorded automatically, and failed/incomplete runs cannot become a PASS.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { summarizeDurations } from '../e2e-webdriver/test/helpers/personal-v25-performance.js';

const operations = [
  'new-profile-start-to-interactive', 'restored-process-start-to-interactive',
  'directory-switch', 'context-menu', 'marquee', 'wheel', 'folder-size',
];
const products = ['sigma-v25', 'rustyfiles'];
const counts = [100, 1000, 10000];

export function analyzeVisualBenchmark(input) {
  if (!input || typeof input.runLabel !== 'string' || !input.runLabel
    || typeof input.conditions !== 'string' || !input.conditions.trim()
    || !Number.isFinite(input.frameResolutionMs) || input.frameResolutionMs <= 0
    || !Array.isArray(input.samples)) throw new Error('Missing matched device/conditions/resolution or samples');
  const groups = new Map();
  for (const item of input.samples) {
    if (!products.includes(item.product) || !counts.includes(item.fileCount)
      || !operations.includes(item.operation) || !Number.isInteger(item.trial) || item.trial <= 0
      || !['pass', 'fail'].includes(item.outcome)
      || (item.outcome === 'pass' && (!Number.isFinite(item.ms) || item.ms < 0))) {
      throw new Error('Malformed sample: no invalid or missing result may be silently dropped');
    }
    const key = [item.product, item.fileCount, item.operation].join('|');
    const group = groups.get(key) ?? new Map();
    if (group.has(item.trial)) throw new Error('Duplicate paired visual trial');
    group.set(item.trial, item);
    groups.set(key, group);
  }
  const metrics = [];
  for (const count of counts) {
    for (const operation of operations) {
      const sigma = groups.get(['sigma-v25', count, operation].join('|')) ?? new Map();
      const rusty = groups.get(['rustyfiles', count, operation].join('|')) ?? new Map();
      const result = { count, operation, sigmaSamples: sigma.size, rustySamples: rusty.size };
      const all = [...sigma.values(), ...rusty.values()];
      if (all.some(item => item.outcome === 'fail')) {
        result.verdict = 'failed-functional-observation';
      }
      else if (sigma.size < 20 || sigma.size !== rusty.size || [...sigma.keys()].some(trial => !rusty.has(trial))) {
        result.verdict = 'insufficient-paired-samples';
      }
      else {
        result.sigma = summarizeDurations([...sigma.values()].map(item => item.ms));
        result.rusty = summarizeDurations([...rusty.values()].map(item => item.ms));
        const p50Delta = result.sigma.p50Ms - result.rusty.p50Ms;
        const p95Delta = result.sigma.p95Ms - result.rusty.p95Ms;
        result.sigmaMinusRustyP50Ms = p50Delta;
        result.sigmaMinusRustyP95Ms = p95Delta;
        const tolerance = input.frameResolutionMs;
        result.verdict = p50Delta > tolerance || p95Delta > tolerance
          ? 'observed-regression'
          : p50Delta < -tolerance && p95Delta < -tolerance
            ? 'observed-faster'
            : 'within-resolution-or-mixed';
      }
      metrics.push(result);
    }
  }
  // A user-level speed goal requires verified correctness on every metric,
  // no slower observed median/tail, and evidence of faster median AND tail.
  return {
    runLabel: input.runLabel, conditions: input.conditions, frameResolutionMs: input.frameResolutionMs,
    metrics,
    allMetricsObservedFaster: metrics.every(row => row.verdict === 'observed-faster'),
    noObservedRegression: metrics.every(row => ['observed-faster', 'within-resolution-or-mixed'].includes(row.verdict)),
    note: 'Observed matched-session results, not a universal guarantee; within-resolution metrics do not prove superiority.',
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw new Error('Usage: node scripts/compare-personal-v25-visual-bench.mjs measured.json');
  console.log(JSON.stringify(analyzeVisualBenchmark(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))), null, 2));
}
