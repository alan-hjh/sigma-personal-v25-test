// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia } from 'pinia';
import type { DirEntry } from '@/types/dir-entry';
import FolderSizeAction from '../file-browser-folder-size-action.vue';

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => {} }));
vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({
    t: (key: string) => key,
    locale: ref('ch'),
  }),
}));

const entry: DirEntry = {
  path: 'Y:/Synthetic/folder',
  name: 'folder',
  is_dir: true,
  is_file: false,
  is_symlink: false,
  is_hidden: false,
  size: 0,
  created_time: 0,
  modified_time: 0,
  accessed_time: 0,
  item_count: null,
  ext: null,
  mime: null,
};

describe('folder size action cell', () => {
  it('is idle until clicked and then measures only that directory without selecting/dragging its row', async () => {
    const rowPointer = vi.fn();
    const rowMouse = vi.fn();
    const rowClick = vi.fn();
    invokeMock.mockReset();
    invokeMock.mockResolvedValue({
      path: entry.path,
      status: 'Complete',
      size: 19,
      file_count: 2,
      dir_count: 1,
      error: null,
    });
    const wrapper = mount(defineComponent({
      setup() {
        return () => h('div', {
          onPointerdown: rowPointer,
          onMousedown: rowMouse,
          onClick: rowClick,
        }, [h(FolderSizeAction, { entry })]);
      },
    }), { global: { plugins: [createPinia()] } });

    try {
      const button = wrapper.get('[data-e2e-action="folder-size-calculate"]');
      expect(button.attributes('data-folder-size-state')).toBe('unknown');
      expect(invokeMock).not.toHaveBeenCalled();
      await button.trigger('pointerdown');
      await button.trigger('mousedown');
      await button.trigger('click');
      await flushPromises();
      expect(rowPointer).not.toHaveBeenCalled();
      expect(rowMouse).not.toHaveBeenCalled();
      expect(rowClick).not.toHaveBeenCalled();
      expect(invokeMock).toHaveBeenCalledExactlyOnceWith('get_dir_size', {
        path: entry.path,
        timeoutMs: 60_000,
      });
      expect(wrapper.get('[data-folder-size-state="complete"]').attributes('data-folder-size-bytes')).toBe('19');
      expect(wrapper.find('[data-e2e-action="folder-size-calculate"]').exists()).toBe(false);
    }
    finally {
      wrapper.unmount();
    }
  });
});
