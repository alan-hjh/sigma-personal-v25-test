// SPDX-License-Identifier: GPL-3.0-or-later

import {
  describe, expect, it, vi, beforeEach,
} from 'vitest';
import { mount } from '@vue/test-utils';
import { reactive } from 'vue';
import FolderSizes from './folder-sizes.vue';
import Md5Column from './md5-column.vue';
import Animations from '../appearance/animations.vue';

const { setMock, settingsMock } = vi.hoisted(() => ({
  setMock: vi.fn(),
  settingsMock: {
    uiElements: { animationsEnabled: true },
    navigator: {
      folderSizeMode: 'manual',
      listColumnVisibility: { md5: false },
    },
  },
}));

vi.mock('@/stores/storage/user-settings', () => ({
  useUserSettingsStore: () => ({
    userSettings: reactive(settingsMock),
    set: setMock,
  }),
}));
vi.mock('@/modules/settings', () => ({
  SettingsItem: { template: '<section><slot /></section>' },
}));
vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

describe('Personal V2.5 settings controls', () => {
  beforeEach(() => {
    setMock.mockClear();
    settingsMock.uiElements.animationsEnabled = true;
    settingsMock.navigator.folderSizeMode = 'manual';
    settingsMock.navigator.listColumnVisibility.md5 = false;
  });

  it('switches only the folder-size mode on explicit interaction', async () => {
    const wrapper = mount(FolderSizes);
    const toggle = wrapper.get('[data-e2e-action="folder-size-mode"]');
    expect(toggle.attributes('aria-checked')).toBe('false');
    expect(setMock).not.toHaveBeenCalled();
    await toggle.trigger('click');
    expect(setMock).toHaveBeenCalledExactlyOnceWith('navigator.folderSizeMode', 'automatic');
  });

  it('MD5 column visibility has no automatic hashing side effect', async () => {
    const wrapper = mount(Md5Column);
    const toggle = wrapper.get('[data-e2e-action="settings-md5-column"]');
    expect(toggle.attributes('aria-checked')).toBe('false');
    expect(setMock).not.toHaveBeenCalled();
    await toggle.trigger('click');
    expect(setMock).toHaveBeenCalledExactlyOnceWith('navigator.listColumnVisibility.md5', true);
  });

  it('uses the persistent animation preference without affecting other settings', async () => {
    const wrapper = mount(Animations);
    const toggle = wrapper.get('[data-e2e-action="interface-animations"]');
    expect(toggle.attributes('aria-checked')).toBe('true');
    await toggle.trigger('click');
    expect(setMock).toHaveBeenCalledExactlyOnceWith('uiElements.animationsEnabled', false);
  });
});
