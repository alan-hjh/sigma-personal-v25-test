// SPDX-License-Identifier: GPL-3.0-or-later
import { mount, flushPromises } from '@vue/test-utils';
import {
  beforeEach, describe, expect, it, vi,
} from 'vitest';
import type { DirEntry } from '@/types/dir-entry';
import FileBrowserDirectoryColumns from '../file-browser-directory-columns.vue';
const { read, saveWidth, settings } = vi.hoisted(() => ({
  read: vi.fn(),
  saveWidth: vi.fn(),
  settings: { personalAppearance: { directoryColumnWidths: {} as Record<string, number> } },
}));
vi.mock('@/stores/storage/user-settings', () => ({
  useUserSettingsStore: () => ({
    userSettings: settings,
    set: saveWidth,
  }),
}));
vi.mock('@/utils/virtual-locations', () => ({ resolveDirectoryContents: read }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { value: 'en' } }) }));

function entry(name: string, path: string, is_dir = false): DirEntry {
  return {
    name,
    path,
    is_dir,
    is_file: !is_dir,
    is_hidden: false,
    is_symlink: false,
    size: 0,
    item_count: null,
    created_time: 0,
    modified_time: 0,
    accessed_time: 0,
    ext: null,
    mime: null,
  };
}

describe('file browser directory columns', () => {
  beforeEach(() => {
    settings.personalAppearance.directoryColumnWidths = {};
    saveWidth.mockReset().mockImplementation(async (_key: string, value: Record<string, number>) => {
      settings.personalAppearance.directoryColumnWidths = value;
    });
    read.mockReset().mockResolvedValue({ entries: [entry('work', 'C:/work', true), entry('ancestor.txt', 'C:/ancestor.txt')] });
  });
  it('navigates to sibling directory, reveals file without opening, and toggles columns', async () => {
    const wrapper = mount(FileBrowserDirectoryColumns, {
      props: {
        currentPath: 'C:/work',
        contents: null,
        enabled: true,
      },
    });
    await flushPromises();
    expect(read).toHaveBeenCalledWith('C:/', expect.objectContaining({
      includeItemCounts: false,
    }), 15000);
    const buttons = wrapper.findAll('.directory-columns__entry');
    await buttons.find(button => button.text().includes('ancestor.txt'))!.trigger('click');
    expect(wrapper.emitted('reveal')).toEqual([['C:/', 'C:/ancestor.txt']]);
    await buttons.find(button => button.text().includes('work'))!.trigger('click');
    expect(wrapper.emitted('navigate')).toEqual([['C:/work']]);
    await wrapper.get('.directory-columns__toggle').trigger('click');
    expect(wrapper.emitted('update:enabled')).toEqual([[false]]);
    await wrapper.setProps({ enabled: false });
    expect(wrapper.find('.directory-columns__viewport').exists()).toBe(false);
    wrapper.unmount();
  });

  it('keeps default columns collapsed and persists width per path on keyboard resizing', async () => {
    const wrapper = mount(FileBrowserDirectoryColumns, {
      props: {
        currentPath: 'C:/work',
        contents: null,
        enabled: false,
      },
    });
    expect(wrapper.find('.directory-columns__viewport').exists()).toBe(false);
    await wrapper.setProps({ enabled: true });
    await flushPromises();
    const columns = wrapper.findAll('.directory-columns__column');
    expect(columns).toHaveLength(2);
    expect(columns[0]!.attributes('style')).toContain('220px');
    expect(columns[1]!.attributes('style')).toContain('220px');
    const handle = wrapper.findAll('.directory-columns__resize')[0]!;
    await handle.trigger('keydown', { key: 'ArrowRight' });
    await flushPromises();
    expect(saveWidth).toHaveBeenCalledWith('personalAppearance.directoryColumnWidths', { 'C:/': 236 });
    expect(handle.attributes('aria-label')).toContain('resize');
    expect(wrapper.find('.directory-columns__entry--ancestor').text()).toContain('work');
    wrapper.unmount();
  });

  it('resizes only the dragged column and saves only on pointer release', async () => {
    const wrapper = mount(FileBrowserDirectoryColumns, {
      props: {
        currentPath: 'C:/work',
        contents: null,
        enabled: true,
      },
    });
    await flushPromises();
    const handles = wrapper.findAll('.directory-columns__resize');
    handles[1]!.element.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerId: 7,
      clientX: 100,
    }));
    handles[1]!.element.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true,
      pointerId: 7,
      clientX: 175,
    }));
    await flushPromises();
    const columns = wrapper.findAll('.directory-columns__column');
    expect(columns[0]!.attributes('style')).toContain('220px');
    expect(columns[1]!.attributes('style')).toContain('295px');
    expect(saveWidth).not.toHaveBeenCalled();
    handles[1]!.element.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true,
      pointerId: 7,
      clientX: 175,
    }));
    await flushPromises();
    await flushPromises();
    expect(saveWidth).toHaveBeenCalledWith('personalAppearance.directoryColumnWidths', { 'C:/work': 295 });
    wrapper.unmount();
  });
});
