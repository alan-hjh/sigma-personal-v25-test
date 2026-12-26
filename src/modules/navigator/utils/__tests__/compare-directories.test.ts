// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { DirEntry } from '@/types/dir-entry';
import { compareDirectories } from '../compare-directories';

function entry(name: string, overrides: Partial<DirEntry> = {}): DirEntry {
  return {
    name,
    path: 'D:/' + name,
    ext: null,
    size: 100,
    item_count: null,
    created_time: 1,
    modified_time: 1000,
    accessed_time: 1,
    mime: null,
    is_file: true,
    is_dir: false,
    is_symlink: false,
    is_hidden: false,
    ...overrides,
  };
}

describe('compareDirectories', () => {
  it('distinguishes left/right missing items and matching metadata', () => {
    const rows = compareDirectories([entry('left'), entry('same')], [entry('right'), entry('same')]);
    expect(rows.map(row => [row.name, row.status])).toEqual([
      ['left', 'left-only'], ['right', 'right-only'], ['same', 'metadata-same'],
    ]);
  });

  it('detects size, modified time and type changes', () => {
    const rows = compareDirectories(
      [entry('a'), entry('b'), entry('c')],
      [entry('a', { size: 101 }), entry('b', { modified_time: 1001 }), entry('c', {
        is_dir: true,
        is_file: false,
      })],
    );
    expect(rows.every(row => row.status === 'metadata-different')).toBe(true);
  });

  it('never treats directories, links or missing timestamps as content matches', () => {
    const entries = [
      entry('dir', {
        is_dir: true,
        is_file: false,
      }),
      entry('link', { is_symlink: true }),
      entry('unknown', { modified_time: 0 }),
    ];
    expect(compareDirectories(entries, entries).every(row => row.status === 'not-verified')).toBe(true);
  });

  it('does not silently merge case-distinct paths', () => {
    const rows = compareDirectories([entry('README')], [entry('readme')]);
    expect(rows).toHaveLength(2);
    expect(rows.map(row => row.status).sort()).toEqual(['left-only', 'right-only']);
  });
});
