// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { Tab } from '@/types/workspaces';
import type { DriveInfo } from '@/types/drive-info';
import { getActiveLocalTabTerminalPath } from './tab-terminal-path';
const left = {
  id: 'left',
  type: 'directory',
  path: 'C:/demo',
} as Tab;
const right = {
  id: 'right',
  type: 'directory',
  path: 'D:/中文 & a\'b',
} as Tab;
describe('tab terminal target', () => {
  it('targets selected pane in split view', () => {
    expect(getActiveLocalTabTerminalPath(true, right, [left, right], true, [])).toBe(right.path);
    expect(getActiveLocalTabTerminalPath(true, left, [left, right], true, [])).toBe(left.path);
  });
  it('rejects inactive tabs, searches, nonlocal, nonordinary paths and wrong group', () => {
    expect(getActiveLocalTabTerminalPath(false, right, [left, right], true, [])).toBeNull();
    expect(getActiveLocalTabTerminalPath(true, right, [left], true, [])).toBeNull();
    expect(getActiveLocalTabTerminalPath(true, {
      ...right,
      type: 'search',
    }, [right], true, [])).toBeNull();

    for (const path of ['//server/share', 'D:relative', '//?/D:/A', 'virtual://x', '/usr/share']) {
      const tab = {
        ...right,
        path,
      };
      expect(getActiveLocalTabTerminalPath(true, tab, [tab], true, [])).toBeNull();
    }

    const network = {
      path: 'D:/',
      drive_type: 'Network',
    } as DriveInfo;
    expect(getActiveLocalTabTerminalPath(true, right, [left, right], true, [network])).toBeNull();
  });
});
