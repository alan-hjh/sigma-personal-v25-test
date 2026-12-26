// SPDX-License-Identifier: GPL-3.0-or-later
import type { DirEntry } from '@/types/dir-entry';
import normalizePath, { canonicalizePath, getParentPath } from '@/utils/normalize-path';
import { arePathsEquivalent } from '@/utils/file-operation-paths';
import { isVirtualDirectoryPath } from '@/utils/virtual-path-constants';
import { getPlatformInfo, isPlatformInfoInitialized } from '@/utils/platform-info';

export const MANUAL_DIRECTORY_SIZE_LIMIT = 10_000;

function ordinaryPath(value: string, allowRoot: boolean): boolean {
  if (!value || isVirtualDirectoryPath(value)) return false;
  const path = normalizePath(value);
  const unc = path.startsWith('//') && !path.startsWith('///');
  const drive = /^[A-Za-z]:\//.test(path) || (allowRoot && /^[A-Za-z]:$/.test(path));
  const unix = path.startsWith('/') && !path.startsWith('//');
  if (!unc && !drive && !unix) return false;
  if (isPlatformInfoInitialized() && getPlatformInfo().isWindows && unix) return false;
  const canonical = canonicalizePath(path);
  const tail = canonical.slice(drive ? 3 : unc ? 2 : 1);
  const parts = tail ? tail.split('/') : [];
  if (unc && (parts.length < (allowRoot ? 2 : 3) || /^(?:pipe|ipc\$|mailslot)$/i.test(parts[1]))) return false;
  if (!unc && !parts.length && !allowRoot) return false;
  return parts.every(part => Boolean(part) && part !== '.' && part !== '..' && !/[\p{Cc}]/u.test(part)
    && (!(drive || unc) || (!/[<>:"|?*]/.test(part) && !/[. ]$/.test(part)
      && !/^(?:con|prn|aux|nul|conin\$|conout\$|clock\$|(?:com|lpt)[1-9¹²³])$/i.test(part.split('.')[0].trimEnd()))));
}

export function isOrdinaryFolderSizePath(path: string): boolean {
  return ordinaryPath(path, false);
}

export function canUseFolderSizeAction(entry: DirEntry): boolean {
  return entry.is_dir && !entry.is_file && !entry.is_symlink && !entry.link_type && !entry.drive_metadata
    && isOrdinaryFolderSizePath(entry.path);
}

export function eligibleDirectorySizeEntries(directoryPath: string, directoryEntries: readonly DirEntry[]): {
  entries: DirEntry[];
  reason: 'invalid' | 'empty' | 'limit' | null;
  skipped: number;
} {
  if (!ordinaryPath(directoryPath, true) || directoryEntries.some(entry => !arePathsEquivalent(getParentPath(entry.path) ?? '', directoryPath))) {
    return {
      entries: [],
      reason: 'invalid',
      skipped: 0,
    };
  }

  const seen = new Set<string>();
  const entries: DirEntry[] = [];
  let skipped = 0;

  for (const entry of directoryEntries) {
    if (!entry.is_dir) continue;

    if (!canUseFolderSizeAction(entry) || seen.has(entry.path)) {
      skipped++;
      continue;
    }

    seen.add(entry.path);
    entries.push(entry);
  }

  if (entries.length > MANUAL_DIRECTORY_SIZE_LIMIT) return {
    entries: [],
    reason: 'limit',
    skipped,
  };
  return {
    entries,
    reason: entries.length ? null : 'empty',
    skipped,
  };
}
