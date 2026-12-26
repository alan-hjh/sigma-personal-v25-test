// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { Tab } from '@/types/workspaces';
import { getDirectoryColumnsEnabled, setDirectoryColumnsEnabled } from '../directory-column-state';

describe('personal directory column state', () => {
  it('starts collapsed, and opening one tab does not open another', () => {
    const first = {} as Tab;
    const second = {} as Tab;
    expect(getDirectoryColumnsEnabled(first)).toBe(false);
    expect(getDirectoryColumnsEnabled(undefined)).toBe(false);
    setDirectoryColumnsEnabled(first, true);
    expect(getDirectoryColumnsEnabled(first)).toBe(true);
    expect(getDirectoryColumnsEnabled(second)).toBe(false);
    setDirectoryColumnsEnabled(first, false);
    expect(getDirectoryColumnsEnabled(first)).toBe(false);
  });
});
