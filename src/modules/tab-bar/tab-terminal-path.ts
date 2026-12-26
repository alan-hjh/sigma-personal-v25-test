// SPDX-License-Identifier: GPL-3.0-or-later
import type { Tab } from '@/types/workspaces';
import type { DriveInfo } from '@/types/drive-info';

export function getActiveLocalTabTerminalPath(
  active: boolean,
  current: Tab | null,
  group: readonly Tab[],
  windows: boolean,
  drives: readonly DriveInfo[],
): string | null {
  if (!active || !windows || current?.type !== 'directory' || !group.some(tab => tab.id === current.id)) return null;
  const p = current.path.replace(/\\/g, '/');
  if (!/^[a-z]:\//i.test(p) || /[\u0000-\u001f]/u.test(p)) return null;
  const drive = drives.find(item => item.path.slice(0, 2).toLowerCase() === p.slice(0, 2).toLowerCase());
  if (drive && ['network', 'wsl', 'remote'].includes(drive.drive_type.toLowerCase())) return null;
  return current.path;
}
