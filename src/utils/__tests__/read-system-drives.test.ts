// SPDX-License-Identifier: GPL-3.0-or-later
import {
  beforeEach, describe, expect, it, vi,
} from 'vitest';

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));

import { readSystemDrives } from '../read-system-drives';

describe('in-flight native drive enumeration', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it('coalesces simultaneous sidebar, locations and tree reads but not a later refresh', async () => {
    invokeMock.mockResolvedValueOnce([]).mockResolvedValueOnce([{ path: 'X:/' }]);
    const first = readSystemDrives();
    expect(readSystemDrives()).toBe(first);
    expect(readSystemDrives()).toBe(first);
    expect(await first).toEqual([]);
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(await readSystemDrives()).toEqual([{ path: 'X:/' }]);
    expect(invokeMock).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failed enumeration', async () => {
    invokeMock.mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce([]);
    await expect(readSystemDrives()).rejects.toThrow('unavailable');
    expect(await readSystemDrives()).toEqual([]);
    expect(invokeMock).toHaveBeenCalledTimes(2);
  });
});
