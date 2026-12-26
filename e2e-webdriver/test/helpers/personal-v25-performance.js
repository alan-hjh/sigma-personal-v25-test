// SPDX-License-Identifier: GPL-3.0-or-later

// Nearest-rank P95 is deliberately conservative at small sample counts.
// Keep every finite measurement and report n; never drop slow samples.
export function summarizeDurations(samples) {
  if (!Array.isArray(samples) || samples.length === 0
    || samples.some(value => !Number.isFinite(value) || value < 0)) {
    throw new TypeError('Expected nonempty finite nonnegative duration samples');
  }
  const ordered = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(ordered.length / 2);
  const p50 = ordered.length % 2 ? ordered[mid] : (ordered[mid - 1] + ordered[mid]) / 2;
  const p95 = ordered[Math.max(0, Math.ceil(ordered.length * 0.95) - 1)];
  return { n: ordered.length, p50Ms: Math.round(p50 * 10) / 10, p95Ms: Math.round(p95 * 10) / 10, samplesMs: samples.map(value => Math.round(value * 10) / 10) };
}
