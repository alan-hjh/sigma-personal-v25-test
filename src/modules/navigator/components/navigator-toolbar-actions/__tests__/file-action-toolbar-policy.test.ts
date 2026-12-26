// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { DirEntry } from '@/types/dir-entry';
import { canRunToolbarAction, getToolbarOverflow, PRIMARY_FILE_ACTIONS } from '../file-action-toolbar-policy';

function entry(path: string): DirEntry {
  return {
    path,
    name: path.split('/').at(-1) || path,
    ext: 'txt',
    size: 1,
    item_count: null,
    modified_time: 0,
    accessed_time: 0,
    created_time: 0,
    mime: null,
    is_file: true,
    is_dir: false,
    is_symlink: false,
    is_hidden: false,
  };
}

describe('third-row action policy', () => {
  it('uses the same current selection policies as the real file context menu', () => {
    const context = {
      selection: [entry('D:/demo/a.txt')],
      platform: 'windows',
      directoryPath: 'D:/demo',
      canPaste: true,
    };
    expect(canRunToolbarAction('rename', context)).toBe(true);
    expect(canRunToolbarAction('copy', context)).toBe(true);
    expect(canRunToolbarAction('share', context)).toBe(true);
    expect(canRunToolbarAction('delete', context)).toBe(true);
    expect(canRunToolbarAction('paste', context)).toBe(true);
    expect(canRunToolbarAction('rename', {
      ...context,
      selection: [entry('D:/demo/a.txt'), entry('D:/demo/b.txt')],
    })).toBe(false);
    expect(canRunToolbarAction('copy', {
      ...context,
      selection: [],
    })).toBe(false);
    expect(canRunToolbarAction('delete', {
      ...context,
      selection: [],
    })).toBe(false);
    expect(canRunToolbarAction('share', {
      ...context,
      selection: [],
    })).toBe(false);
    expect(canRunToolbarAction('paste', {
      ...context,
      directoryPath: 'sfm://locations',
    })).toBe(false);
    expect(canRunToolbarAction('paste', {
      ...context,
      directoryPath: '',
    })).toBe(false);
  });

  it('never loses any primary command across responsive widths', () => {
    for (const width of [0, 180, 310, 420, 600, 820, 1500, Number.NaN]) {
      const result = getToolbarOverflow(width);
      expect([...result.visible, ...result.overflow]).toEqual(PRIMARY_FILE_ACTIONS);
      expect(new Set([...result.visible, ...result.overflow]).size).toBe(PRIMARY_FILE_ACTIONS.length);
    }

    expect(getToolbarOverflow(200).visible).toEqual([]);
    expect(getToolbarOverflow(1200).overflow).toEqual([]);
    expect(getToolbarOverflow(820).inlineSecondary).toBe(true);
    expect(getToolbarOverflow(819).inlineSecondary).toBe(false);
  });
});
