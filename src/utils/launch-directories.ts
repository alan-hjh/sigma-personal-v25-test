// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import type { DirEntry } from '@/types/dir-entry';
import normalizePath, {
  canonicalizePath,
  getParentDirectory,
  isWindowsDriveRootPath,
} from '@/utils/normalize-path';
import { LOCATIONS_VIRTUAL_PATH } from '@/utils/virtual-locations';

const PERSONAL_FOLDER_CLI_FLAG = '--personal-folder';

export interface LaunchContext {
  args: string[];
  cwd: string | null;
  executableDir: string | null;
  hadAbsorbedShellPaths: boolean;
  hadDelegatedShellPaths: boolean;
}

export interface LaunchTarget {
  directoryPath: string;
  focusPath: string | null;
}

function getPathDedupeKey(path: string): string {
  return /^[A-Za-z]:/.test(path) ? path.toLowerCase() : path;
}

function trimLaunchPathQuotes(path: string): string {
  const trimmedPath = path.trim();

  if (
    trimmedPath.length >= 2
    && ((trimmedPath.startsWith('"') && trimmedPath.endsWith('"'))
      || (trimmedPath.startsWith('\'') && trimmedPath.endsWith('\'')))
  ) {
    return trimmedPath.slice(1, -1).trim();
  }

  if (trimmedPath.startsWith('"')) {
    return trimmedPath.slice(1);
  }

  if (trimmedPath.endsWith('"')) {
    return trimmedPath.slice(0, -1);
  }

  return trimmedPath;
}

function normalizeLaunchPathCandidate(path: string): string {
  const withoutQuotes = trimLaunchPathQuotes(path);
  const normalizedPath = normalizePath(withoutQuotes);

  if (isWindowsDriveRootPath(normalizedPath)) {
    return `${canonicalizePath(normalizedPath)}/`;
  }

  return normalizedPath;
}

function isPersonalFolderLaunch(context: LaunchContext): boolean {
  return context.args.slice(1).includes(PERSONAL_FOLDER_CLI_FLAG);
}

function personalFolderCandidate(rawPath: string): string | null {
  // The native entry point already strips shell quoting and validates lexical
  // paths. Recheck the narrowed frontend route before any metadata lookup.
  const path = rawPath.replace(/\\/g, '/');
  const drivePath = /^[A-Za-z]:\//.test(path);
  const unc = path.startsWith('//') && !path.startsWith('///');
  if (!drivePath && !unc) return null;
  const candidate = drivePath && path.length === 3 ? path : path.replace(/\/+$/, '');
  if (drivePath && candidate.length < 3) return null;
  const tail = candidate.slice(drivePath ? 3 : 2);
  const parts = tail ? tail.split('/') : [];
  if (unc && (parts.length < 2 || /^(?:pipe|ipc\$|mailslot)$/i.test(parts[1]))) return null;

  function invalidName(part: string): boolean {
    return !part || part === '.' || part === '..'
      || /[. ]$/.test(part) || /[<>:"|?*\p{Cc}]/u.test(part)
      || /^(?:con|prn|aux|nul|conin\$|conout\$|clock\$|(?:com|lpt)[1-9¹²³])$/i.test(part.split('.')[0].trimEnd());
  }

  return parts.some(invalidName) ? null : candidate;
}

export function getLaunchDirectoryCandidates(context: LaunchContext): string[] {
  if (isPersonalFolderLaunch(context)) {
    const candidate = context.args.length === 3 && context.args[1] === PERSONAL_FOLDER_CLI_FLAG
      ? personalFolderCandidate(context.args[2])
      : null;
    return candidate ? [candidate] : [];
  }

  const candidates: string[] = [];
  const seenPaths = new Set<string>();

  for (const arg of context.args.slice(1)) {
    const candidatePath = normalizeLaunchPathCandidate(arg);

    if (!candidatePath || candidatePath.startsWith('-')) {
      continue;
    }

    const dedupeKey = getPathDedupeKey(candidatePath);

    if (seenPaths.has(dedupeKey)) {
      continue;
    }

    seenPaths.add(dedupeKey);
    candidates.push(candidatePath);
  }

  if (candidates.length === 0 && context.hadAbsorbedShellPaths) {
    candidates.push(LOCATIONS_VIRTUAL_PATH);
  }

  return candidates;
}

export function hasLaunchDirectoryCandidates(context: LaunchContext | undefined): boolean {
  return context !== undefined && getLaunchDirectoryCandidates(context).length > 0;
}

export async function resolvePathLaunchTarget(
  rawPath: string,
  getDirEntry: (path: string) => Promise<DirEntry | null>,
): Promise<LaunchTarget | null> {
  const dirEntry = await getDirEntry(rawPath);

  if (!dirEntry) {
    return null;
  }

  const resolvedPath = normalizePath(dirEntry.path);

  if (dirEntry.is_dir) {
    return {
      directoryPath: resolvedPath,
      focusPath: null,
    };
  }

  if (dirEntry.is_file) {
    return {
      directoryPath: getParentDirectory(resolvedPath),
      focusPath: resolvedPath,
    };
  }

  return null;
}

export async function resolveLaunchTargetsFromArgs(
  context: LaunchContext,
  getDirEntry: (path: string) => Promise<DirEntry | null>,
): Promise<LaunchTarget[]> {
  const launchTargets: LaunchTarget[] = [];
  const candidatePaths = getLaunchDirectoryCandidates(context);

  if (isPersonalFolderLaunch(context)) {
    const path = candidatePaths[0];
    if (!path) return [];
    const entry = await getDirEntry(path);
    // Unlike the generic launch, a private Directory verb never reveals a
    // file or resolves a shortcut, junction, or another virtual location.
    if (!entry?.is_dir || entry.is_file || entry.is_symlink || entry.link_type) return [];
    const entryPath = personalFolderCandidate(entry.path);
    if (entryPath !== path) return [];
    return [{
      directoryPath: path,
      focusPath: null,
    }];
  }

  for (const candidatePath of candidatePaths) {
    const launchTarget = await resolvePathLaunchTarget(candidatePath, getDirEntry);

    if (launchTarget) {
      launchTargets.push(launchTarget);
    }
  }

  return launchTargets;
}
