// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { nextTick, onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useUserPathsStore } from '@/stores/storage/user-paths';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { useUserStatsStore } from '@/stores/storage/user-stats';
import { useWorkspacesStore } from '@/stores/storage/workspaces';
import { usePlatformStore } from '@/stores/runtime/platform';
import { useGlobalSearchStore } from '@/stores/runtime/global-search';
import { useAppWindowStore } from '@/stores/runtime/app-window';
import {
  BUILTIN_NAVIGATION_PAGE_SHORTCUTS,
  useShortcutsStore,
} from '@/stores/runtime/shortcuts';
import { useGlobalShortcutsStore } from '@/stores/runtime/global-shortcuts';
import { useTerminalsStore } from '@/stores/runtime/terminals';
import { useBackgroundMediaStore } from '@/stores/runtime/background-media';
import { disableWebViewFeatures } from '@/utils/disable-web-view-features';
import { useChangelog } from '@/modules/changelog';
import { useAppUpdater } from '@/modules/app-updater';
import { useExtensionsStore } from '@/stores/runtime/extensions';
import { useArchiveJobsStore } from '@/stores/runtime/archive-jobs';
import { useDeleteJobsStore } from '@/stores/runtime/delete-jobs';
import { useCopyMoveJobsStore } from '@/stores/runtime/copy-move-jobs';
import { useQuickViewStore } from '@/stores/runtime/quick-view';
import { useNavigatorIconsStore } from '@/stores/runtime/navigator-icons';
import { withTimeout } from '@/utils/with-timeout';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { SIGMA_AUTOSTART_CLI_FLAG } from '@/constants/autostart';
import { applyLaunchAtStartupPreference } from '@/utils/autostart-sync';
import { isIsolatedDataDir, isPortableDataDir } from '@/utils/app-dirs';
import {
  prelaunchConfiguredAuxiliaryWindows,
  setupAuxiliaryWindowLifecycle,
} from '@/utils/auxiliary-windows';
import {
  hasLaunchDirectoryCandidates,
  resolveLaunchTargetsFromArgs,
  type LaunchContext,
} from '@/utils/launch-directories';
import { applyUiZoomStep } from '@/utils/ui-zoom';
import { useClipboardFocusSync } from '@/composables/use-clipboard-focus-sync';
import { toggleMainWindowFullscreen } from '@/utils/window-fullscreen';
import { removeAppSplash } from '@/utils/app-splash';
import { markStartupPhase } from '@/utils/startup-profile';
import { logInitTrace, traceInitStep } from '@/utils/init-trace';
import { warmPathComparisonVolumeCache } from '@/utils/path-comparison-volume-cache';
import { preloadNavigatorRoute } from '@/utils/open-navigator-directory';
import {
  persistLastRoute,
  resolveStartupRouteLocation,
  startLastRoutePersistence,
} from '@/utils/last-route';
import { showStartupStorageRecoveryNotice } from '@/stores/storage/utils/startup-storage-recovery-notice';

const APP_LAUNCH_ARGS_EVENT = 'app-launch-args';
const STARTUP_BACKGROUND_REFRESH_TIMEOUT_MS = 1500;
const STARTUP_DIR_ENTRY_TIMEOUT_MS = 2000;
const STARTUP_ICON_THEME_PRELOAD_TIMEOUT_MS = 1000;

export function useInit() {
  const router = useRouter();
  const userSettingsStore = useUserSettingsStore();
  const userStatsStore = useUserStatsStore();
  const workspacesStore = useWorkspacesStore();
  const userPathsStore = useUserPathsStore();
  const platformStore = usePlatformStore();
  const globalSearchStore = useGlobalSearchStore();
  const appWindowStore = useAppWindowStore();
  const shortcutsStore = useShortcutsStore();
  const globalShortcutsStore = useGlobalShortcutsStore();
  const terminalsStore = useTerminalsStore();
  const backgroundMediaStore = useBackgroundMediaStore();
  const extensionsStore = useExtensionsStore();
  const archiveJobsStore = useArchiveJobsStore();
  const deleteJobsStore = useDeleteJobsStore();
  const copyMoveJobsStore = useCopyMoveJobsStore();
  const quickViewStore = useQuickViewStore();
  const navigatorIconsStore = useNavigatorIconsStore();
  const { checkAndShowChangelog } = useChangelog();
  const { initAutoCheck } = useAppUpdater();
  useClipboardFocusSync();
  let appLaunchArgsUnlisten: UnlistenFn | null = null;
  let auxiliaryWindowLifecycleUnlisten: UnlistenFn | null = null;
  const backgroundTasks = new Set<Promise<void>>();
  const initializationError = ref<string | null>(null);
  const startupRouteReady = ref(false);

  function isMainWebviewWindow(): boolean {
    return getCurrentWebviewWindow().label === 'main';
  }

  function registerShortcutHandlers() {
    shortcutsStore.registerHandler('toggleGlobalSearch', () => {
      if (!globalSearchStore.isOpen) {
        router.push({ name: 'navigator' });
        globalSearchStore.open();
      }
      else {
        globalSearchStore.close();
      }
    });

    for (const shortcut of BUILTIN_NAVIGATION_PAGE_SHORTCUTS) {
      shortcutsStore.registerHandler(shortcut.id, () => {
        router.push({ name: shortcut.routeName });
      });
    }

    shortcutsStore.registerHandler('navigatePageBack', () => {
      router.go(-1);
    });
    shortcutsStore.registerHandler('navigatePageForward', () => {
      router.go(1);
    });
    shortcutsStore.registerHandler('uiZoomIncrease', () => {
      void applyUiZoomStep(1);
    });
    shortcutsStore.registerHandler('uiZoomDecrease', () => {
      void applyUiZoomStep(-1);
    });
    shortcutsStore.registerHandler('toggleFullscreen', () => {
      void toggleMainWindowFullscreen();
    });
  }

  function unregisterShortcutHandlers() {
    shortcutsStore.unregisterHandler('toggleGlobalSearch');

    for (const shortcut of BUILTIN_NAVIGATION_PAGE_SHORTCUTS) {
      shortcutsStore.unregisterHandler(shortcut.id);
    }

    shortcutsStore.unregisterHandler('navigatePageBack');
    shortcutsStore.unregisterHandler('navigatePageForward');
    shortcutsStore.unregisterHandler('uiZoomIncrease');
    shortcutsStore.unregisterHandler('uiZoomDecrease');
    shortcutsStore.unregisterHandler('toggleFullscreen');
  }

  function shouldKeepMainWindowHidden(
    launchContext: LaunchContext,
    openedLaunchTargets: boolean,
  ): boolean {
    if (openedLaunchTargets) {
      return false;
    }

    if (launchContext.hadAbsorbedShellPaths) {
      return false;
    }

    return launchContext.hadDelegatedShellPaths && launchContext.args.length <= 1;
  }

  function isCurrentNavigationReload(): boolean {
    const [navigationEntry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];

    return navigationEntry?.type === 'reload';
  }

  async function revealMainWindow(
    launchContextOverride?: LaunchContext,
    openedLaunchTargets = false,
  ) {
    await traceInitStep('revealMainWindow:nextTick', async () => {
      await nextTick();
      await new Promise(resolve => setTimeout(resolve, 0));
    });

    // The real route is mounted. Do not show the obsolete global splash
    // and fade it out on top of an already usable window.
    removeAppSplash(true);
    const currentWindow = getCurrentWindow();

    if (currentWindow.label === 'main') {
      const launchContext = launchContextOverride ?? await traceInitStep(
        'revealMainWindow:get_launch_context',
        () => invoke<LaunchContext>('get_launch_context'),
      );
      const launchedFromOsAutostart = launchContext.args.includes(SIGMA_AUTOSTART_CLI_FLAG);
      const stayHiddenAfterAutostart = launchedFromOsAutostart
        && userSettingsStore.userSettings.launchAtStartupHidden;
      const keepHidden = stayHiddenAfterAutostart
        || shouldKeepMainWindowHidden(launchContext, openedLaunchTargets);

      if (keepHidden) {
        await traceInitStep('revealMainWindow:hide', () => currentWindow.hide());
      }
      else {
        await traceInitStep('revealMainWindow:show', () => invoke('reveal_startup_main_window'));

        if (!isCurrentNavigationReload()) {
          await traceInitStep('revealMainWindow:setFocus', () => currentWindow.setFocus());
        }
      }
    }
  }

  async function openDirectoriesFromLaunchArgs(launchContext: LaunchContext, startup = false): Promise<boolean> {
    const launchTargets = await resolveLaunchTargetsFromArgs(
      launchContext,
      path => workspacesStore.getDirEntry({
        path,
        timeoutMs: STARTUP_DIR_ENTRY_TIMEOUT_MS,
      }),
    );

    if (launchTargets.length === 0) {
      return false;
    }

    if (!startup) await router.push({ name: 'navigator' });

    for (const launchTarget of launchTargets) {
      if (startup) {
        await workspacesStore.openOrFocusTabGroup(launchTarget.directoryPath, { preloadDirectory: false });
      }
      else {
        await workspacesStore.openOrFocusTabGroup(launchTarget.directoryPath);
      }

      if (launchTarget.focusPath) {
        workspacesStore.setPendingLaunchReveal(
          launchTarget.directoryPath,
          launchTarget.focusPath,
        );
      }
    }

    if (startup) await router.push({ name: 'navigator' });
    return true;
  }

  async function applyStartupPage(
    launchContext: LaunchContext | undefined,
    openedLaunchTargets: boolean,
  ) {
    if (openedLaunchTargets || hasLaunchDirectoryCandidates(launchContext)) {
      return;
    }

    const startupRoute = resolveStartupRouteLocation(
      userSettingsStore.userSettings.startupPage ?? 'home',
      userSettingsStore.userSettings.lastRoute,
    );

    if (startupRoute) {
      await router.push(startupRoute);
    }
  }

  async function registerAppLaunchArgsListener() {
    if (appLaunchArgsUnlisten || !isMainWebviewWindow()) {
      return;
    }

    appLaunchArgsUnlisten = await listen<LaunchContext>(APP_LAUNCH_ARGS_EVENT, async (event) => {
      const didOpenTargets = await openDirectoriesFromLaunchArgs(event.payload);

      if (didOpenTargets) {
        const currentWindow = getCurrentWindow();
        await currentWindow.show();
        await currentWindow.setFocus();
      }
    });
  }

  function unregisterAppLaunchArgsListener() {
    appLaunchArgsUnlisten?.();
    appLaunchArgsUnlisten = null;
  }

  function runInBackground(task: () => Promise<void>, errorMessage: string) {
    const backgroundTask: Promise<void> = new Promise<void>((resolve) => {
      setTimeout(() => {
        task().catch((error) => {
          console.error(errorMessage, error);
        }).finally(resolve);
      }, 0);
    }).finally(() => {
      backgroundTasks.delete(backgroundTask);
    });

    backgroundTasks.add(backgroundTask);
  }

  async function awaitBackgroundTasks() {
    await Promise.allSettled([...backgroundTasks]);
  }

  function runInBackgroundWithTrace(
    stepLabel: string,
    task: () => Promise<unknown>,
    errorMessage: string,
  ) {
    runInBackground(
      () => traceInitStep(stepLabel, task)
        .then(() => undefined)
        .catch(() => undefined),
      errorMessage,
    );
  }

  async function init() {
    try {
      await runInit();
    }
    catch (error) {
      console.error('Failed to initialize app:', error);
      initializationError.value = error instanceof Error ? error.message : String(error);
      startupRouteReady.value = true;
      removeAppSplash();
    }
  }

  async function runInit() {
    const isMainWindow = isMainWebviewWindow();

    logInitTrace(`init started (mainWindow=${isMainWindow})`);

    await traceInitStep('platformStore.init', () => platformStore.init());
    await traceInitStep('pathComparisonVolumeCache.warm', () => warmPathComparisonVolumeCache());
    await traceInitStep('userPathsStore.init', () => userPathsStore.init());
    await traceInitStep('userSettingsStore.init', () => userSettingsStore.init());
    if (isMainWindow) markStartupPhase('settings-ready');

    // Theme resources follow the first usable route rather than delaying it.
    const iconThemePreload = traceInitStep(
      'navigatorIconsStore.preloadConfiguredThemes',
      () => withTimeout(
        () => navigatorIconsStore.preloadConfiguredThemes(),
        'navigator icon theme preload',
        STARTUP_ICON_THEME_PRELOAD_TIMEOUT_MS,
      ),
    ).catch(() => undefined);

    let initialLaunchContext: LaunchContext | undefined;
    let openedInitialLaunchTargets = false;

    await Promise.all([
      traceInitStep('userStatsStore.init', () => userStatsStore.init()),
      traceInitStep('workspacesStore.init', () =>
        workspacesStore.init(undefined, { loadInitialTabGroup: false })),
    ]);
    if (isMainWindow) markStartupPhase('workspace-ready');

    // Icon store is reactive; its fallback remains visible until preload settles.
    void iconThemePreload;

    if (isMainWindow) {
      initialLaunchContext = await traceInitStep(
        'invoke:get_launch_context',
        () => invoke<LaunchContext>('get_launch_context'),
      );

      if (hasLaunchDirectoryCandidates(initialLaunchContext)) {
        try {
          openedInitialLaunchTargets = await traceInitStep(
            'openDirectoriesFromLaunchArgs (startup)',
            () => openDirectoriesFromLaunchArgs(initialLaunchContext as LaunchContext, true),
          );
        }
        catch (launchError) {
          console.error('Failed to prepare startup launch targets:', launchError);
        }
      }

      await traceInitStep(
        'applyStartupPage',
        () => applyStartupPage(initialLaunchContext, openedInitialLaunchTargets),
      );
      startLastRoutePersistence(router);

      if (openedInitialLaunchTargets || !hasLaunchDirectoryCandidates(initialLaunchContext)) {
        await persistLastRoute(router.currentRoute.value);
      }
    }

    await traceInitStep(
      'appWindowStore.initMainWindowStateListeners',
      () => appWindowStore.initMainWindowStateListeners(),
    );

    // Avoid mounting the transient Home route and stale tabs while the
    // real startup route/settings are still being restored.
    startupRouteReady.value = true;

    if (isMainWindow) {
      markStartupPhase('route-ready');
      void nextTick(() => {
        const routeName = router.currentRoute.value.name;

        if (routeName !== 'home' && routeName !== 'navigator') {
          requestAnimationFrame(() => requestAnimationFrame(() => markStartupPhase('other-page-ready')));
        }
      });
    }

    await traceInitStep(
      'revealMainWindow',
      () => revealMainWindow(initialLaunchContext, openedInitialLaunchTargets),
    );
    runInBackgroundWithTrace(
      'background:refreshCustomBackgrounds',
      () => backgroundMediaStore.refreshCustomBackgrounds({
        timeoutMs: STARTUP_BACKGROUND_REFRESH_TIMEOUT_MS,
      }),
      'Failed to refresh custom backgrounds:',
    );

    if (isMainWindow) {
      runInBackgroundWithTrace(
        'background:showStartupStorageRecoveryNotice',
        () => showStartupStorageRecoveryNotice(),
        'Failed to show the storage recovery notice:',
      );
      await traceInitStep('shortcutsStore.init', async () => {
        shortcutsStore.init();
      });
      await traceInitStep('globalShortcutsStore.init', () => globalShortcutsStore.init());
    }

    disableWebViewFeatures(isMainWindow);

    runInBackgroundWithTrace('background:preloadNavigatorRoute', async () => {
      preloadNavigatorRoute();
    }, 'Failed to preload navigator route:');

    // No duplicate startup directory enumeration here: the mounted
    // FileBrowser reads the restored active pane(s) once, including metadata.
    // Home/settings routes do not need to scan their hidden saved tabs.

    runInBackgroundWithTrace(
      'background:applyLaunchAtStartupPreference',
      async () => {
        // Isolated e2e runs start with default settings; syncing them would
        // change the user's real OS autostart entry.
        if (await isIsolatedDataDir() || await isPortableDataDir()) {
          return;
        }

        await applyLaunchAtStartupPreference(userSettingsStore.userSettings.launchAtStartup);
      },
      'Failed to apply launch at startup preference:',
    );
    runInBackgroundWithTrace(
      'background:userStats.runDeferredMaintenance',
      () => userStatsStore.runDeferredMaintenance(),
      'Failed to run deferred user stats maintenance:',
    );
    runInBackgroundWithTrace(
      'background:globalSearch.initOnLaunch',
      () => globalSearchStore.initOnLaunch(),
      'Failed to initialize global search on launch:',
    );
    runInBackgroundWithTrace(
      'background:terminals.init',
      () => terminalsStore.init(),
      'Failed to initialize terminals:',
    );
    runInBackgroundWithTrace(
      'background:extensions.init',
      () => extensionsStore.init(),
      'Failed to initialize extensions:',
    );
    runInBackgroundWithTrace(
      'background:archiveJobs.ensureEventListeners',
      () => archiveJobsStore.ensureEventListeners(),
      'Failed to initialize archive jobs:',
    );
    runInBackgroundWithTrace(
      'background:deleteJobs.ensureEventListeners',
      () => deleteJobsStore.ensureEventListeners(),
      'Failed to initialize delete jobs:',
    );
    runInBackgroundWithTrace(
      'background:copyMoveJobs.ensureEventListeners',
      () => copyMoveJobsStore.ensureEventListeners(),
      'Failed to initialize copy and move jobs:',
    );
    runInBackgroundWithTrace(
      'background:quickView.ensureMainWindowDisplayedPathListener',
      () => quickViewStore.ensureMainWindowDisplayedPathListener(),
      'Failed to initialize quick view listener:',
    );

    if (isMainWindow) {
      runInBackgroundWithTrace(
        'background:auxiliaryWindows.prelaunchConfigured',
        () => prelaunchConfiguredAuxiliaryWindows(),
        'Failed to prelaunch auxiliary windows:',
      );
      runInBackgroundWithTrace(
        'background:auxiliaryWindows.setupLifecycle',
        async () => {
          auxiliaryWindowLifecycleUnlisten = await setupAuxiliaryWindowLifecycle();
        },
        'Failed to set up auxiliary window lifecycle:',
      );
    }

    if (isMainWindow) {
      runInBackgroundWithTrace(
        'background:appUpdater.initAutoCheck',
        () => initAutoCheck(),
        'Failed to initialize app updater:',
      );
    }

    runInBackgroundWithTrace(
      'background:changelog.checkAndShow',
      () => checkAndShowChangelog(),
      'Failed to check changelog:',
    );
  }

  onMounted(() => {
    if (isMainWebviewWindow()) {
      registerShortcutHandlers();
      void registerAppLaunchArgsListener();
    }
  });

  onUnmounted(() => {
    if (isMainWebviewWindow()) {
      unregisterShortcutHandlers();
      unregisterAppLaunchArgsListener();
    }

    appWindowStore.disposeMainWindowStateListeners();

    if (auxiliaryWindowLifecycleUnlisten) {
      void auxiliaryWindowLifecycleUnlisten();
      auxiliaryWindowLifecycleUnlisten = null;
    }
  });

  return {
    init,
    awaitBackgroundTasks,
    initializationError,
    startupRouteReady,
  };
}
