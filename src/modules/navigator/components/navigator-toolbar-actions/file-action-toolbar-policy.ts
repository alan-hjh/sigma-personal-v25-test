// SPDX-License-Identifier: GPL-3.0-or-later

import type { DirEntry } from '@/types/dir-entry';
import type { ContextMenuAction } from '../file-browser/types';
import { isContextMenuActionVisible } from '../file-browser/utils/context-menu-action-visibility';
import { isVirtualDirectoryPath } from '@/utils/virtual-path-constants';

export const PRIMARY_FILE_ACTIONS = ['cut', 'copy', 'paste', 'rename', 'share', 'delete'] as const;
export type PrimaryFileAction = typeof PRIMARY_FILE_ACTIONS[number];
export type ToolbarFileAction = Exclude<PrimaryFileAction, 'paste'> | 'copy-path' | 'properties' | 'quick-view';

export interface ToolbarActionContext {
  selection: DirEntry[];
  directoryPath: string;
  platform: string | null;
  canPaste: boolean;
}

export function hasRealToolbarDirectory(path: string): boolean {
  return Boolean(path && !isVirtualDirectoryPath(path));
}

export function canRunToolbarAction(action: ToolbarFileAction | 'paste', context: ToolbarActionContext): boolean {
  if (action === 'paste') return context.canPaste && hasRealToolbarDirectory(context.directoryPath);
  return isContextMenuActionVisible(action as ContextMenuAction, context.selection, { platform: context.platform });
}

// Reserve creation, MD5, shelf, sorting/filter/layout and the Tools affordance. File actions that
// do not fit must be available in the menu, never clipped. At extreme widths
// the remaining fixed controls can wrap within the same logical toolbar.
export function getToolbarOverflow(width: number): {
  visible: PrimaryFileAction[];
  overflow: PrimaryFileAction[];
  inlineSecondary: boolean;
} {
  const safeWidth = Number.isFinite(width) ? Math.max(0, width) : 0;
  const count = Math.max(0, Math.min(PRIMARY_FILE_ACTIONS.length, Math.floor((safeWidth - 490) / 34)));
  return {
    visible: PRIMARY_FILE_ACTIONS.slice(0, count),
    overflow: PRIMARY_FILE_ACTIONS.slice(count),
    inlineSecondary: safeWidth >= 820,
  };
}
