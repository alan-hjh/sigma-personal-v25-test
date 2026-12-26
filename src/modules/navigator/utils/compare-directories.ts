// SPDX-License-Identifier: GPL-3.0-or-later
import type { DirEntry } from '@/types/dir-entry';

export type Difference = 'left-only' | 'right-only' | 'metadata-different' | 'metadata-same' | 'not-verified';
export type ComparisonRow = {
  name: string;
  status: Difference;
  left?: DirEntry;
  right?: DirEntry;
};

function classify(left?: DirEntry, right?: DirEntry): Difference {
  if (!left) return 'right-only';
  if (!right) return 'left-only';

  if (left.is_dir !== right.is_dir || left.is_file !== right.is_file
    || left.is_symlink !== right.is_symlink || left.link_type !== right.link_type) {
    return 'metadata-different';
  }

  if (left.modified_time !== right.modified_time || (left.is_file && left.size !== right.size)) {
    return 'metadata-different';
  }

  // Directories are not read recursively. Do not imply files reachable via links are equal.
  if (!left.is_file || left.is_symlink || left.link_type || !left.modified_time) {
    return 'not-verified';
  }

  return 'metadata-same';
}

/** Name matching is deliberately case-sensitive, even on Windows (case-sensitive directories exist). */
export function compareDirectories(left: DirEntry[], right: DirEntry[]): ComparisonRow[] {
  const leftByName = new Map(left.map(entry => [entry.name, entry]));
  const rightByName = new Map(right.map(entry => [entry.name, entry]));
  const names = new Set([...leftByName.keys(), ...rightByName.keys()]);

  return [...names].sort((a, b) => a.localeCompare(b)).map((name) => {
    const leftEntry = leftByName.get(name);
    const rightEntry = rightByName.get(name);
    return {
      name,
      status: classify(leftEntry, rightEntry),
      left: leftEntry,
      right: rightEntry,
    };
  });
}
