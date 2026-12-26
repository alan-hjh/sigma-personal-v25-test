// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
  canPinDirectory, clampSidebarWidth, orderPinnedItems, pinPathKey, reorderPinnedItems,
} from '../personal-sidebar-policy';

describe('personal sidebar width and pin policy', () => {
  it('clamps persisted widths without resetting a wide-screen preference on a narrow screen', () => {
    expect(clampSidebarWidth(220, 1200)).toBe(220);
    expect(clampSidebarWidth(1000, 1200)).toBe(440);
    expect(clampSidebarWidth(0, 1200)).toBe(145);
    expect(clampSidebarWidth(440, 600)).toBe(320);
    expect(clampSidebarWidth(Number.NaN, 1200)).toBe(220);
  });
  it('orders existing and freshly added references, ignores stale keys', () => {
    const items = [{ key: 'directory:downloads' }, { key: 'favorite:D:/docs' }, { key: 'directory:documents' }];
    expect(orderPinnedItems(items, ['favorite:D:/docs', 'stale', 'directory:documents']).map(item => item.key))
      .toEqual(['favorite:D:/docs', 'directory:documents', 'directory:downloads']);
    expect(reorderPinnedItems(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(reorderPinnedItems(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a']);
    expect(reorderPinnedItems(['a', 'b'], 'missing', 'b')).toEqual(['a', 'b']);
  });
  it('accepts only real folders and normalizes Windows duplicate paths', () => {
    expect(canPinDirectory({
      path: 'D:/Docs',
      is_dir: true,
      is_file: false,
    })).toBe(true);
    expect(canPinDirectory({
      path: 'D:/file.txt',
      is_dir: false,
      is_file: true,
    })).toBe(false);
    expect(canPinDirectory({
      path: 'sfm://locations',
      is_dir: true,
      is_file: false,
    })).toBe(false);
    expect(canPinDirectory(null)).toBe(false);
    expect(pinPathKey('D:\\Docs\\', true)).toBe(pinPathKey('d:/docs', true));
    expect(pinPathKey('/Docs', false)).not.toBe(pinPathKey('/docs', false));
  });
});
