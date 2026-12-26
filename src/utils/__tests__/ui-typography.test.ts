// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
  normalizeUiFontSize, uiFontScale, normalizeUiFontName, uiFontFamily, applyUiTypography,
} from '../ui-typography';

describe('UI typography', () => {
  it('uses the baseline for legacy and malformed values and clamps valid numeric choices', () => {
    for (const malformed of [undefined, null, NaN, Infinity, '20', {}]) {
      expect(normalizeUiFontSize(malformed)).toBe(16);
    }

    expect(normalizeUiFontSize(9)).toBe(14);
    expect(normalizeUiFontSize(18.7)).toBe(19);
    expect(normalizeUiFontSize(30)).toBe(19);
    expect(uiFontScale(undefined)).toBe(1);
    expect(uiFontScale(14)).toBe(0.875);
  });

  it('quotes installed font names and preserves Chinese glyph fallback', () => {
    expect(normalizeUiFontName('  Microsoft YaHei  ')).toBe('Microsoft YaHei');
    expect(normalizeUiFontName('bad\nname')).toBe('system-ui');
    expect(normalizeUiFontName('a'.repeat(129))).toBe('system-ui');
    expect(uiFontFamily('A"; color:red;/*')).toContain('"A\\"; color:red;/*"');
    expect(uiFontFamily('Segoe UI')).toContain('"Microsoft YaHei UI"');
    expect(uiFontFamily('Segoe UI')).toContain('"Noto Sans CJK SC"');
  });

  it('writes root tokens rather than a window-only style or zoom', () => {
    const root = document.createElement('html');
    applyUiTypography(root, 'Segoe UI', 19);
    expect(root.style.getPropertyValue('--personal-font-size')).toBe('19px');
    expect(root.style.getPropertyValue('--personal-font-scale')).toBe('1.1875');
    expect(root.style.getPropertyValue('--default-font-family')).toContain('"Segoe UI"');
    expect(root.style.zoom).toBe('');
  });
});
