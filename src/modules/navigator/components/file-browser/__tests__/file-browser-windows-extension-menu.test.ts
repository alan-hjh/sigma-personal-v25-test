// SPDX-License-Identifier: GPL-3.0-or-later
import {
  describe, expect, it, vi, beforeEach,
} from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';
import type { DirEntry } from '@/types/dir-entry';
import FileBrowserMoreOptionsSubmenu from '../file-browser-more-options-submenu.vue';

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));
vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string) => key,
    locale: ref('en'),
  }),
}));
vi.mock('vue-sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('reka-ui', () => ({
  ContextMenuSub: defineComponent({
    props: { open: Boolean },
    emits: ['update:open'],
    setup(props, { emit, slots }) {
      return () => h('div', [
        h('button', {
          'data-toggle': '',
          'onClick': () => emit('update:open', !props.open),
        }, 'open'),
        slots.default?.(),
      ]);
    },
  }),
}));
vi.mock('@/components/ui/context-menu', () => {
  const container = defineComponent({
    setup(_, { slots }) {
      return () => h('div', slots.default?.());
    },
  });
  const item = defineComponent({
    emits: ['select'],
    setup(_, { emit, slots }) {
      return () => h('button', { onClick: () => emit('select') }, slots.default?.());
    },
  });
  return {
    ContextMenuItem: item,
    ContextMenuSeparator: container,
    ContextMenuSubTrigger: container,
    ContextMenuSubContent: container,
  };
});

function entry(path: string): DirEntry {
  return { path } as DirEntry;
}

function result(identity: string, name = 'Test extension') {
  return {
    success: true,
    items: [{
      id: 1,
      name,
      verb: identity,
      icon: null,
      children: null,
    }],
    error: null,
  };
}

const empty = {
  success: true,
  items: [],
  error: null,
};

describe('Windows extension menu query and invocation boundary', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it('does not query until opened and never repeats a classic ordinal on multiple selected files', async () => {
    invokeMock.mockResolvedValue(result('modern-guid'));
    const wrapper = mount(FileBrowserMoreOptionsSubmenu, {
      props: { selectedEntries: [entry('C:/a.txt'), entry('C:/b.txt')] },
    });
    expect(invokeMock).not.toHaveBeenCalled();
    await wrapper.get('[data-toggle]').trigger('click');
    await flushPromises();
    expect(invokeMock).toHaveBeenCalledExactlyOnceWith('get_modern_context_menu', {
      filePaths: ['C:/a.txt', 'C:/b.txt'],
    });
    await wrapper.get('[data-e2e-shell-source="modern"]').trigger('click');
    await flushPromises();
    expect(invokeMock).toHaveBeenLastCalledWith('invoke_modern_context_menu_item', {
      filePaths: ['C:/a.txt', 'C:/b.txt'],
      commandId: 1,
      expectedName: 'Test extension',
      expectedIdentity: 'modern-guid',
    });
    wrapper.unmount();
  });

  it('discards stale native response after the selected path changes', async () => {
    let resolveOld: (response: unknown) => void = () => {};

    invokeMock.mockImplementation((command: string, args: { filePaths?: string[] }) => {
      if (command === 'get_shell_context_menu') return Promise.resolve(empty);
      if (args.filePaths?.[0] === 'C:/old.txt') return new Promise((resolve) => {
        resolveOld = resolve;
      });
      return Promise.resolve(result('new-guid', 'New command'));
    });
    const wrapper = mount(FileBrowserMoreOptionsSubmenu, { props: { selectedEntries: [entry('C:/old.txt')] } });
    await wrapper.get('[data-toggle]').trigger('click');
    await wrapper.setProps({ selectedEntries: [entry('C:/new.txt')] });
    await flushPromises();
    resolveOld(result('old-guid', 'Old command'));
    await flushPromises();
    expect(wrapper.text()).toContain('New command');
    expect(wrapper.text()).not.toContain('Old command');
    wrapper.unmount();
  });

  it('does not offer unverifiable classic leaves or query a synthetic background selection', async () => {
    invokeMock.mockResolvedValue({
      success: true,
      items: [{
        id: 1,
        name: 'Unstable',
        verb: null,
        icon: null,
        children: null,
      }],
    });
    const wrapper = mount(FileBrowserMoreOptionsSubmenu, {
      props: {
        selectedEntries: [entry('C:/folder')],
        backgroundContext: true,
      },
    });
    await wrapper.get('[data-toggle]').trigger('click');
    await flushPromises();
    expect(invokeMock).not.toHaveBeenCalled();
    await wrapper.setProps({ backgroundContext: false });
    await flushPromises();
    expect(invokeMock).toHaveBeenCalledTimes(2);
    expect(wrapper.text()).not.toContain('Unstable');
    wrapper.unmount();
  });
});
