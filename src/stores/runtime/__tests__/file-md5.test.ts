// SPDX-License-Identifier: GPL-3.0-or-later
import {
  beforeEach, describe, expect, it, vi,
} from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { DirEntry } from '@/types/dir-entry';
import { canCalculateMd5, canCalculateDirectoryMd5, directoryMd5Files, useFileMd5Store } from '../file-md5';

const { invoke, set } = vi.hoisted(() => ({
  invoke: vi.fn(),
  set: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@/stores/storage/user-settings', () => ({ useUserSettingsStore: () => ({ set }) }));

function entry(name: string, patch: Partial<DirEntry> = {}): DirEntry {
  return {
    name,
    path: `Y:/Demo/firmware/Sample_Model/${name}`,
    ext: 'txt',
    size: 3,
    item_count: null,
    modified_time: 1766500000123,
    created_time: 1766400000456,
    accessed_time: 789,
    mime: null,
    is_file: true,
    is_dir: false,
    is_symlink: false,
    is_hidden: false,
    link_type: null,
    hard_link_count: null,
    ...patch,
  };
}

const result = {
  digest: '900150983cd24fb0d6963f7d28e17f72',
  snapshot: {
    // Deliberately beyond JS MAX_SAFE_INTEGER. Never parse raw native identity/time.
    identity: 'win128:18446744073709551610:00112233445566778899aabbccddeeff',
    address: '//server/share/file.txt',
    version: '134105600001234567:134106600001234567:32',
    changeToken: '134106600001234569',
    size: '3',
    modifiedTimeMs: '1766500000123',
    createdTimeMs: '1766400000456',
  },
};

describe('manual file MD5', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    invoke.mockReset();
    set.mockReset();
    set.mockResolvedValue(undefined);
  });

  it('accepts ordinary drive and UNC paths; rejects links/devices/ADS/unsafe namespace and mixed/oversized selection', async () => {
    const store = useFileMd5Store();
    const ordinary = entry('a.txt');
    const unc = entry('a.txt', { path: '//server/share/a.txt' });
    expect(canCalculateMd5([ordinary, unc])).toBe(true);
    for (const bad of [
      entry('folder', {
        is_dir: true,
        is_file: false,
      }),
      entry('shortcut.lnk'), entry('hard', { hard_link_count: 2 }), entry('link', { is_symlink: true }),
      ...['//?/GLOBALROOT/Device/HarddiskVolume1/a.txt', '//./PhysicalDrive0', '//server/share',
        'Y:', 'Y:/', 'Y:/a.txt:stream', 'Y:/NUL.txt', 'Y:/dir/../file', 'relative.txt'].map(path => entry('bad', { path })),
    ]) expect(canCalculateMd5([bad])).toBe(false);
    expect(canCalculateMd5(Array.from({ length: 129 }, (_, i) => entry(`${i}.txt`)))).toBe(false);
    await store.calculate([ordinary, entry('folder', {
      is_dir: true,
      is_file: false,
    })]);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('regression: raw selected row null hard-link count -> actual visible row merge count 1 does not invalidate success', async () => {
    const file = entry('firmware.bin');
    const displayRow = {
      ...file,
      hard_link_count: 1,
    };
    const store = useFileMd5Store();
    invoke.mockResolvedValueOnce(JSON.parse(JSON.stringify(result))).mockResolvedValueOnce(true).mockResolvedValueOnce(true);
    expect(store.stateFor(displayRow)).toBeUndefined();
    const pending = store.calculate([file]);
    await pending;
    expect(set).toHaveBeenCalledWith('navigator.listColumnVisibility.md5', true);
    expect(store.stateFor(displayRow)?.status).toBe('done');
    expect(await store.validatedHash(displayRow)).toBe(result.digest);
    expect(invoke.mock.calls.map(([command]) => command)).toEqual([
      'calculate_file_md5', 'validate_file_md5_snapshot', 'validate_file_md5_snapshot',
    ]);
    expect(invoke.mock.calls[1][1].snapshot).toEqual(result.snapshot);
  });

  it('regression: native path/permission failure remains error for enriched display rows, not falsely changed', async () => {
    const file = entry('firmware.bin');
    const store = useFileMd5Store();
    invoke.mockRejectedValueOnce('Mapped, remote or unknown drives are not supported.');
    await store.calculate([file]);
    expect(store.stateFor({
      ...file,
      hard_link_count: 1,
    })).toEqual({
      status: 'error',
      error: 'Mapped, remote or unknown drives are not supported.',
    });
    expect(store.stateFor({
      ...file,
      hard_link_count: 2,
      link_type: 'hardlink',
    })?.status).toBe('error');
  });

  it('calculates only distinct selection, accepts matching Unix ms metadata strings, distinguishes malformed native results from true changes', async () => {
    const first = entry('first.txt');
    const second = entry('second.txt');
    const third = entry('third.txt');
    invoke.mockResolvedValueOnce(result).mockResolvedValueOnce(true)
      .mockResolvedValueOnce({
        ...result,
        snapshot: {
          ...result.snapshot,
          modifiedTimeMs: '1766500000124',
        },
      })
      .mockResolvedValueOnce({
        ...result,
        snapshot: {
          ...result.snapshot,
          size: 3,
        },
      });
    const store = useFileMd5Store();
    await store.calculate([first, first, second, third]);
    expect(invoke.mock.calls.filter(([name]) => name === 'calculate_file_md5').map(call => call[1].path))
      .toEqual([first.path, second.path, third.path]);
    expect(store.stateFor(first)?.status).toBe('done');
    expect(store.stateFor(second)?.status).toBe('stale');
    expect(store.stateFor(third)?.status).toBe('error');
    expect(store.stateFor(entry('unselected'))).toBeUndefined();
  });

  it('never publishes before identity verification and fails honestly if remote verification is unavailable', async () => {
    const store = useFileMd5Store();
    const file = entry('first.txt');
    invoke.mockResolvedValueOnce(result).mockRejectedValueOnce('Server does not report stable file identity.');
    await store.calculate([file]);
    expect(store.stateFor(file)).toEqual({
      status: 'unverifiable',
      error: 'Server does not report stable file identity.',
    });
    expect(await store.validatedHash(file)).toBeNull();
  });

  it('native identity/version check detects same-size/same-Unix-ms change on refresh and before copy', async () => {
    const store = useFileMd5Store();
    const file = entry('first.txt');
    invoke.mockResolvedValueOnce(result).mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await store.calculate([file]);
    expect(store.stateFor({
      ...file,
      modified_time: file.modified_time + 1,
    })?.status).toBe('stale');
    expect(await store.verifyForDisplay({
      ...file,
      hard_link_count: 1,
    })).toBe(result.digest);
    // No metadata/hash reads for unrelated files; native returns false for replaced/changed handle.
    await store.verifyListedSnapshots([entry('unrelated'), { ...file }], () => false);
    expect(store.stateFor(file)?.status).toBe('stale');
    expect(await store.validatedHash(file)).toBeNull();
    expect(invoke.mock.calls.length).toBe(4);
  });

  it('keeps case-sensitive file names and mapped/UNC alias snapshots separate', async () => {
    const store = useFileMd5Store();
    const upper = entry('A.txt');
    const lower = entry('a.txt');
    const alias = entry('A.txt', { path: '//server/share/A.txt' });
    invoke.mockResolvedValueOnce(result).mockResolvedValueOnce(true)
      .mockResolvedValueOnce({
        ...result,
        digest: 'd41d8cd98f00b204e9800998ecf8427e',
      }).mockResolvedValueOnce(true);
    await store.calculate([upper, lower]);
    const u = store.stateFor(upper);
    const l = store.stateFor(lower);
    expect(u?.status === 'done' && u.result.digest).toBe(result.digest);
    expect(l?.status === 'done' && l.result.digest).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(store.stateFor(alias)).toBeUndefined();
  });

  it('explicit all-directory operation uses unfiltered immediate files only, rejects mixed/virtual/over-limit snapshots', async () => {
    const root = 'Y:/Demo/firmware/Sample_Model';
    const first = entry('first.txt');
    const hidden = entry('hidden.txt', { is_hidden: true });
    const folder = entry('subfolder', {
      is_file: false,
      is_dir: true,
    });
    const nested = entry('nested.txt', { path: `${root}/subfolder/nested.txt` });
    expect(directoryMd5Files(root, [first, folder, hidden])).toEqual([first, hidden]);
    expect(directoryMd5Files(root, [first, nested])).toBeNull();
    expect(canCalculateDirectoryMd5('', [first])).toBe(false);
    expect(directoryMd5Files('C:', [entry('root.txt', { path: 'C:/root.txt' })])?.length).toBe(1);
    expect(canCalculateDirectoryMd5(root, Array.from({ length: 513 }, (_, i) => entry(`${i}.txt`)))).toBe(false);
    const store = useFileMd5Store();
    invoke.mockImplementation((command: string) => Promise.resolve(command === 'calculate_file_md5' ? result : true));
    await store.calculateDirectory(root, [first, folder, hidden]);
    expect(invoke.mock.calls.filter(([name]) => name === 'calculate_file_md5').map(call => call[1].path))
      .toEqual([first.path, hidden.path]);
    expect(store.stateFor(folder)).toBeUndefined();
    expect(store.stateFor(nested)).toBeUndefined();
    expect(store.progress).toEqual({
      complete: 2,
      total: 2,
    });
  });

  it('cancels running and pending files, does not relabel enriched status or start another batch', async () => {
    const first = entry('first.txt');
    const second = entry('second.txt');

    let complete: (value: unknown) => void = () => {};

    invoke.mockImplementation((command: string) => command === 'calculate_file_md5'
      ? new Promise((resolve) => { complete = resolve; })
      : Promise.resolve(undefined));
    const store = useFileMd5Store();
    const pending = store.calculate([first, second]);
    await vi.waitFor(() => expect(store.stateFor(first)?.status).toBe('running'));
    expect(store.stateFor({
      ...first,
      hard_link_count: 1,
    })?.status).toBe('running');
    expect(store.stateFor({
      ...second,
      hard_link_count: 1,
    })?.status).toBe('pending');
    await store.calculate([entry('third.txt')]);
    await store.cancel();
    complete(result);
    await pending;
    expect(store.stateFor(first)?.status).toBe('cancelled');
    expect(store.stateFor(second)?.status).toBe('cancelled');
    expect(invoke.mock.calls.map(call => call[0])).toEqual(['calculate_file_md5', 'cancel_file_md5']);
    expect(store.busy).toBe(false);
  });
});
