// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { nextTick } from 'vue';
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { USER_SETTINGS_SCHEMA_VERSION } from '@/stores/schemas/user-settings';
import { createDefaultTerminalSettings } from '@/utils/default-terminal';
import {
  USER_SETTINGS_INFO_PANEL_SHOW_CHANGED_EVENT,
  USER_SETTINGS_THEME_CHANGED_EVENT,
  useUserSettingsStore,
} from '@/stores/storage/user-settings';
import type { StartupStorageFileBootstrap } from '@/stores/storage/utils/startup-storage-bootstrap';
import type { NavigatorFolderSettingsMap, Theme } from '@/types/user-settings';
import { normalizePathForComparison } from '@/utils/file-operation-paths';
import { usePlatformStore } from '@/stores/runtime/platform';

type SettingsEventCallback = (event: {
  payload: {
    theme?: Theme;
    show?: boolean;
  };
}) => void;

const {
  emitMock,
  lazyStoreSaveMock,
  lazyStoreSetMock,
  listenMock,
  themeEventCallbacks,
  webviewSetZoomMock,
} = vi.hoisted(() => ({
  emitMock: vi.fn(),
  lazyStoreSaveMock: vi.fn(),
  lazyStoreSetMock: vi.fn(),
  listenMock: vi.fn(),
  themeEventCallbacks: new Map<string, SettingsEventCallback>(),
  webviewSetZoomMock: vi.fn(),
}));

vi.mock('@tauri-apps/plugin-store', () => ({
  LazyStore: class {
    async save(): Promise<void> {
      await lazyStoreSaveMock();
    }

    async set(key: string, value: unknown): Promise<void> {
      await lazyStoreSetMock(key, value);
    }

    async entries(): Promise<[string, unknown][]> {
      return [];
    }
  },
}));

vi.mock('@tauri-apps/api/event', () => ({
  emit: emitMock,
  listen: listenMock,
}));

vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({
    setZoom: webviewSetZoomMock,
  }),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/path', () => ({
  appDataDir: vi.fn(),
}));

vi.mock('@/stores/storage/user-paths', () => ({
  useUserPathsStore: () => ({
    customPaths: {
      appUserDataSettingsPath: '/tmp/user-data/user-settings.json',
    },
  }),
}));

function createUserSettingsBootstrap(theme: Theme): StartupStorageFileBootstrap {
  return {
    path: '/tmp/user-data/user-settings.json',
    status: 'ready',
    data: {
      __schemaVersion: USER_SETTINGS_SCHEMA_VERSION,
      theme,
    },
    schemaVersion: USER_SETTINGS_SCHEMA_VERSION,
    error: null,
    recovery: null,
  };
}

describe('user settings theme sync', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    document.documentElement.className = '';
    document.documentElement.style.cssText = '';
    emitMock.mockReset().mockResolvedValue(undefined);
    lazyStoreSaveMock.mockReset();
    lazyStoreSetMock.mockReset();
    webviewSetZoomMock.mockReset();
    themeEventCallbacks.clear();
    listenMock.mockReset().mockImplementation(async (
      eventName: string,
      callback: SettingsEventCallback,
    ) => {
      themeEventCallbacks.set(eventName, callback);

      return vi.fn();
    });

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
      })),
    });
  });

  it('applies bounded font choices immediately to the entire document, persists and restores them without changing zoom', async () => {
    const store = useUserSettingsStore();
    await store.init(createUserSettingsBootstrap('dark'));
    const root = document.documentElement;
    expect(root.style.getPropertyValue('--personal-font-size')).toBe('16px');
    const originalZoom = store.userSettings.UIZoomLevel;
    webviewSetZoomMock.mockClear();

    await store.set('text.fontSize', 19);
    await store.set('text.font', 'Microsoft YaHei');
    expect(root.style.getPropertyValue('--personal-font-size')).toBe('19px');
    expect(root.style.getPropertyValue('--personal-font-scale')).toBe('1.1875');
    expect(root.style.getPropertyValue('--default-font-family')).toContain('"Microsoft YaHei"');
    expect(store.defaultFontFamily).toBe(root.style.getPropertyValue('--default-font-family'));
    expect(lazyStoreSetMock).toHaveBeenCalledWith('text.fontSize', 19);
    expect(lazyStoreSetMock).toHaveBeenCalledWith('text.font', 'Microsoft YaHei');
    expect(store.userSettings.UIZoomLevel).toBe(originalZoom);
    expect(webviewSetZoomMock).not.toHaveBeenCalled();

    setActivePinia(createPinia());
    const restored = useUserSettingsStore();
    const bootstrap = createUserSettingsBootstrap('dark');
    bootstrap.data = {
      ...bootstrap.data,
      'text.font': 'Microsoft YaHei',
      'text.fontSize': 19,
    };
    await restored.init(bootstrap);
    expect(root.style.getPropertyValue('--personal-font-size')).toBe('19px');
    expect(restored.userSettings.text.font).toBe('Microsoft YaHei');
    await restored.setMany([
      {
        key: 'text.fontSize',
        value: 16,
      },
      {
        key: 'text.font',
        value: 'system-ui',
      },
    ]);
    expect(root.style.getPropertyValue('--personal-font-size')).toBe('16px');
    expect(restored.defaultFontFamily).toContain('system-ui');
    expect(lazyStoreSetMock).toHaveBeenCalledWith('text.fontSize', 16);
    expect(lazyStoreSetMock).toHaveBeenCalledWith('text.font', 'system-ui');
  });

  it('serializes rapid typography writes and a reset while preview stays immediate', async () => {
    const store = useUserSettingsStore();
    await store.init(createUserSettingsBootstrap('dark'));
    lazyStoreSetMock.mockClear();
    let releaseFirst: (() => void) | undefined;
    const firstWrite = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    lazyStoreSetMock.mockImplementationOnce(() => firstWrite);
    const larger = store.set('text.fontSize', 19);
    const smaller = store.set('text.fontSize', 14);
    const reset = store.setMany([
      {
        key: 'text.font',
        value: 'system-ui',
      },
      {
        key: 'text.fontSize',
        value: 16,
      },
    ]);
    expect(store.userSettings.text.fontSize).toBe(16);
    expect(document.documentElement.style.getPropertyValue('--personal-font-size')).toBe('16px');
    expect(store.isTypographySaving).toBe(true);
    await Promise.resolve();
    expect(lazyStoreSetMock).toHaveBeenCalledTimes(1);
    releaseFirst?.();
    await Promise.all([larger, smaller, reset]);
    expect(lazyStoreSetMock.mock.calls).toEqual([
      ['text.font', 'system-ui'], ['text.fontSize', 19],
      ['text.font', 'system-ui'], ['text.fontSize', 14],
      ['text.font', 'system-ui'], ['text.fontSize', 16],
    ]);
    expect(store.isTypographySaving).toBe(false);
    expect(store.typographySaveFailed).toBe(false);
  });

  it('reports a failed typography save and retries the full pair on a subsequent change', async () => {
    const store = useUserSettingsStore();
    await store.init(createUserSettingsBootstrap('dark'));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      lazyStoreSaveMock.mockRejectedValueOnce(new Error('storage error'));
      await store.set('text.font', 'Segoe UI');
      expect(store.userSettings.text.font).toBe('Segoe UI');
      expect(store.typographySaveFailed).toBe(true);
      lazyStoreSetMock.mockClear();
      await store.set('text.fontSize', 19);
      expect(lazyStoreSetMock.mock.calls).toEqual([['text.font', 'Segoe UI'], ['text.fontSize', 19]]);
      expect(store.typographySaveFailed).toBe(false);
    }
    finally {
      consoleError.mockRestore();
    }
  });

  it('normalizes corrupt loaded and out-of-range font settings before persistence', async () => {
    const store = useUserSettingsStore();
    const bootstrap = createUserSettingsBootstrap('dark');
    bootstrap.data = {
      ...bootstrap.data,
      'text.font': '',
      'text.fontSize': '100',
    };
    await store.init(bootstrap);
    expect(store.userSettings.text).toEqual({
      font: 'system-ui',
      fontSize: 16,
    });
    await store.set('text.fontSize', 100);
    expect(store.userSettings.text.fontSize).toBe(19);
    expect(lazyStoreSetMock).toHaveBeenCalledWith('text.fontSize', 19);
    await store.setMany([{
      key: 'text.fontSize',
      value: 0,
    }]);
    expect(store.userSettings.text.fontSize).toBe(14);
    expect(lazyStoreSetMock).toHaveBeenCalledWith('text.fontSize', 14);
  });

  describe('theme transition', () => {
    const startViewTransitionMock = vi.fn((applyThemeChange: () => void) => {
      applyThemeChange();
      return {
        ready: Promise.resolve(),
        skipTransition: vi.fn(),
      };
    });

    beforeEach(() => {
      startViewTransitionMock.mockClear();
      Object.defineProperty(document, 'startViewTransition', {
        configurable: true,
        writable: true,
        value: startViewTransitionMock,
      });
      Object.defineProperty(document.documentElement, 'animate', {
        configurable: true,
        writable: true,
        value: vi.fn(() => ({
          finished: Promise.resolve(),
          cancel: vi.fn(),
        })),
      });
    });

    afterEach(() => {
      Reflect.deleteProperty(document, 'startViewTransition');
      Reflect.deleteProperty(document.documentElement, 'animate');
    });

    it('animates theme changes after startup', async () => {
      const userSettingsStore = useUserSettingsStore();

      await userSettingsStore.init(createUserSettingsBootstrap('dark'));
      await userSettingsStore.set('theme', 'light');
      await nextTick();

      expect(startViewTransitionMock).toHaveBeenCalledTimes(1);
    });

    it('changes the theme without a view transition when webview compositing is off', async () => {
      usePlatformStore().webviewCompositingDisabled = true;
      const userSettingsStore = useUserSettingsStore();

      await userSettingsStore.init(createUserSettingsBootstrap('dark'));
      await userSettingsStore.set('theme', 'light');
      await nextTick();

      expect(startViewTransitionMock).not.toHaveBeenCalled();
      expect(document.documentElement.classList.contains('dark')).toBe(false);
    });
  });

  it('starts V2.5 ungrouped, tree closed, manual size and light animation; remembers opening the tree', async () => {
    const store = useUserSettingsStore();
    await store.init(createUserSettingsBootstrap('dark'));
    expect(store.userSettings.navigator.navigationPanel.show).toBe(false);
    expect(store.userSettings.navigator.grouping).toBe('none');
    expect(store.userSettings.navigator.folderSizeMode).toBe('manual');
    expect(store.userSettings.uiElements.animationsEnabled).toBe(true);
    await store.set('navigator.navigationPanel.show', true);
    await store.set('navigator.folderSizeMode', 'automatic');
    await store.set('uiElements.animationsEnabled', false);
    expect(lazyStoreSetMock).toHaveBeenCalledWith('navigator.navigationPanel.show', true);
    expect(lazyStoreSetMock).toHaveBeenCalledWith('navigator.folderSizeMode', 'automatic');
    expect(lazyStoreSetMock).toHaveBeenCalledWith('uiElements.animationsEnabled', false);
    expect(document.documentElement.dataset.sigmaMotion).toBe('reduced');
    setActivePinia(createPinia());
    const reopened = useUserSettingsStore();
    const bootstrap = createUserSettingsBootstrap('dark');
    bootstrap.data = {
      ...bootstrap.data,
      'navigator.navigationPanel.show': true,
      'navigator.folderSizeMode': 'automatic',
      'uiElements.animationsEnabled': false,
    };
    await reopened.init(bootstrap);
    expect(reopened.userSettings.navigator.navigationPanel.show).toBe(true);
    expect(reopened.userSettings.navigator.folderSizeMode).toBe('automatic');
    expect(reopened.userSettings.uiElements.animationsEnabled).toBe(false);
    expect(document.documentElement.dataset.sigmaMotion).toBe('reduced');
  });

  it('starts Personal V2.3 with glass appearance and persists validated settings across bootstrap', async () => {
    const store = useUserSettingsStore();
    const initialBootstrap = createUserSettingsBootstrap('dark');
    await store.init(initialBootstrap);

    expect(store.userSettings.infusion.enabled).toBe(true);
    expect(store.userSettings.infusion.pages[''].blur).toBe(44);
    expect(store.userSettings.infusion.pages[''].opacity).toBe(22);
    expect(store.userSettings.personalAppearance.sidebarWidthPx).toBe(220);
    expect(store.userSettings.personalAppearance.driveColor).toBe('#82c9f6');

    await store.set('personalAppearance.sidebarWidthPx', 285);
    await store.set('personalAppearance.sidebarCollapsed', true);
    await store.set('personalAppearance.driveOverrides', { 'D:': '#aabbcc' });
    await store.set('personalAppearance.directoryColumnWidths', { 'D:/test': 360 });
    await store.set('infusion.enabled', false);

    expect(lazyStoreSetMock).toHaveBeenCalledWith('personalAppearance.sidebarWidthPx', 285);
    expect(lazyStoreSetMock).toHaveBeenCalledWith('personalAppearance.sidebarCollapsed', true);
    expect(lazyStoreSetMock).toHaveBeenCalledWith('personalAppearance.driveOverrides', { 'D:': '#aabbcc' });
    expect(lazyStoreSetMock).toHaveBeenCalledWith('personalAppearance.directoryColumnWidths', { 'D:/test': 360 });
    expect(lazyStoreSetMock).toHaveBeenCalledWith('infusion.enabled', false);

    setActivePinia(createPinia());
    const restoredStore = useUserSettingsStore();
    await restoredStore.init({
      ...initialBootstrap,
      data: {
        ...initialBootstrap.data,
        'personalAppearance.sidebarWidthPx': 285,
        'personalAppearance.sidebarCollapsed': true,
        'personalAppearance.driveOverrides': { 'D:': '#aabbcc' },
        'personalAppearance.directoryColumnWidths': { 'D:/test': 360 },
        'infusion.enabled': false,
      },
    });
    expect(restoredStore.userSettings.personalAppearance.sidebarWidthPx).toBe(285);
    expect(restoredStore.userSettings.personalAppearance.sidebarCollapsed).toBe(true);
    expect(restoredStore.userSettings.personalAppearance.driveOverrides).toEqual({ 'D:': '#aabbcc' });
    expect(restoredStore.userSettings.personalAppearance.directoryColumnWidths).toEqual({ 'D:/test': 360 });
    expect(restoredStore.userSettings.infusion.enabled).toBe(false);
  });

  it('broadcasts theme changes to secondary windows', async () => {
    const userSettingsStore = useUserSettingsStore();

    await userSettingsStore.init(createUserSettingsBootstrap('dark'));
    emitMock.mockClear();

    await userSettingsStore.set('theme', 'light');

    expect(emitMock).toHaveBeenCalledWith(USER_SETTINGS_THEME_CHANGED_EVENT, { theme: 'light' });
  });

  it('applies theme changes from other windows without writing them back', async () => {
    const userSettingsStore = useUserSettingsStore();

    await userSettingsStore.init(createUserSettingsBootstrap('dark'));
    emitMock.mockClear();
    lazyStoreSaveMock.mockClear();
    lazyStoreSetMock.mockClear();

    themeEventCallbacks.get(USER_SETTINGS_THEME_CHANGED_EVENT)?.({
      payload: {
        theme: 'light',
      },
    });
    await nextTick();

    expect(userSettingsStore.userSettings.theme).toBe('light');
    expect(lazyStoreSetMock).not.toHaveBeenCalled();
    expect(lazyStoreSaveMock).not.toHaveBeenCalled();
    expect(emitMock).not.toHaveBeenCalled();
  });
});

describe('user settings folder settings path lifecycle', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    emitMock.mockReset().mockResolvedValue(undefined);
    lazyStoreSaveMock.mockReset();
    lazyStoreSetMock.mockReset();
    webviewSetZoomMock.mockReset();
    themeEventCallbacks.clear();
    listenMock.mockReset().mockImplementation(async (
      eventName: string,
      callback: SettingsEventCallback,
    ) => {
      themeEventCallbacks.set(eventName, callback);

      return vi.fn();
    });

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
      })),
    });
  });

  it('persists and reloads folder display metadata and the relative modification color toggle', async () => {
    const store = useUserSettingsStore();
    await store.init(createUserSettingsBootstrap('dark'));

    const metadata = [{
      path: 'C:/work/Original',
      alias: '研发',
      color: '#2563eb',
    }];
    await store.set('navigator.folderDisplayCustomizations', metadata);
    await store.set('dateTime.showModificationAgeColors', true);

    expect(lazyStoreSetMock).toHaveBeenCalledWith('navigator.folderDisplayCustomizations', metadata);
    expect(lazyStoreSetMock).toHaveBeenCalledWith('dateTime.showModificationAgeColors', true);
    expect(lazyStoreSaveMock).toHaveBeenCalled();
    setActivePinia(createPinia());

    const loaded = useUserSettingsStore();
    const bootstrap = createUserSettingsBootstrap('dark');
    bootstrap.data = {
      ...bootstrap.data,
      'navigator.folderDisplayCustomizations': metadata,
      'dateTime.showModificationAgeColors': true,
    };
    await loaded.init(bootstrap);

    expect(loaded.userSettings.navigator.folderDisplayCustomizations).toEqual(metadata);
    expect(loaded.userSettings.dateTime.showModificationAgeColors).toBe(true);

    await loaded.set('navigator.folderDisplayCustomizations', []);
    expect(lazyStoreSetMock).toHaveBeenCalledWith('navigator.folderDisplayCustomizations', []);
  });

  it('remaps folder settings when a directory is renamed', async () => {
    const userSettingsStore = useUserSettingsStore();
    await userSettingsStore.init(createUserSettingsBootstrap('dark'));

    const folderSettings = {
      layout: 'grid' as const,
      listSortColumn: 'modified' as const,
      listSortDirection: 'desc' as const,
      gridSortColumn: 'name' as const,
      gridSortDirection: 'asc' as const,
      showHiddenFiles: true,
      grouping: 'kind' as const,
    };

    await userSettingsStore.set('navigator.folderSettings', {
      'C:/Users/aleks/Old': folderSettings,
      'C:/Users/aleks/Old/Nested': folderSettings,
    });

    await userSettingsStore.handlePathRenamed('C:/Users/aleks/Old', 'C:/Users/aleks/New');

    expect(userSettingsStore.userSettings.navigator.folderSettings).toEqual({
      'C:/Users/aleks/New': folderSettings,
      'C:/Users/aleks/New/Nested': folderSettings,
    });
  });

  it('removes folder settings when a directory is deleted', async () => {
    const userSettingsStore = useUserSettingsStore();
    await userSettingsStore.init(createUserSettingsBootstrap('dark'));

    const folderSettings = {
      layout: 'list' as const,
      listSortColumn: null,
      listSortDirection: 'asc' as const,
      gridSortColumn: 'name' as const,
      gridSortDirection: 'asc' as const,
      showHiddenFiles: false,
      grouping: 'none' as const,
    };

    await userSettingsStore.set('navigator.folderSettings', {
      'C:/Users/aleks/Deleted': folderSettings,
      'C:/Users/aleks/Keep': folderSettings,
    });

    await userSettingsStore.handlePathsDeleted(['C:/Users/aleks/Deleted']);

    expect(userSettingsStore.userSettings.navigator.folderSettings).toEqual({
      [normalizePathForComparison('C:/Users/aleks/Keep')]: folderSettings,
    });
  });

  it('does not fill other folder snapshots from current global values when remapping', async () => {
    const userSettingsStore = useUserSettingsStore();
    await userSettingsStore.init(createUserSettingsBootstrap('dark'));

    const partialSettings = {
      layout: 'list',
    };
    const fullSettings = {
      layout: 'grid' as const,
      listSortColumn: 'modified' as const,
      listSortDirection: 'desc' as const,
      gridSortColumn: 'name' as const,
      gridSortDirection: 'asc' as const,
      showHiddenFiles: true,
      grouping: 'modified' as const,
    };

    await userSettingsStore.set('navigator.folderSettings', {
      'C:/Users/aleks/Old': fullSettings,
      'C:/Users/aleks/Keep': partialSettings,
    } as unknown as NavigatorFolderSettingsMap);

    await userSettingsStore.handlePathRenamed('C:/Users/aleks/Old', 'C:/Users/aleks/New');

    expect(userSettingsStore.userSettings.navigator.folderSettings).toEqual({
      'C:/Users/aleks/New': fullSettings,
      'C:/Users/aleks/Keep': partialSettings,
    });
  });
});

describe('user settings infusion blend settings', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    emitMock.mockReset().mockResolvedValue(undefined);
    listenMock.mockReset().mockResolvedValue(vi.fn());
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
      })),
    });
  });

  function createBootstrap(data: Record<string, unknown>): StartupStorageFileBootstrap {
    return {
      path: '/tmp/user-data/user-settings.json',
      status: 'ready',
      data: {
        __schemaVersion: USER_SETTINGS_SCHEMA_VERSION,
        ...data,
      },
      schemaVersion: USER_SETTINGS_SCHEMA_VERSION,
      error: null,
      recovery: null,
    };
  }

  it('loads old settings without blend target and fill color unchanged', async () => {
    const userSettingsStore = useUserSettingsStore();
    await userSettingsStore.init(createBootstrap({
      'infusion.pages.global.mixBlendMode': 'overlay',
      'infusion.pages.global.opacity': 25,
      'infusion.pages.global.blur': 12,
    }));

    const globalPage = userSettingsStore.userSettings.infusion.pages[''];

    expect(globalPage.mixBlendMode).toBe('overlay');
    expect(globalPage.opacity).toBe(25);
    expect(globalPage.blur).toBe(12);
    expect(globalPage.blendTarget).toBe('ui');
    expect(globalPage.blendTint).toBe('#3b82f6');
    expect(userSettingsStore.userSettings.infusion.pages.home.mixBlendMode).toBe('normal');
  });

  it('loads saved blend target and fill color', async () => {
    const userSettingsStore = useUserSettingsStore();
    await userSettingsStore.init(createBootstrap({
      'infusion.pages.home.mixBlendMode': 'plus-lighter',
      'infusion.pages.home.blendTarget': 'fill',
      'infusion.pages.home.blendTint': '#EC4899',
    }));

    expect(userSettingsStore.userSettings.infusion.pages.home).toMatchObject({
      mixBlendMode: 'plus-lighter',
      blendTarget: 'fill',
      blendTint: '#ec4899',
    });
  });

  it('replaces invalid blend values with safe ones', async () => {
    const userSettingsStore = useUserSettingsStore();
    await userSettingsStore.init(createBootstrap({
      'infusion.pages.global.mixBlendMode': 'hue',
      'infusion.pages.global.blendTarget': 'everything',
      'infusion.pages.global.blendTint': 'url(javascript:alert(1))',
      'infusion.pages.navigator.mixBlendMode': 'pigment',
      'infusion.pages.navigator.blendTint': '#fff',
    }));

    expect(userSettingsStore.userSettings.infusion.pages['']).toMatchObject({
      mixBlendMode: 'color',
      blendTarget: 'ui',
      blendTint: '#3b82f6',
    });
    expect(userSettingsStore.userSettings.infusion.pages.navigator).toMatchObject({
      mixBlendMode: 'normal',
      blendTarget: 'ui',
      blendTint: '#3b82f6',
    });
  });
});

describe('user settings info panel visibility', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    emitMock.mockReset().mockResolvedValue(undefined);
    lazyStoreSaveMock.mockReset();
    lazyStoreSetMock.mockReset();
    webviewSetZoomMock.mockReset();
    themeEventCallbacks.clear();
    listenMock.mockReset().mockImplementation(async (
      eventName: string,
      callback: SettingsEventCallback,
    ) => {
      themeEventCallbacks.set(eventName, callback);

      return vi.fn();
    });

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
      })),
    });
  });

  it('starts with the details panel hidden when the fresh V2.3 profile has no saved choice', async () => {
    const userSettingsStore = useUserSettingsStore();

    await userSettingsStore.init(createUserSettingsBootstrap('dark'));

    expect(userSettingsStore.userSettings.navigator.infoPanel.show).toBe(false);
    expect(lazyStoreSetMock).not.toHaveBeenCalledWith('navigator.infoPanel.show', false);
    expect(lazyStoreSetMock).not.toHaveBeenCalledWith('navigator.infoPanel.show', true);
  });

  it('keeps a saved hidden info panel', async () => {
    const userSettingsStore = useUserSettingsStore();
    const bootstrap = createUserSettingsBootstrap('dark');

    if (bootstrap.data) {
      bootstrap.data['navigator.infoPanel.show'] = false;
    }

    await userSettingsStore.init(bootstrap);

    expect(userSettingsStore.userSettings.navigator.infoPanel.show).toBe(false);
    expect(lazyStoreSetMock).not.toHaveBeenCalledWith('navigator.infoPanel.show', true);
  });

  it('restores an explicitly opened details panel', async () => {
    const userSettingsStore = useUserSettingsStore();
    const bootstrap = createUserSettingsBootstrap('dark');

    if (bootstrap.data) {
      bootstrap.data['navigator.infoPanel.show'] = true;
    }

    await userSettingsStore.init(bootstrap);

    expect(userSettingsStore.userSettings.navigator.infoPanel.show).toBe(true);
    expect(lazyStoreSetMock).not.toHaveBeenCalledWith('navigator.infoPanel.show', false);
  });

  it('broadcasts info panel visibility to other windows', async () => {
    const userSettingsStore = useUserSettingsStore();

    await userSettingsStore.init(createUserSettingsBootstrap('dark'));
    emitMock.mockClear();

    await userSettingsStore.set('navigator.infoPanel.show', true);

    expect(userSettingsStore.userSettings.navigator.infoPanel.show).toBe(true);
    expect(lazyStoreSetMock).toHaveBeenCalledWith('navigator.infoPanel.show', true);
    expect(emitMock).toHaveBeenCalledWith(USER_SETTINGS_INFO_PANEL_SHOW_CHANGED_EVENT, { show: true });
  });

  it('applies info panel visibility from other windows without writing it back', async () => {
    const userSettingsStore = useUserSettingsStore();

    await userSettingsStore.init(createUserSettingsBootstrap('dark'));
    emitMock.mockClear();
    lazyStoreSaveMock.mockClear();
    lazyStoreSetMock.mockClear();

    themeEventCallbacks.get(USER_SETTINGS_INFO_PANEL_SHOW_CHANGED_EVENT)?.({
      payload: {
        show: true,
      },
    });
    await nextTick();

    expect(userSettingsStore.userSettings.navigator.infoPanel.show).toBe(true);
    expect(lazyStoreSetMock).not.toHaveBeenCalled();
    expect(lazyStoreSaveMock).not.toHaveBeenCalled();
    expect(emitMock).not.toHaveBeenCalled();
  });
});

describe('default terminal setting', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    emitMock.mockReset().mockResolvedValue(undefined);
    lazyStoreSaveMock.mockReset();
    lazyStoreSetMock.mockReset();
    webviewSetZoomMock.mockReset();
    themeEventCallbacks.clear();
    listenMock.mockReset().mockImplementation(async (
      eventName: string,
      callback: SettingsEventCallback,
    ) => {
      themeEventCallbacks.set(eventName, callback);
      return vi.fn();
    });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
      })),
    });
  });

  it('starts with no assigned global focus shortcut, including settings that omit it', async () => {
    const store = useUserSettingsStore();
    expect(store.userSettings.globalShortcuts).toEqual({ launchApp: '' });
    await store.init(createUserSettingsBootstrap('dark'));
    expect(store.userSettings.globalShortcuts).toEqual({ launchApp: '' });
  });

  it('preserves an explicitly saved non-logo global focus shortcut', async () => {
    const store = useUserSettingsStore();
    const bootstrap = createUserSettingsBootstrap('dark');
    await store.init({
      ...bootstrap,
      data: {
        ...bootstrap.data,
        globalShortcuts: { launchApp: 'Control+Alt+F' },
      },
    });
    expect(store.userSettings.globalShortcuts).toEqual({ launchApp: 'Control+Alt+F' });
  });

  it('keeps the system terminal when stored settings do not mention one', async () => {
    const userSettingsStore = useUserSettingsStore();

    expect(userSettingsStore.userSettings.terminal).toEqual(createDefaultTerminalSettings());

    await userSettingsStore.init(createUserSettingsBootstrap('dark'));

    expect(userSettingsStore.userSettings.terminal).toEqual({
      mode: 'system',
      terminalId: '',
      customCommand: '',
      customArgs: '',
    });
    expect(lazyStoreSetMock).not.toHaveBeenCalledWith('terminal.mode', 'system');
  });

  it('keeps a saved custom terminal instead of resetting it', async () => {
    const userSettingsStore = useUserSettingsStore();

    await userSettingsStore.init({
      path: '/tmp/user-data/user-settings.json',
      status: 'ready',
      data: {
        '__schemaVersion': USER_SETTINGS_SCHEMA_VERSION,
        'terminal.mode': 'custom',
        'terminal.customCommand': 'kitty',
        'terminal.customArgs': '--directory {directory}',
      },
      schemaVersion: USER_SETTINGS_SCHEMA_VERSION,
      error: null,
      recovery: null,
    });

    expect(userSettingsStore.userSettings.terminal).toEqual({
      mode: 'custom',
      terminalId: '',
      customCommand: 'kitty',
      customArgs: '--directory {directory}',
    });
  });
});
