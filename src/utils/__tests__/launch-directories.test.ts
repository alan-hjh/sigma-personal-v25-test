// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it, vi } from 'vitest';
import type { DirEntry } from '@/types/dir-entry';
import {
  getLaunchDirectoryCandidates,
  resolveLaunchTargetsFromArgs,
  resolvePathLaunchTarget,
  type LaunchContext,
} from '@/utils/launch-directories';
import { LOCATIONS_VIRTUAL_PATH } from '@/utils/virtual-locations';

function createDirEntry(path: string, overrides?: Partial<DirEntry>): DirEntry {
  return {
    name: path.split(/[\\/]/).pop() ?? path,
    ext: null,
    path,
    size: 0,
    item_count: null,
    modified_time: 0,
    accessed_time: 0,
    created_time: 0,
    mime: null,
    is_file: false,
    is_dir: true,
    is_symlink: false,
    is_hidden: false,
    ...overrides,
  };
}

describe('launch-directories', () => {
  function createLaunchContext(overrides?: Partial<LaunchContext>): LaunchContext {
    return {
      args: ['C:/Apps/Sigma File Manager.exe'],
      cwd: null,
      executableDir: 'C:/Apps',
      hadAbsorbedShellPaths: false,
      hadDelegatedShellPaths: false,
      ...overrides,
    };
  }

  describe('personal folder verb', () => {
    function context(...args: string[]) {
      return createLaunchContext({ args: ['C:/Apps/Sigma.exe', '--personal-folder', ...args] });
    }

    it.each([
      ['D:\\中文 资料\\A & B', 'D:/中文 资料/A & B'],
      ['D:\\中文 资料\\', 'D:/中文 资料'],
      ['D:\\', 'D:/'],
      ['\\\\server\\share\\中文 资料', '//server/share/中文 资料'],
      ['\\\\server\\share\\', '//server/share'],
    ])('opens only a verified ordinary directory: %s', async (input, expected) => {
      const getDirEntry = vi.fn(async () => createDirEntry(expected));
      expect(getLaunchDirectoryCandidates(context(input))).toEqual([expected]);
      await expect(resolveLaunchTargetsFromArgs(context(input), getDirEntry)).resolves.toEqual([{
        directoryPath: expected,
        focusPath: null,
      }]);
      expect(getDirEntry).toHaveBeenCalledExactlyOnceWith(expected);
    });

    it.each([
      'shell:RecycleBinFolder', '::{20d04fe0-3aea-1069-a2d8-08002b30309d}', 'D:relative', 'D:',
      '//?/D:/Demo', '//./pipe/Demo', '//server/pipe/Demo', '//server/IPC$', '//server',
      'D:/Demo/../Another', 'D:/A/./B', 'D:/NUL.txt', 'D:/A:stream', 'D:/bad"quote', 'D://',
    ])('refuses nonordinary path without metadata access: %s', async (input) => {
      const getDirEntry = vi.fn(async () => createDirEntry(input));
      await expect(resolveLaunchTargetsFromArgs(context(input), getDirEntry)).resolves.toEqual([]);
      expect(getDirEntry).not.toHaveBeenCalled();
    });

    it('does not reveal files, directory links, inaccessible paths, or a different metadata path', async () => {
      for (const entry of [
        createDirEntry('D:/Demo', {
          is_dir: false,
          is_file: true,
        }),
        createDirEntry('D:/Demo', { is_symlink: true }),
        createDirEntry('D:/Demo', { link_type: 'junction' }),
        createDirEntry('D:/Other'),
        null,
      ]) {
        await expect(resolveLaunchTargetsFromArgs(context('D:/Demo'), async () => entry)).resolves.toEqual([]);
      }
    });

    it('rejects extra paths or misplaced flags even with absorbed shell context', async () => {
      const getDirEntry = vi.fn(async () => createDirEntry('D:/Demo'));
      const misplaced = createLaunchContext({
        args: ['sigma.exe', 'D:/Demo', '--personal-folder'],
        hadAbsorbedShellPaths: true,
      });

      for (const launch of [context('D:/Demo', 'E:/Other'), misplaced, context()]) {
        await expect(resolveLaunchTargetsFromArgs(launch, getDirEntry)).resolves.toEqual([]);
      }

      expect(getDirEntry).not.toHaveBeenCalled();
    });
  });

  it('filters out executable paths, flags, empty values, and duplicates', () => {
    expect(getLaunchDirectoryCandidates(createLaunchContext({
      args: [
        'C:/Apps/Sigma File Manager.exe',
        'C:/Users/aleks/Documents',
        '',
        '   ',
        '--sigma-autostart',
        'C:/Users/aleks/Documents',
        'C:/Users/aleks/Pictures',
      ],
    }))).toEqual([
      'C:/Users/aleks/Documents',
      'C:/Users/aleks/Pictures',
    ]);
  });

  it('deduplicates Windows paths without regard to case', () => {
    expect(getLaunchDirectoryCandidates(createLaunchContext({
      args: [
        'C:/Apps/Sigma File Manager.exe',
        'C:/Users/aleks/Documents',
        'c:/users/aleks/documents',
      ],
    }))).toEqual([
      'C:/Users/aleks/Documents',
    ]);
  });

  it('normalizes bare Windows drive roots from args', () => {
    expect(getLaunchDirectoryCandidates(createLaunchContext({
      args: [
        'C:/Apps/Sigma File Manager.exe',
        'C:',
      ],
    }))).toEqual([
      'C:/',
    ]);
  });

  it('normalizes quoted Windows drive roots from args', () => {
    expect(getLaunchDirectoryCandidates(createLaunchContext({
      args: [
        'C:/Apps/Sigma File Manager.exe',
        'C:"',
      ],
    }))).toEqual([
      'C:/',
    ]);
  });

  it('normalizes fully quoted paths from args', () => {
    expect(getLaunchDirectoryCandidates(createLaunchContext({
      args: [
        'C:/Apps/Sigma File Manager.exe',
        '"C:/Users/aleks/Documents"',
      ],
    }))).toEqual([
      'C:/Users/aleks/Documents',
    ]);
  });

  it('preserves apostrophes in path names', () => {
    expect(getLaunchDirectoryCandidates(createLaunchContext({
      args: [
        'C:/Apps/Sigma File Manager.exe',
        'C:/Users/O\'Connor/Documents',
      ],
    }))).toEqual([
      'C:/Users/O\'Connor/Documents',
    ]);
  });

  it('opens locations for absorbed shell launches without path arguments', () => {
    expect(getLaunchDirectoryCandidates(createLaunchContext({
      cwd: 'C:/Users/aleks/Documents',
      hadAbsorbedShellPaths: true,
    }))).toEqual([
      LOCATIONS_VIRTUAL_PATH,
    ]);
  });

  it('does not fall back to cwd during regular startup without absorbed shell paths', () => {
    expect(getLaunchDirectoryCandidates(createLaunchContext({
      cwd: 'C:/Users/aleks/Documents',
    }))).toEqual([]);
  });

  it('opens locations for absorbed shell launches regardless of cwd normalization', () => {
    expect(getLaunchDirectoryCandidates(createLaunchContext({
      cwd: 'C:\\Users\\aleks\\Documents',
      hadAbsorbedShellPaths: true,
    }))).toEqual([
      LOCATIONS_VIRTUAL_PATH,
    ]);
  });

  it('opens locations when cwd matches the executable directory during absorbed shell launch', () => {
    expect(getLaunchDirectoryCandidates(createLaunchContext({
      cwd: 'C:/Apps',
      hadAbsorbedShellPaths: true,
    }))).toEqual([
      LOCATIONS_VIRTUAL_PATH,
    ]);
  });

  it('opens locations for absorbed shell launches with Windows shell cwd paths', () => {
    expect(getLaunchDirectoryCandidates(createLaunchContext({
      cwd: 'C:/Windows/System32',
      executableDir: 'C:/Program Files/Sigma File Manager',
      hadAbsorbedShellPaths: true,
    }))).toEqual([
      LOCATIONS_VIRTUAL_PATH,
    ]);
  });

  it('keeps only resolved directory entries', async () => {
    const getDirEntry = vi.fn(async (path: string): Promise<DirEntry | null> => {
      if (path === 'C:/Users/aleks/Documents') {
        return createDirEntry(path);
      }

      if (path === 'C:/Users/aleks/file.txt') {
        return createDirEntry(path, {
          is_dir: false,
          is_file: true,
        });
      }

      return null;
    });

    await expect(resolveLaunchTargetsFromArgs(createLaunchContext({
      args: [
        'C:/Apps/Sigma File Manager.exe',
        'C:/Users/aleks/Documents',
        'C:/Users/aleks/file.txt',
        '--sigma-autostart',
        'C:/Users/aleks/missing',
      ],
    }), getDirEntry)).resolves.toEqual([
      {
        directoryPath: 'C:/Users/aleks/Documents',
        focusPath: null,
      },
      {
        directoryPath: 'C:/Users/aleks',
        focusPath: 'C:/Users/aleks/file.txt',
      },
    ]);
  });

  it('resolves directory paths from dir entry metadata', async () => {
    const getDirEntry = vi.fn(async () => createDirEntry('D:/Resolved/Documents'));

    await expect(resolvePathLaunchTarget('C:/Users/aleks/Documents', getDirEntry))
      .resolves.toEqual({
        directoryPath: 'D:/Resolved/Documents',
        focusPath: null,
      });
  });

  it('returns null when dir entry lookup fails', async () => {
    const getDirEntry = vi.fn(async () => null);

    await expect(resolvePathLaunchTarget('C:/Users/aleks/missing', getDirEntry))
      .resolves.toBeNull();
  });
});
