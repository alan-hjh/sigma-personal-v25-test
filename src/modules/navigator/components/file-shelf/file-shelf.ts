// SPDX-License-Identifier: GPL-3.0-or-later
import type { DirEntry } from '@/types/dir-entry';
import type { FileOperationResult } from '@/stores/runtime/clipboard';
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { normalizePathForComparison, arePathsEquivalent, getParentPath } from '@/utils/file-operation-paths';
import { isSameOrDescendantPath, isUnixFilesystemRoot, isWindowsDriveRootPath, isUncShareRootPath } from '@/utils/normalize-path';
import { isVirtualDirectoryPath } from '@/utils/virtual-path-constants';

export type ShelfItem = Pick<DirEntry, 'path' | 'name' | 'is_dir'>;

export function isShelfPath(path: string): boolean {
  return (/^(?:[a-z]:[/\\]|\/|\\\\)/i.test(path))
    && !isVirtualDirectoryPath(path);
}

export function addShelfEntries(items: ShelfItem[], entries: DirEntry[]): ShelfItem[] {
  const next = [...items];

  for (const entry of entries) {
    if (!isShelfPath(entry.path) || entry.drive_metadata
      || isUnixFilesystemRoot(entry.path) || isWindowsDriveRootPath(entry.path)
      || isUncShareRootPath(entry.path) || !(entry.is_file || entry.is_dir)) continue;
    const path = normalizePathForComparison(entry.path);

    if (!next.some(item => arePathsEquivalent(item.path, entry.path)
      || (item.is_dir && isSameOrDescendantPath(path, normalizePathForComparison(item.path)))
      || (entry.is_dir && isSameOrDescendantPath(normalizePathForComparison(item.path), path)))) {
      next.push({
        path: entry.path,
        name: entry.name,
        is_dir: entry.is_dir,
      });
    }
  }

  return next;
}

export function canTransferShelfItem(item: ShelfItem, destination: string): boolean {
  return isShelfPath(destination)
    && !arePathsEquivalent(getParentPath(item.path), destination)
    && !(item.is_dir && isSameOrDescendantPath(normalizePathForComparison(destination), normalizePathForComparison(item.path)));
}

export function shelfItemCompleted(item: ShelfItem, kind: 'copy' | 'move', result: FileOperationResult): boolean {
  // A recursive folder transfer may return a pair even when descendants failed.
  // Use one request per source; require a complete, clean result as well as the pair.
  const pairs = kind === 'copy' ? result.copied_paths : result.moved_paths;
  return result.success && !result.cancelled
    && (result.failed_count ?? 0) === 0 && (result.skipped_count ?? 0) === 0
    && Boolean(pairs?.some(pair => arePathsEquivalent(pair.from, item.path)));
}

export const useFileShelfStore = defineStore('personal-file-shelf', () => {
  const items = ref<ShelfItem[]>([]);
  const busy = ref(false);

  function add(entries: DirEntry[]) {
    if (!busy.value) items.value = addShelfEntries(items.value, entries);
  }

  function remove(path: string) {
    items.value = items.value.filter(item => !arePathsEquivalent(item.path, path));
  }

  function clear() {
    if (!busy.value) items.value = [];
  }

  return {
    items,
    busy,
    add,
    remove,
    clear,
  };
});
