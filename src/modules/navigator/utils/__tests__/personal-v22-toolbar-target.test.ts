// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';
import type { DirContents } from '@/types/dir-entry';
import { LOCATIONS_VIRTUAL_PATH } from '@/utils/virtual-path-constants';
import { focusedToolbarPane, loadedToolbarDirectory } from '../personal-v22-toolbar-target';

describe('shared file operations must use current loaded pane', () => {
  const contents = {
    path: 'C:/sample',
    entries: [],
  } as unknown as DirContents;
  const base = {
    path: 'C:/sample',
    contents,
    external: false,
    search: false,
    loading: false,
    error: null,
  };
  it('refuses missing, stale, external, search, virtual and loading targets', () => {
    expect(loadedToolbarDirectory(base)).toBe('C:/sample');

    for (const change of [{ path: 'C:/other' }, { contents: null }, { external: true }, { search: true }, { loading: true }, { error: 'read failed' }, {
      path: LOCATIONS_VIRTUAL_PATH,
      contents: {
        ...contents,
        path: LOCATIONS_VIRTUAL_PATH,
      },
    }]) {
      expect(loadedToolbarDirectory({
        ...base,
        ...change,
      })).toBe('');
    }
  });
  it('never falls through to hidden normal pane during search', () => {
    const normal = vi.fn(() => 'active-folder');
    const search = vi.fn(() => 'active-search-result');
    expect(focusedToolbarPane(false, false, normal, search)).toBe('active-folder');
    normal.mockClear();
    expect(focusedToolbarPane(true, false, normal, search)).toBeUndefined();
    expect(focusedToolbarPane(true, true, normal, search)).toBe('active-search-result');
    expect(normal).not.toHaveBeenCalled();
    expect(focusedToolbarPane(true, true, normal, () => undefined)).toBeUndefined();
  });
});
