// SPDX-License-Identifier: GPL-3.0-or-later
import type { NavigatorFolderLayoutName } from '@/types/user-settings';
import { normalizeNavigatorViewSize } from '@/modules/navigator/utils/resolve-navigator-folder-settings';

export function getViewEngine(mode: NavigatorFolderLayoutName | undefined): 'list' | 'grid' {
  return mode === 'grid' || mode === 'cards' || mode === 'photos' ? 'grid' : 'list';
}

export function getViewMetrics(mode: NavigatorFolderLayoutName | undefined, sizePct = 100, comfortable = false) {
  const scale = normalizeNavigatorViewSize(sizePct) / 100;
  const compact = mode === 'compact-list' || mode === 'columns';
  const listHeight = compact ? 24 : comfortable ? 42 : 28;
  const dirHeight = mode === 'cards' ? 80 : mode === 'photos' ? 62 : 52;
  const fileHeight = mode === 'cards' ? 80 : mode === 'photos' ? 218 : 120;
  const minWidth = mode === 'cards' ? 236 : mode === 'photos' ? 200 : 170;

  return {
    listHeight: Math.max(compact ? 20 : 24, Math.round(listHeight * scale)),
    listDescriptionHeight: Math.max(36, Math.round((compact ? 38 : comfortable ? 56 : 44) * scale)),
    dirHeight: Math.max(35, Math.round(dirHeight * scale)),
    fileHeight: Math.max(55, Math.round(fileHeight * scale)),
    minWidth: Math.max(100, Math.round(minWidth * scale)),
    iconSize: Math.max(12, Math.round((compact ? 16 : 18) * scale)),
  };
}
