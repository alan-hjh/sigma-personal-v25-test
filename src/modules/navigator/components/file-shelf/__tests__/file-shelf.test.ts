// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { DirEntry } from '@/types/dir-entry';
import { addShelfEntries, canTransferShelfItem, isShelfPath, shelfItemCompleted } from '../file-shelf';

function entry(path: string, isDir = false): DirEntry {
  return {
    path,
    name: path.split('/').at(-1),
    is_file: !isDir,
    is_dir: isDir,
  } as DirEntry;
}

describe('temporary file shelf', () => {
  it('keeps deduplicated references across separate selections; does not retain virtual entries or a drive root', () => {
    const first = addShelfEntries([], [entry('C:/logs/a.txt')]);
    expect(addShelfEntries(first, [entry('C:/logs/a.txt'), entry('D:/logs/b.txt'), entry('sfm://locations', true), entry('D:/', true)]))
      .toEqual([
        {
          path: 'C:/logs/a.txt',
          name: 'a.txt',
          is_dir: false,
        },
        {
          path: 'D:/logs/b.txt',
          name: 'b.txt',
          is_dir: false,
        },
      ]);
    expect(first).toHaveLength(1);
  });

  it('rejects overlapping folder and child references to avoid moving a child twice', () => {
    const folder = entry('C:/Logs', true);
    const child = entry('C:/Logs/sub/a.txt');
    expect(addShelfEntries([], [folder, child])).toHaveLength(1);
    expect(addShelfEntries([], [child, folder])).toHaveLength(1);
  });

  it('skips same directory, virtual destination and destination inside staged folders', () => {
    const item = entry('C:/work/folder', true);
    expect(canTransferShelfItem(item, 'C:/work')).toBe(false);
    expect(canTransferShelfItem(item, 'C:/work/folder/target')).toBe(false);
    expect(canTransferShelfItem(item, 'sfm://locations')).toBe(false);
    expect(canTransferShelfItem(item, 'D:/archive')).toBe(true);
    expect(isShelfPath('relative')).toBe(false);
    expect(isShelfPath('//wsl.localhost')).toBe(false);
  });

  it('clears only an exact completed source pair and retains partial, cancelled, or skipped items', () => {
    const item = entry('C:/work/folder', true);
    const completed = {
      success: true,
      copied_paths: [{
        from: item.path,
        to: 'D:/folder',
      }],
      failed_count: 0,
      skipped_count: 0,
    };
    expect(shelfItemCompleted(item, 'copy', completed)).toBe(true);
    expect(shelfItemCompleted(item, 'copy', {
      ...completed,
      failed_count: 1,
    })).toBe(false);
    expect(shelfItemCompleted(item, 'copy', {
      ...completed,
      skipped_count: 1,
    })).toBe(false);
    expect(shelfItemCompleted(item, 'copy', {
      ...completed,
      cancelled: true,
    })).toBe(false);
    expect(shelfItemCompleted(item, 'copy', {
      success: true,
      copied_count: 1,
    })).toBe(false);
    expect(shelfItemCompleted(item, 'move', completed)).toBe(false);
    expect(shelfItemCompleted(item, 'move', {
      success: true,
      moved_paths: completed.copied_paths,
    })).toBe(true);
  });
});
