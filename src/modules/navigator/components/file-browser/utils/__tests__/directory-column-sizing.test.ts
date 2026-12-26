// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { clampDirectoryColumnWidth, fitDirectoryColumnWidth, withDirectoryColumnWidth } from '../directory-column-sizing';

describe('directory column sizing', () => {
  it('clamps corrupt values and resize bounds', () => {
    expect(clampDirectoryColumnWidth(NaN)).toBe(220);
    expect(clampDirectoryColumnWidth(Infinity)).toBe(220);
    expect(clampDirectoryColumnWidth(10)).toBe(120);
    expect(clampDirectoryColumnWidth(2000)).toBe(600);
  });
  it('stores at most 128 independent widths', () => {
    const prior = Object.fromEntries(Array.from({ length: 128 }, (_, i) => ['C:/path' + i, 220]));
    const after = withDirectoryColumnWidth(prior, 'C:/new', 420);
    expect(Object.keys(after)).toHaveLength(128);
    expect(after['C:/new']).toBe(420);
    expect(after['C:/path127']).toBe(220);
    expect(after['C:/path0']).toBeUndefined();
  });
  it('fits using measured text with padding and bounded maximum', () => {
    expect(fitDirectoryColumnWidth(['short', 'longer name'], text => text.length * 20)).toBe(264);
    expect(fitDirectoryColumnWidth(['long'], () => 1200)).toBe(600);
  });
});
