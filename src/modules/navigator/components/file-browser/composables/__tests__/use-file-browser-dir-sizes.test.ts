// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it, vi } from 'vitest';
import {
  computed, defineComponent, h, nextTick, reactive, ref,
} from 'vue';
import { mount } from '@vue/test-utils';
import type { DirContents, DirEntry } from '@/types/dir-entry';
import { getPrioritizedDirSizeEntries, useFileBrowserDirSizes } from '../use-file-browser-dir-sizes';

const mocks = vi.hoisted(() => ({
  sync: vi.fn(),
  stop: vi.fn(),
}));
const settings = reactive({ userSettings: { navigator: { folderSizeMode: 'manual' as 'manual' | 'automatic' } } });
vi.mock('@/stores/runtime/dir-sizes', async importOriginal => ({
  ...await importOriginal<typeof import('@/stores/runtime/dir-sizes')>(),
  useDirSizesStore: () => ({
    createDirectorySizeWatch: () => ({
      sync: mocks.sync,
      stop: mocks.stop,
    }),
  }),
}));
vi.mock('@/stores/storage/user-settings', () => ({ useUserSettingsStore: () => settings }));
vi.mock('@/stores/runtime/status-center', () => ({ useStatusCenterStore: () => ({ activeOperations: [] }) }));

function createFolder(name: string): DirEntry {
  return {
    name,
    ext: null,
    path: `/home/${name}`,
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
  };
}

function createFile(name: string): DirEntry {
  return {
    ...createFolder(name),
    is_file: true,
    is_dir: false,
  };
}

describe('getPrioritizedDirSizeEntries', () => {
  it('requests the folders on screen before the first folders of the listing', () => {
    const hiddenFolders = Array.from({ length: 60 }, (_value, index) => createFolder(`.config-${index}`));
    const documents = createFolder('Documents');
    const downloads = createFolder('Downloads');
    const displayEntries = [...hiddenFolders, documents, downloads];

    const paths = getPrioritizedDirSizeEntries([documents, downloads], displayEntries, 50)
      .map(entry => entry.path);

    expect(paths).toHaveLength(50);
    expect(paths.slice(0, 2)).toEqual(['/home/Documents', '/home/Downloads']);
    expect(paths[2]).toBe('/home/.config-0');
  });

  it('skips files and does not request a visible folder twice', () => {
    const photos = createFolder('photos');
    const notes = createFile('notes.txt');
    const music = createFolder('music');

    const paths = getPrioritizedDirSizeEntries([photos, notes], [photos, notes, music], 50)
      .map(entry => entry.path);

    expect(paths).toEqual(['/home/photos', '/home/music']);
  });
});

describe('file browser folder-size mode', () => {
  it('does not schedule a recursive read in manual mode, opts in, then releases visible pins on opt out', async () => {
    vi.useFakeTimers();
    mocks.sync.mockReset();
    mocks.stop.mockReset();
    settings.userSettings.navigator.folderSizeMode = 'manual';
    const entries = [createFolder('Documents'), createFolder('Junction'), createFile('file')];
    entries[1].link_type = 'junction';
    const currentPath = computed(() => '/home');
    const contents = ref<DirContents>({
      path: '/home',
      entries,
      total_count: 3,
      dir_count: 2,
      file_count: 1,
      opened_directory_times: {
        modified_time: 0,
        created_time: 0,
        accessed_time: 0,
      },
    });
    const wrapper = mount(defineComponent({
      setup() {
        useFileBrowserDirSizes({
          enabled: true,
          currentPath,
          dirContents: contents,
          displayEntries: computed(() => entries),
          visibleRows: computed(() => []),
        });
        return () => h('div');
      },
    }));

    try {
      await vi.advanceTimersByTimeAsync(100);
      expect(mocks.sync.mock.calls.every(call => call[0].length === 0)).toBe(true);
      settings.userSettings.navigator.folderSizeMode = 'automatic';
      await nextTick();
      await vi.advanceTimersByTimeAsync(100);
      expect(mocks.sync).toHaveBeenLastCalledWith(['/home/Documents'], expect.any(Object));
      settings.userSettings.navigator.folderSizeMode = 'manual';
      await nextTick();
      expect(mocks.sync).toHaveBeenLastCalledWith([]);
    }
    finally {
      wrapper.unmount();
      vi.useRealTimers();
    }
  });
});
