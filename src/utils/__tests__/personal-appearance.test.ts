// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { createDefaultPersonalAppearance, normalizePersonalAppearance } from '../personal-appearance';

describe('Personal V2.2 appearance preferences', () => {
  it('uses fresh, isolated preference defaults', () => {
    const first = createDefaultPersonalAppearance();
    first.pinnedOrder.push('one');
    first.driveOverrides['D:'] = '#123abc';
    const second = createDefaultPersonalAppearance();
    expect(second.sidebarWidthPx).toBe(220);
    expect(second.sidebarCollapsed).toBe(false);
    expect(second.driveColor).toBe('#82c9f6');
    expect(second.pinnedOrder).toEqual([]);
    expect(second.driveOverrides).toEqual({});
  });

  it('supports persistent per-drive color, column widths and pin ordering', () => {
    const settings = normalizePersonalAppearance({
      sidebarWidthPx: 276,
      sidebarCollapsed: true,
      driveColor: '#82C9F6',
      driveOverrides: { 'D:': '#AAFF11' },
      directoryColumnWidths: { 'D:/Project': 326 },
      pinnedOrder: ['favorite:D:/Project', 'favorite:D:/Project', 'directory:docs'],
      hiddenPinnedDirectoryIds: ['download'],
    });
    expect(settings).toEqual({
      sidebarWidthPx: 276,
      sidebarCollapsed: true,
      driveColor: '#82c9f6',
      driveOverrides: { 'D:': '#aaff11' },
      directoryColumnWidths: { 'D:/Project': 326 },
      pinnedOrder: ['favorite:D:/Project', 'directory:docs'],
      hiddenPinnedDirectoryIds: ['download'],
    });
  });

  it('repairs invalid legacy or corrupt stored values safely', () => {
    const settings = normalizePersonalAppearance({
      sidebarWidthPx: 10000,
      sidebarCollapsed: 'no',
      pinnedOrder: [null, 'folder', '', 15, '__proto__'],
      driveColor: 'url(file:///private)',
      driveOverrides: {
        'C:': 'bad',
        'D:': '#ABCDEF',
      },
      directoryColumnWidths: {
        first: -1,
        second: 9999,
        third: null,
        fourth: Infinity,
      },
    });
    expect(settings).toEqual({
      sidebarWidthPx: 440,
      sidebarCollapsed: false,
      pinnedOrder: ['folder'],
      hiddenPinnedDirectoryIds: [],
      driveColor: '#82c9f6',
      driveOverrides: { 'D:': '#abcdef' },
      directoryColumnWidths: {
        first: 120,
        second: 800,
      },
    });
    expect(normalizePersonalAppearance(null)).toEqual(createDefaultPersonalAppearance());
  });
});
