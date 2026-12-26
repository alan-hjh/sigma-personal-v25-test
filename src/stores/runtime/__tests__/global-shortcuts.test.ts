// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import {
  beforeEach, describe, expect, it, vi,
} from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { reactive } from 'vue';

const getCurrentWebviewWindowMock = vi.fn();

vi.mock('@tauri-apps/api/webviewWindow', () => ({
  getCurrentWebviewWindow: () => getCurrentWebviewWindowMock(),
  WebviewWindow: {
    getByLabel: vi.fn(),
  },
}));

const registerMock = vi.fn();
const unregisterMock = vi.fn();
const unregisterAllMock = vi.fn();
const isRegisteredMock = vi.fn();

vi.mock('@tauri-apps/plugin-global-shortcut', () => ({
  register: (...args: unknown[]) => registerMock(...args),
  unregister: (...args: unknown[]) => unregisterMock(...args),
  unregisterAll: (...args: unknown[]) => unregisterAllMock(...args),
  isRegistered: (...args: unknown[]) => isRegisteredMock(...args),
}));

const invokeMock = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

const consoleWarnMock = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

const userSettingsStoreMock = {
  userSettings: reactive({
    globalShortcuts: {},
  }),
  setUserSettingsStorage: vi.fn(),
};

const extensionGlobalShortcuts = [] as Array<{
  extensionId: string;
  commandId: string;
  commandTitle: string;
  keys: {
    ctrl?: boolean;
    alt?: boolean;
    shift?: boolean;
    meta?: boolean;
    key: string;
  };
  source: 'system' | 'user';
}>;

const executeCommandMock = vi.fn();

vi.mock('@/stores/storage/user-settings', () => ({
  useUserSettingsStore: () => userSettingsStoreMock,
}));

vi.mock('@/stores/runtime/extensions', () => ({
  useExtensionsStore: () => ({
    installedExtensions: [
      {
        id: 'sigma.excalidraw',
        manifest: {
          name: 'Excalidraw',
        },
      },
    ],
    getGlobalCommandShortcuts: () => extensionGlobalShortcuts,
    executeCommand: executeCommandMock,
  }),
}));

import { useGlobalShortcutsStore } from '@/stores/runtime/global-shortcuts';

describe('globalShortcuts store', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    getCurrentWebviewWindowMock.mockReset();
    registerMock.mockReset();
    unregisterMock.mockReset();
    unregisterAllMock.mockReset();
    isRegisteredMock.mockReset();
    // The mocked bridge reports absent before registration and present after.
    isRegisteredMock.mockImplementation(async (shortcut: string) => {
      const registration = registerMock.mock.calls.map(([key]) => key).lastIndexOf(shortcut);
      const release = unregisterMock.mock.calls.map(([key]) => key).lastIndexOf(shortcut);
      return registration !== -1 && (release === -1
        || registerMock.mock.invocationCallOrder[registration] > unregisterMock.mock.invocationCallOrder[release]);
    });
    invokeMock.mockReset();
    invokeMock.mockResolvedValue(undefined);
    userSettingsStoreMock.userSettings.globalShortcuts = {};
    userSettingsStoreMock.setUserSettingsStorage.mockReset();
    extensionGlobalShortcuts.splice(0, extensionGlobalShortcuts.length);
    executeCommandMock.mockReset();
    consoleWarnMock.mockClear();
  });

  it('does not register OS global shortcuts when the webview label is not main', async () => {
    getCurrentWebviewWindowMock.mockReturnValue({ label: 'quick-view' });
    registerMock.mockResolvedValue(undefined);

    const globalShortcutsStore = useGlobalShortcutsStore();
    await globalShortcutsStore.init();

    expect(registerMock).not.toHaveBeenCalled();
    expect(globalShortcutsStore.isInitialized).toBe(false);
  });

  it('initializes main with no implicit global focus shortcut, including a missing settings key', async () => {
    getCurrentWebviewWindowMock.mockReturnValue({ label: 'main' });
    const store = useGlobalShortcutsStore();
    expect(store.getShortcutString('launchApp')).toBe('');
    await store.init();
    expect(registerMock).not.toHaveBeenCalled();
    expect(unregisterMock).not.toHaveBeenCalled();
    expect(store.isInitialized).toBe(true);
    expect(invokeMock).toHaveBeenLastCalledWith('update_tray_shortcut', { shortcut: '' });
  });

  it('preserves explicit opt-out and defaults reset to unassigned', async () => {
    getCurrentWebviewWindowMock.mockReturnValue({ label: 'main' });
    userSettingsStoreMock.userSettings.globalShortcuts = { launchApp: '' };
    const store = useGlobalShortcutsStore();
    await store.init();
    await store.resetShortcut('launchApp');
    expect(store.getShortcutString('launchApp')).toBe('');
    expect(registerMock).not.toHaveBeenCalled();
    expect(unregisterMock).not.toHaveBeenCalled();
  });

  it.each(['Super+E', 'Super+Shift+E', 'windows+E', 'Win+E', 'Meta+E', 'Command+E', 'Control+LWin+E'])(
    'does not register or unregister a saved reserved shortcut %s', async (shortcut) => {
      getCurrentWebviewWindowMock.mockReturnValue({ label: 'main' });
      userSettingsStoreMock.userSettings.globalShortcuts = { launchApp: shortcut };
      const store = useGlobalShortcutsStore();
      await store.init();
      expect(store.getShortcutString('launchApp')).toBe('');
      expect(registerMock).not.toHaveBeenCalled();
      expect(unregisterMock).not.toHaveBeenCalled();
      expect(userSettingsStoreMock.userSettings.globalShortcuts).toEqual({ launchApp: shortcut });
      await store.resetShortcut('launchApp');
      expect(registerMock).not.toHaveBeenCalled();
      expect(unregisterMock).not.toHaveBeenCalled();
    },
  );

  it('rejects Win key assignments without touching the previous valid binding', async () => {
    getCurrentWebviewWindowMock.mockReturnValue({ label: 'main' });
    registerMock.mockResolvedValue(undefined);
    userSettingsStoreMock.userSettings.globalShortcuts = { launchApp: 'Control+Alt+F' };
    const store = useGlobalShortcutsStore();
    await store.init();
    expect(await store.setShortcut('launchApp', {
      key: 'e',
      meta: true,
    })).toBe(false);
    expect(await store.setShortcut('launchApp', {
      key: 'Super+E',
      ctrl: true,
    })).toBe(false);
    expect(registerMock).toHaveBeenCalledTimes(1);
    expect(unregisterMock).not.toHaveBeenCalled();
    expect(store.getShortcutString('launchApp')).toBe('Control+Alt+F');
  });

  it('manually registers Ctrl+Alt+E only after explicit assignment and focuses a running main window', async () => {
    getCurrentWebviewWindowMock.mockReturnValue({ label: 'main' });
    registerMock.mockResolvedValue(undefined);
    const store = useGlobalShortcutsStore();
    await store.init();
    expect(registerMock).not.toHaveBeenCalled();
    expect(await store.setShortcut('launchApp', {
      ctrl: true,
      alt: true,
      key: 'e',
    })).toBe(true);
    expect(registerMock).toHaveBeenCalledWith('Control+Alt+E', expect.any(Function));
    expect(store.getShortcutLabel('launchApp')).toBe('Ctrl+Alt+E');
    expect(unregisterMock).not.toHaveBeenCalled();
    expect(userSettingsStoreMock.userSettings.globalShortcuts).toEqual({ launchApp: 'Control+Alt+E' });
    expect(invokeMock).toHaveBeenLastCalledWith('update_tray_shortcut', { shortcut: 'Ctrl+Alt+E' });
    const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    const window = {
      show: vi.fn(),
      unminimize: vi.fn(),
      setFocus: vi.fn(),
    };
    vi.mocked(WebviewWindow.getByLabel).mockResolvedValueOnce(window as unknown as InstanceType<typeof WebviewWindow>);
    const callback = registerMock.mock.calls[0]?.[1];
    await callback({ state: 'Pressed' });
    expect(window.show).toHaveBeenCalledOnce();
    expect(window.unminimize).toHaveBeenCalledOnce();
    expect(window.setFocus).toHaveBeenCalledOnce();
  });

  it('does not replace a process-local shortcut with unknown ownership', async () => {
    getCurrentWebviewWindowMock.mockReturnValue({ label: 'main' });
    isRegisteredMock.mockResolvedValue(true);
    const store = useGlobalShortcutsStore();
    await store.init();
    expect(await store.setShortcut('launchApp', {
      ctrl: true,
      alt: true,
      key: 'e',
    })).toBe(false);
    await store.cleanup();
    expect(registerMock).not.toHaveBeenCalled();
    expect(unregisterMock).not.toHaveBeenCalled();
    expect(unregisterAllMock).not.toHaveBeenCalled();
  });

  it('refuses a native occupied key without unregistering or changing the prior binding', async () => {
    getCurrentWebviewWindowMock.mockReturnValue({ label: 'main' });
    registerMock.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('occupied'));
    userSettingsStoreMock.userSettings.globalShortcuts = { launchApp: 'Control+Alt+F' };
    const store = useGlobalShortcutsStore();
    await store.init();
    expect(await store.setShortcut('launchApp', {
      ctrl: true,
      alt: true,
      key: 'e',
    })).toBe(false);
    expect(unregisterMock).not.toHaveBeenCalled();
    expect(store.getShortcutString('launchApp')).toBe('Control+Alt+F');
    expect(userSettingsStoreMock.userSettings.globalShortcuts).toEqual({ launchApp: 'Control+Alt+F' });
  });

  it('registers extension command shortcuts as OS global shortcuts', async () => {
    getCurrentWebviewWindowMock.mockReturnValue({ label: 'main' });
    registerMock.mockResolvedValue(undefined);
    extensionGlobalShortcuts.push({
      extensionId: 'sigma.excalidraw',
      commandId: 'sigma.excalidraw.openPage',
      commandTitle: 'Open Excalidraw',
      keys: {
        ctrl: true,
        shift: true,
        key: 'e',
      },
      source: 'system',
    });

    const globalShortcutsStore = useGlobalShortcutsStore();
    await globalShortcutsStore.init();

    expect(registerMock).toHaveBeenCalledWith(
      'Control+Shift+E',
      expect.any(Function),
    );
    expect(globalShortcutsStore.extensionDefinitions).toHaveLength(1);
    expect(globalShortcutsStore.getExtensionShortcutLabel('sigma.excalidraw.openPage')).toBe('Ctrl+Shift+E');
  });

  it('registers only free extension keys without pre-emptive unregister', async () => {
    getCurrentWebviewWindowMock.mockReturnValue({ label: 'main' });
    registerMock.mockResolvedValue(undefined);
    extensionGlobalShortcuts.push({
      extensionId: 'sigma.excalidraw',
      commandId: 'sigma.excalidraw.openPage',
      commandTitle: 'Open Excalidraw',
      keys: {
        ctrl: true,
        alt: true,
        key: 'e',
      },
      source: 'system',
    });
    const store = useGlobalShortcutsStore();
    await store.init();
    expect(registerMock).toHaveBeenCalledWith('Control+Alt+E', expect.any(Function));
    expect(unregisterMock).not.toHaveBeenCalled();
    expect(await store.setShortcut('launchApp', {
      ctrl: true,
      alt: true,
      key: 'e',
    })).toBe(false);
    expect(registerMock).toHaveBeenCalledTimes(1);
    expect(unregisterMock).not.toHaveBeenCalled();
    expect(store.getShortcutString('launchApp')).toBe('');
    await store.resetShortcut('launchApp');
    expect(unregisterMock).not.toHaveBeenCalled();
    await registerMock.mock.calls[0]?.[1]({ state: 'Pressed' });
    expect(executeCommandMock).toHaveBeenCalledWith('sigma.excalidraw.openPage');
  });

  it('allows explicit custom global shortcuts to be unassigned and resets to off', async () => {
    getCurrentWebviewWindowMock.mockReturnValue({ label: 'main' });
    registerMock.mockResolvedValue(undefined);
    userSettingsStoreMock.userSettings.globalShortcuts = { launchApp: 'Control+Alt+E' };
    const store = useGlobalShortcutsStore();
    await store.init();
    await store.unsetShortcut('launchApp');
    expect(store.getShortcutLabel('launchApp')).toBe('');
    expect(userSettingsStoreMock.userSettings.globalShortcuts).toEqual({ launchApp: '' });
    expect(unregisterMock).toHaveBeenCalledExactlyOnceWith('Control+Alt+E');
    await store.resetShortcut('launchApp');
    expect(registerMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenLastCalledWith('update_tray_shortcut', { shortcut: '' });
  });

  it('replaces only the previous owned binding after a new key registers', async () => {
    getCurrentWebviewWindowMock.mockReturnValue({ label: 'main' });
    registerMock.mockResolvedValue(undefined);
    userSettingsStoreMock.userSettings.globalShortcuts = { launchApp: 'Control+Alt+F' };
    const store = useGlobalShortcutsStore();
    await store.init();
    expect(await store.setShortcut('launchApp', {
      ctrl: true,
      alt: true,
      key: 'e',
    })).toBe(true);
    expect(registerMock.mock.invocationCallOrder[1]).toBeLessThan(unregisterMock.mock.invocationCallOrder[0]);
    expect(unregisterMock).toHaveBeenCalledExactlyOnceWith('Control+Alt+F');
    expect(store.getShortcutString('launchApp')).toBe('Control+Alt+E');
    await store.cleanup();
    expect(unregisterMock).toHaveBeenLastCalledWith('Control+Alt+E');
    expect(unregisterAllMock).not.toHaveBeenCalled();
  });

  it('rolls back only the new owned binding if previous release fails', async () => {
    getCurrentWebviewWindowMock.mockReturnValue({ label: 'main' });
    registerMock.mockResolvedValue(undefined);
    unregisterMock.mockRejectedValueOnce(new Error('release failed')).mockResolvedValueOnce(undefined);
    userSettingsStoreMock.userSettings.globalShortcuts = { launchApp: 'Control+Alt+F' };
    const store = useGlobalShortcutsStore();
    await store.init();
    expect(await store.setShortcut('launchApp', {
      ctrl: true,
      alt: true,
      key: 'e',
    })).toBe(false);
    expect(unregisterMock.mock.calls).toEqual([['Control+Alt+F'], ['Control+Alt+E']]);
    expect(store.getShortcutString('launchApp')).toBe('Control+Alt+F');
  });

  it('does not let duplicate extension command shortcuts replace each other', async () => {
    getCurrentWebviewWindowMock.mockReturnValue({ label: 'main' });
    registerMock.mockResolvedValue(undefined);
    unregisterMock.mockResolvedValue(undefined);
    extensionGlobalShortcuts.push(
      {
        extensionId: 'sigma.excalidraw',
        commandId: 'sigma.excalidraw.openPage',
        commandTitle: 'Open Excalidraw',
        keys: {
          ctrl: true,
          shift: true,
          key: 'e',
        },
        source: 'system',
      },
      {
        extensionId: 'sigma.excalidraw',
        commandId: 'sigma.excalidraw.exportPage',
        commandTitle: 'Export Excalidraw',
        keys: {
          ctrl: true,
          shift: true,
          key: 'e',
        },
        source: 'system',
      },
    );

    const globalShortcutsStore = useGlobalShortcutsStore();
    await globalShortcutsStore.init();

    const controlShiftERegistrations = registerMock.mock.calls.filter(
      ([shortcut]) => shortcut === 'Control+Shift+E',
    );
    const controlShiftEHandler = controlShiftERegistrations[0]?.[1] as (shortcutEvent: { state: string }) => Promise<void>;

    expect(controlShiftERegistrations).toHaveLength(1);
    expect(consoleWarnMock).toHaveBeenCalledWith(
      expect.stringContaining('already registered for "sigma.excalidraw.openPage"'),
    );

    await controlShiftEHandler({ state: 'Pressed' });

    expect(executeCommandMock).toHaveBeenCalledWith('sigma.excalidraw.openPage');
    expect(executeCommandMock).not.toHaveBeenCalledWith('sigma.excalidraw.exportPage');

    const controlShiftEUnregistrationsBeforeChange = unregisterMock.mock.calls.filter(
      ([shortcut]) => shortcut === 'Control+Shift+E',
    );

    await globalShortcutsStore.setExtensionShortcut('sigma.excalidraw.exportPage', {
      ctrl: true,
      alt: true,
      key: 'e',
    });

    const controlShiftEUnregistrationsAfterChange = unregisterMock.mock.calls.filter(
      ([shortcut]) => shortcut === 'Control+Shift+E',
    );

    expect(controlShiftEUnregistrationsAfterChange).toHaveLength(controlShiftEUnregistrationsBeforeChange.length);
    expect(registerMock).toHaveBeenCalledWith(
      'Control+Alt+E',
      expect.any(Function),
    );
  });
});
