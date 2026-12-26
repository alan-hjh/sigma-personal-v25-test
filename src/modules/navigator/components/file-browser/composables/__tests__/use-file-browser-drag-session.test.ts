// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { ref } from 'vue';
import type { DirEntry } from '@/types/dir-entry';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const mocks = vi.hoisted(() => ({
  startOutboundDrag: vi.fn(),
  invoke: vi.fn(),
  message: vi.fn(),
  ask: vi.fn(),
  resolveResource: vi.fn(),
  registerLayer: vi.fn(),
  unregisterLayer: vi.fn(),
  onFocusChanged: vi.fn(),
}));

vi.mock('@crabnebula/tauri-plugin-drag', () => ({ startDrag: mocks.startOutboundDrag }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('@tauri-apps/plugin-dialog', () => ({
  message: mocks.message,
  ask: mocks.ask,
}));
vi.mock('@tauri-apps/api/path', () => ({ resolveResource: mocks.resolveResource }));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onFocusChanged: mocks.onFocusChanged }),
}));
vi.mock('@/stores/runtime/dismissal-layer', () => ({
  useDismissalLayerStore: () => ({
    registerLayer: mocks.registerLayer,
    unregisterLayer: mocks.unregisterLayer,
  }),
}));
vi.mock('@/composables/use-drop-target-registry', () => ({
  getDropTargetRegistry: () => [],
  getCrossPaneDropTargetPaneId: () => ref(null),
}));
vi.mock('@/utils/virtual-locations', () => ({
  isVirtualLocationPath: (path: string) => path === 'sfm://locations',
}));

import { useFileBrowserDragSession } from '../use-file-browser-drag-session';

function file(path: string): DirEntry {
  return {
    path,
    name: path.split(/[\\/]/).at(-1)!,
    ext: 'txt',
    size: 3,
    item_count: null,
    modified_time: 0,
    accessed_time: 0,
    created_time: 0,
    mime: 'text/plain',
    is_file: true,
    is_dir: false,
    is_symlink: false,
    is_hidden: false,
  };
}

describe('outbound native file drag', () => {
  const session = useFileBrowserDragSession();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveResource.mockResolvedValue('synthetic-icon.png');
    mocks.onFocusChanged.mockResolvedValue(vi.fn());
    mocks.registerLayer.mockReturnValue('drag-layer');
    mocks.startOutboundDrag.mockResolvedValue(undefined);
  });

  afterEach(() => {
    session.cancelDrag();
    vi.restoreAllMocks();
  });

  async function begin(paths: string[]) {
    const dropHandler = vi.fn();
    session.startDragSession({
      sourcePaneId: 1,
      items: paths.map(file),
      operationType: 'move',
      cursorX: 50,
      cursorY: 50,
      dropHandler,
    });
    await Promise.resolve();
    return dropHandler;
  }

  it('passes mapped and UNC paths with Chinese and spaces untouched to native copy-only drag', async () => {
    const paths = [
      String.raw`X:\Synthetic Test\中文 文件.txt`,
      String.raw`\\server\Synthetic Share\测试目录\two words.txt`,
      String.raw`C:\Test Folder\local.txt`,
    ];
    const dropHandler = await begin(paths);

    // Crossing the application viewport starts the native drag, not app copy/move.
    window.dispatchEvent(new MouseEvent('mousemove', {
      clientX: -1,
      clientY: 50,
    }));
    await vi.waitFor(() => expect(mocks.startOutboundDrag).toHaveBeenCalledTimes(1));
    expect(mocks.startOutboundDrag).toHaveBeenCalledWith({
      item: paths,
      icon: 'synthetic-icon.png',
      mode: 'copy',
    });
    expect(dropHandler).not.toHaveBeenCalled();
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(session.dragState.value.isActive).toBe(false);
  });

  it('does not invent a successful drop or start internal operations when native drag rejects a path', async () => {
    const dropHandler = await begin([String.raw`\\server\UnavailableShare\test.txt`]);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.startOutboundDrag.mockRejectedValueOnce(new Error('Native drag source inaccessible'));

    window.dispatchEvent(new MouseEvent('mousemove', {
      clientX: -1,
      clientY: 50,
    }));
    await vi.waitFor(() => expect(consoleError).toHaveBeenCalled());
    expect(mocks.startOutboundDrag).toHaveBeenCalledTimes(1);
    expect(dropHandler).not.toHaveBeenCalled();
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(session.dragState.value.isActive).toBe(false);
  });
});
