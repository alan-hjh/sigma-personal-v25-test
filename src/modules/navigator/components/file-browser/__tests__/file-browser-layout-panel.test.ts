// SPDX-License-Identifier: GPL-3.0-or-later
import { mount } from '@vue/test-utils';
import {
  beforeEach, describe, expect, it, vi,
} from 'vitest';
import { reactive } from 'vue';

const persistMock = vi.hoisted(() => vi.fn());
vi.mock('@/modules/navigator/utils/persist-navigator-folder-settings', () => ({
  persistNavigatorOptions: persistMock,
}));
vi.mock('vue-i18n', () => ({
  useI18n: () => ({ locale: { value: 'en' } }),
}));
vi.mock('@/stores/storage/user-settings', () => ({
  useUserSettingsStore: () => ({
    userSettings: reactive({
      navigator: {
        layout: { type: { name: 'list' } },
        viewSizePct: 100,
        showHiddenFiles: false,
        showFileExtensions: true,
        showThumbnails: true,
        adaptiveLayout: true,
      },
    }),
  }),
}));
vi.mock('@/modules/navigator/utils/resolve-navigator-folder-settings', () => ({
  resolveNavigatorFolderSettings: (navigator: Record<string, unknown>) => ({
    ...navigator,
    layout: 'list',
  }),
}));

import FileBrowserLayoutPanel from '../file-browser-layout-panel.vue';

describe('actual layout panel choices', () => {
  beforeEach(() => {
    persistMock.mockReset().mockResolvedValue(undefined);
  });

  it('exposes six real choice IDs and dispatches each specifically to the current folder', async () => {
    const wrapper = mount(FileBrowserLayoutPanel, {
      props: {
        folderPath: 'C:/Synthetic/Folder',
        isSplitView: false,
        fileShelfOpen: false,
      },
      global: {
        stubs: {
          Popover: { template: '<div><slot /></div>' },
          PopoverTrigger: { template: '<div><slot /></div>' },
          PopoverContent: { template: '<div><slot /></div>' },
        },
      },
    });
    const choices = wrapper.findAll('[data-layout-choice]');
    expect(choices.map(choice => choice.attributes('data-layout-choice')))
      .toEqual(['list', 'compact-list', 'cards', 'grid', 'photos', 'columns']);
    for (const choice of choices) await choice.trigger('click');
    expect(persistMock.mock.calls).toEqual(choices.map(choice => [
      { folder: 'C:/Synthetic/Folder' },
      { layout: choice.attributes('data-layout-choice') },
    ]));
    wrapper.unmount();
  });

  it('commits the view size and toggles without replacing other folder settings', async () => {
    const wrapper = mount(FileBrowserLayoutPanel, {
      props: {
        folderPath: '',
        isSplitView: false,
        fileShelfOpen: false,
      },
      global: {
        stubs: {
          Popover: { template: '<div><slot /></div>' },
          PopoverTrigger: { template: '<div><slot /></div>' },
          PopoverContent: { template: '<div><slot /></div>' },
        },
      },
    });
    const size = wrapper.get<HTMLInputElement>('[data-e2e-action="view-size"]');
    size.element.value = '145';
    await size.trigger('input');
    await size.trigger('change');
    expect(persistMock).toHaveBeenCalledWith('global', { viewSizePct: 145 });
    const checks = wrapper.findAll<HTMLInputElement>('input[type=checkbox]');
    await checks[1]!.setValue(false);
    expect(persistMock).toHaveBeenCalledWith('global', { showFileExtensions: false });
    await checks[4]!.setValue(true);
    await checks[5]!.setValue(true);
    expect(wrapper.emitted('toggle-split-view')).toHaveLength(1);
    expect(wrapper.emitted('toggle-file-shelf')).toHaveLength(1);
    wrapper.unmount();
  });
});
