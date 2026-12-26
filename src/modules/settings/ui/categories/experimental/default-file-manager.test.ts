// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import type * as VueI18nModule from 'vue-i18n';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import DefaultFileManager from '@/modules/settings/ui/categories/experimental/default-file-manager.vue';
import { usePlatformStore } from '@/stores/runtime/platform';
import type { PersonalShellFeatureStatus, PersonalShellIntegrationStatus } from '@/utils/default-file-manager';

const { invokeMock, shortcutTabMock, clearSearchMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  shortcutTabMock: vi.fn(),
  clearSearchMock: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

vi.mock('@/modules/settings', () => ({
  SettingsItem: {
    props: ['title', 'description', 'icon'],
    template: '<section class="settings-view-item"><h3>{{ title }}</h3><p>{{ description }}</p><slot name="title-suffix" /><slot /><slot name="nested" /></section>',
  },
}));

vi.mock('@/stores/runtime/settings', () => ({
  useSettingsStore: () => ({
    setCurrentTab: shortcutTabMock,
    clearSearch: clearSearchMock,
  }),
}));

vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof VueI18nModule>();
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key }),
  };
});

const prefix = 'settings.experimental.personalShell.';
const disabled: PersonalShellFeatureStatus = {
  available: true,
  enabled: false,
  recoveryAvailable: false,
  state: 'notRegistered',
  detail: 'No owned registry entry',
};
const registered: PersonalShellFeatureStatus = {
  available: true,
  enabled: true,
  recoveryAvailable: true,
  state: 'registered',
  detail: 'Exact registered target',
  registeredTarget: 'C:\\Example Space\\SigmaPersonalV24.exe',
};
const moved: PersonalShellFeatureStatus = {
  available: false,
  enabled: true,
  recoveryAvailable: true,
  state: 'recoveryRequired',
  detail: 'Executable moved; exact original record remains',
  registeredTarget: 'C:\\Old folder\\SigmaPersonalV24.exe',
};
const conflict: PersonalShellFeatureStatus = {
  available: false,
  enabled: false,
  recoveryAvailable: false,
  state: 'conflict',
  detail: 'External modification; no overwrite',
};
const unsupported: PersonalShellFeatureStatus = {
  available: false,
  enabled: false,
  recoveryAvailable: false,
  state: 'unsupported',
  detail: 'Unsupported platform or test build',
};

function combined(
  folderDefault: PersonalShellFeatureStatus = disabled,
  contextMenu: PersonalShellFeatureStatus = disabled,
): PersonalShellIntegrationStatus {
  return {
    folderDefault,
    contextMenu,
  };
}

let wrapper: VueWrapper | undefined;

async function render() {
  wrapper = mount(DefaultFileManager);
  await flushPromises();
  return wrapper;
}

function expectOnlyRead(count = 1) {
  expect(invokeMock.mock.calls).toEqual(Array.from({ length: count }, () => ['personal_shell_integration_status']));
}

describe('portable shell integration controls', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    const platform = usePlatformStore();
    platform.currentPlatform = 'windows';
    platform.isPortable = true;
    platform.supportsDefaultFileManager = false;
    invokeMock.mockReset().mockResolvedValue(combined());
    shortcutTabMock.mockReset();
    clearSearchMock.mockReset();
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.restoreAllMocks();
  });

  it('reads only on mount and focus/visibility; does not register either feature', async () => {
    const view = await render();
    expect(view.get('#default-file-manager').attributes('aria-checked')).toBe('false');
    expect(view.get('#personal-directory-verb').attributes('aria-checked')).toBe('false');
    expect(view.get('#default-file-manager').attributes('disabled')).toBeUndefined();
    expect(view.get('#personal-directory-verb').attributes('disabled')).toBeUndefined();
    expect(view.get('#personal-win-e-integration').attributes('disabled')).toBeDefined();
    expect(view.get('#personal-restore-all').attributes('disabled')).toBeDefined();
    expectOnlyRead();
    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    expectOnlyRead(2);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await flushPromises();
    expectOnlyRead(3);
    view.unmount();
    wrapper = undefined;
    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    expectOnlyRead(3);
  });

  it('declining explicit enable confirmation writes neither feature', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const view = await render();
    await view.get('#default-file-manager').trigger('click');
    await view.get('#personal-directory-verb').trigger('click');
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(prefix + 'confirmFolder');
    expect(confirm).toHaveBeenCalledWith(prefix + 'confirmContext');
    expectOnlyRead();
    expect(view.get('#default-file-manager').attributes('aria-checked')).toBe('false');
  });

  it('sets independent switches from returned native state and never treats context-menu registration as default', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    invokeMock.mockResolvedValueOnce(combined())
      .mockResolvedValueOnce(combined(disabled, registered))
      .mockResolvedValueOnce(combined(registered, registered))
      .mockResolvedValueOnce(combined(disabled, registered));
    const view = await render();
    await view.get('#personal-directory-verb').trigger('click');
    await flushPromises();
    expect(view.get('#personal-directory-verb').attributes('aria-checked')).toBe('true');
    expect(view.get('#default-file-manager').attributes('aria-checked')).toBe('false');
    await view.get('#default-file-manager').trigger('click');
    await flushPromises();
    expect(view.get('#default-file-manager').attributes('aria-checked')).toBe('true');
    await view.get('#default-file-manager').trigger('click');
    await flushPromises();
    expect(view.get('#default-file-manager').attributes('aria-checked')).toBe('false');
    expect(view.get('#personal-directory-verb').attributes('aria-checked')).toBe('true');
    expect(invokeMock.mock.calls).toEqual([
      ['personal_shell_integration_status'],
      ['personal_shell_integration_set', {
        feature: 'contextMenu',
        enabled: true,
      }],
      ['personal_shell_integration_set', {
        feature: 'folderDefault',
        enabled: true,
      }],
      ['personal_shell_integration_set', {
        feature: 'folderDefault',
        enabled: false,
      }],
    ]);
  });

  it('requires an explicit recovery even when interrupted registration is not enabled', async () => {
    const pending: PersonalShellFeatureStatus = {
      ...moved,
      enabled: false,
      detail: 'Durable registration record exists while shell publication is incomplete',
    };
    const otherBlocked: PersonalShellFeatureStatus = {
      ...disabled,
      available: false,
      detail: 'A prior integration operation must be recovered first',
    };
    invokeMock.mockResolvedValueOnce(combined(pending, otherBlocked))
      .mockResolvedValueOnce(combined());
    const view = await render();
    expect(view.get('#default-file-manager').attributes('aria-checked')).toBe('false');
    expect(view.get('#default-file-manager').attributes('disabled')).toBeDefined();
    expect(view.get('#personal-directory-verb').attributes('disabled')).toBeDefined();
    expect(view.get('#personal-restore-folder-default').attributes('disabled')).toBeUndefined();
    expect(view.text()).toContain(prefix + 'recoveryHint');
    expectOnlyRead();
    await view.get('#personal-restore-folder-default').trigger('click');
    await flushPromises();
    expect(invokeMock.mock.calls).toEqual([
      ['personal_shell_integration_status'],
      ['personal_shell_integration_set', {
        feature: 'folderDefault',
        enabled: false,
      }],
    ]);
    expect(view.get('#default-file-manager').attributes('disabled')).toBeUndefined();
  });

  it('displays moved target and conflict; only permits exact owned recovery', async () => {
    invokeMock.mockResolvedValueOnce(combined(moved, conflict))
      .mockResolvedValueOnce(combined(disabled, conflict));
    const view = await render();
    expect(view.get('[data-e2e-status="folderDefault"]').attributes('data-state')).toBe('recoveryRequired');
    expect(view.get('[data-e2e-status="contextMenu"]').attributes('data-state')).toBe('conflict');
    expect(view.text()).toContain(moved.registeredTarget);
    expect(view.text()).toContain(conflict.detail);
    expect(view.get('#default-file-manager').attributes('aria-checked')).toBe('true');
    expect(view.get('#default-file-manager').attributes('disabled')).toBeDefined();
    expect(view.get('#personal-directory-verb').attributes('disabled')).toBeDefined();
    expect(view.get('#personal-restore-directory-verb').attributes('disabled')).toBeDefined();
    expect(view.get('#personal-restore-folder-default').attributes('disabled')).toBeUndefined();
    await view.get('#personal-restore-folder-default').trigger('click');
    await flushPromises();
    expect(invokeMock.mock.calls).toEqual([
      ['personal_shell_integration_status'],
      ['personal_shell_integration_set', {
        feature: 'folderDefault',
        enabled: false,
      }],
    ]);
    expect(view.get('[data-e2e-status="contextMenu"]').attributes('data-state')).toBe('conflict');
  });

  it('requires confirmation for restore all, shows conflicts returned instead of false success', async () => {
    invokeMock.mockResolvedValueOnce(combined(registered, moved))
      .mockResolvedValueOnce(combined(disabled, conflict));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const view = await render();
    await view.get('#personal-restore-all').trigger('click');
    await flushPromises();
    expectOnlyRead();
    await view.get('#personal-restore-all').trigger('click');
    await flushPromises();
    expect(confirm).toHaveBeenLastCalledWith(prefix + 'confirmRestoreAll');
    expect(invokeMock.mock.calls).toEqual([
      ['personal_shell_integration_status'],
      ['personal_shell_integration_restore_all'],
    ]);
    expect(view.get('[data-e2e-status="folderDefault"]').attributes('data-state')).toBe('notRegistered');
    expect(view.get('[data-e2e-status="contextMenu"]').attributes('data-state')).toBe('conflict');
    expect(view.get('#personal-restore-all').attributes('disabled')).toBeDefined();
  });

  it('fails closed if native IPC rejects or has malformed status, and recovers through explicit read only', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    invokeMock.mockRejectedValueOnce(new Error('backend unavailable'))
      .mockResolvedValueOnce({ folderDefault: disabled })
      .mockResolvedValueOnce(combined(unsupported, disabled));
    const view = await render();
    expect(view.get('[data-e2e-status="folderDefault"]').attributes('data-state')).toBe('unknown');
    expect(view.get('#default-file-manager').attributes('disabled')).toBeDefined();
    expect(view.get('#personal-directory-verb').attributes('disabled')).toBeDefined();
    expect(view.get('#personal-restore-all').attributes('disabled')).toBeDefined();
    await view.get('#personal-integration-refresh').trigger('click');
    await flushPromises();
    expect(view.get('#personal-directory-verb').attributes('disabled')).toBeDefined();
    await view.get('#personal-integration-refresh').trigger('click');
    await flushPromises();
    expect(view.get('#default-file-manager').attributes('disabled')).toBeDefined();
    expect(view.get('#personal-directory-verb').attributes('disabled')).toBeUndefined();
    expectOnlyRead(3);
  });

  it('rereads native status after a failed write rather than displaying either stale value or a success', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    invokeMock.mockResolvedValueOnce(combined())
      .mockRejectedValueOnce(new Error('Interrupted transaction'))
      .mockResolvedValueOnce(combined(moved, disabled));
    const view = await render();
    await view.get('#default-file-manager').trigger('click');
    await flushPromises();
    expect(invokeMock.mock.calls).toEqual([
      ['personal_shell_integration_status'],
      ['personal_shell_integration_set', {
        feature: 'folderDefault',
        enabled: true,
      }],
      ['personal_shell_integration_status'],
    ]);
    expect(view.get('[data-e2e-status="folderDefault"]').attributes('data-state')).toBe('recoveryRequired');
    expect(view.text()).toContain('Interrupted transaction');
    expect(view.get('#personal-restore-folder-default').attributes('disabled')).toBeUndefined();
  });

  it('does not overlap status reads or writes during a confirmed native operation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    let resolveMutation: (value: PersonalShellIntegrationStatus) => void = () => undefined;
    const pending = new Promise<PersonalShellIntegrationStatus>((resolve) => {
      resolveMutation = resolve;
    });
    invokeMock.mockResolvedValueOnce(combined()).mockReturnValueOnce(pending);
    const view = await render();
    await view.get('#default-file-manager').trigger('click');
    window.dispatchEvent(new Event('focus'));
    await view.get('#personal-directory-verb').trigger('click');
    await flushPromises();
    expect(invokeMock.mock.calls).toEqual([
      ['personal_shell_integration_status'],
      ['personal_shell_integration_set', {
        feature: 'folderDefault',
        enabled: true,
      }],
    ]);
    resolveMutation(combined(registered, disabled));
    await flushPromises();
    expect(view.get('#default-file-manager').attributes('aria-checked')).toBe('true');
  });

  it('opens Explorer directly and links to manual shortcuts without registering a hotkey', async () => {
    const view = await render();
    await view.get('#personal-open-windows-explorer').trigger('click');
    await flushPromises();
    await view.get('#personal-global-shortcut-settings').trigger('click');
    expect(clearSearchMock).toHaveBeenCalledOnce();
    expect(shortcutTabMock).toHaveBeenCalledWith('shortcuts');
    expect(invokeMock.mock.calls).toEqual([
      ['personal_shell_integration_status'],
      ['open_personal_windows_explorer'],
    ]);
  });

  it('does not show or call Windows-only controls on other platforms', async () => {
    usePlatformStore().currentPlatform = 'linux';
    const view = await render();
    expect(view.find('#default-file-manager').exists()).toBe(false);
    expect(invokeMock).not.toHaveBeenCalled();
  });
});
