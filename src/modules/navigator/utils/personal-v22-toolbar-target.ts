// SPDX-License-Identifier: GPL-3.0-or-later
import type { InjectionKey, Ref } from 'vue';
import type { DirContents } from '@/types/dir-entry';
import { arePathsEquivalent } from '@/utils/file-operation-paths';
import { isVirtualDirectoryPath } from '@/utils/virtual-path-constants';

export function loadedToolbarDirectory(input: {
  path: string;
  contents: DirContents | null;
  external: boolean;
  search: boolean;
  loading: boolean;
  error: unknown;
}): string {
  const { path, contents, external, search, loading, error } = input;
  if (!path || external || search || isVirtualDirectoryPath(path) || loading || error || !contents
    || !arePathsEquivalent(contents.path, path)) return '';
  return path;
}

export function focusedToolbarPane<T>(searchOpen: boolean, activeSearchSelection: boolean, navigatorPane: () => T | undefined, searchPane: () => T | undefined): T | undefined {
  return searchOpen ? (activeSearchSelection ? searchPane() : undefined) : navigatorPane();
}

// The target belongs to this Navigator instance, not to a global CSS selector.
export const navigatorNavigationTargetKey: InjectionKey<Ref<HTMLElement | null>> = Symbol('navigatorNavigationTarget');

// The same mounted Navigator owns the active pane's row-three filter target.
export const navigatorFilterTargetKey: InjectionKey<Ref<HTMLElement | null>> = Symbol('navigatorFilterTarget');
