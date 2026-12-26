<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import {
  computed, onMounted, onUnmounted, provide, ref,
} from 'vue';
import { useI18n } from 'vue-i18n';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { toast } from 'vue-sonner';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { useRouter } from 'vue-router';
import {
  BlocksIcon, FolderIcon, HardDriveIcon, NetworkIcon, Trash2Icon, UsbIcon,
} from '@lucide/vue';
import { useAppStore } from '@/stores/runtime/app';
import { useExtensionsStore } from '@/stores/runtime/extensions';
import {
  BUILTIN_NAVIGATION_PAGE_SHORTCUTS,
  useShortcutsStore,
} from '@/stores/runtime/shortcuts';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { openNavigatorPath, openNavigatorPathInNewTab } from '@/utils/open-navigator-directory';
import { useDrives, useUserDirectories } from '@/modules/home/composables';
import { getLucideIcon } from '@/utils/lucide-icons';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { ContextMenuShortcut } from '@/components/ui/context-menu';
import { CONTEXT_MENU_OPEN_COUNT_KEY } from '@/components/dir-entry-interactive';
import { formatKeybindingKeys } from '@/modules/extensions/api';
import QuickAccessPanel from './components/quick-access-panel.vue';
import UbuntuWslIcon from '@/components/icons/ubuntu-wsl-icon.vue';
import { useUserStatsStore } from '@/stores/storage/user-stats';
import { usePlatformStore } from '@/stores/runtime/platform';
import { getPathDisplayName } from '@/utils/normalize-path';
import { openDashboardTagged } from '@/utils/open-dashboard-tagged';
import { LOCATIONS_VIRTUAL_PATH } from '@/utils/virtual-locations';
import { isRemoteDrive, appearsCloudDirectory } from './utils/personal-sidebar-groups';
import { useTextDirection } from '@/composables/use-text-direction';
import type { Component } from 'vue';
import type { DirEntry } from '@/types/dir-entry';
import { getParentPath, getPathDisplayValue } from '@/utils/normalize-path';
import { resolveDirEntry } from '@/utils/virtual-locations';
import { openNativeProperties } from '@/utils/open-native-properties';
import { resolveDriveProgressColor } from '@/modules/home/utils/drive-progress-color';
import { useFileBrowserDragSession } from '@/modules/navigator/components/file-browser/composables/use-file-browser-drag-session';
import SidebarObjectMenu from './components/sidebar-object-menu.vue';
import NavSidebarCollapseButton from './components/nav-sidebar-collapse-button.vue';
import {
  canPinDirectory, clampSidebarWidth, COLLAPSED_SIDEBAR_WIDTH, DEFAULT_SIDEBAR_WIDTH,
  orderPinnedItems, pinPathKey, reorderPinnedItems,
} from './utils/personal-sidebar-policy';

const router = useRouter();
const appStore = useAppStore();
const extensionsStore = useExtensionsStore();
const shortcutsStore = useShortcutsStore();
const userSettingsStore = useUserSettingsStore();
const { drives } = useDrives();
const { userDirectories } = useUserDirectories();
const { t, locale } = useI18n();
const userStatsStore = useUserStatsStore();
const platformStore = usePlatformStore();
const localDrives = computed(() => drives.value.filter(drive => !isRemoteDrive(drive)));
const remoteDrives = computed(() => drives.value.filter(isRemoteDrive));
const cloudDirectories = computed(() => userDirectories.value.filter(directory => appearsCloudDirectory(directory.path)));
const localDirectories = computed(() => userDirectories.value.filter(directory => !appearsCloudDirectory(directory.path)));

const appearance = computed(() => userSettingsStore.userSettings.personalAppearance);
const viewportWidth = ref(window.innerWidth);
const previewWidth = ref<number | null>(null);
const sidebarCollapsed = computed(() => appearance.value.sidebarCollapsed);
const sidebarWidth = computed(() => sidebarCollapsed.value
  ? COLLAPSED_SIDEBAR_WIDTH
  : clampSidebarWidth(previewWidth.value ?? appearance.value.sidebarWidthPx, viewportWidth.value));
const pinnedGroup = ref<HTMLDetailsElement | null>(null);

interface PinnedItem {
  key: string;
  path: string;
  directoryId?: string;
  title: string;
  icon: Component;
}
const pinnedItems = computed<PinnedItem[]>(() => {
  const directories: PinnedItem[] = localDirectories.value
    .filter(directory => !appearance.value.hiddenPinnedDirectoryIds.includes(directory.id))
    .map(directory => ({
      key: 'directory:' + directory.id,
      path: directory.path,
      directoryId: directory.id,
      title: directory.customTitle || (directory.titleKey ? t(directory.titleKey) : getPathDisplayName(directory.path)),
      icon: getLucideIcon(directory.customIconName || directory.iconName) ?? FolderIcon,
    }));
  const favorites: PinnedItem[] = userStatsStore.favorites.map(item => ({
    key: 'favorite:' + item.path,
    path: item.path,
    title: getPathDisplayName(item.path) || item.path,
    icon: FolderIcon,
  }));
  return orderPinnedItems([...directories, ...favorites], appearance.value.pinnedOrder);
});

function updateViewportWidth() {
  viewportWidth.value = window.innerWidth;
}

function persistSidebarWidth(width: number) {
  void userSettingsStore.set('personalAppearance.sidebarWidthPx', clampSidebarWidth(width, viewportWidth.value));
}

function resetSidebarWidth() {
  void userSettingsStore.set('personalAppearance.sidebarWidthPx', DEFAULT_SIDEBAR_WIDTH);
  previewWidth.value = null;
}

let resizing: {
  pointerId: number;
  x: number;
  width: number;
  sign: number;
} | null = null;

function startSidebarResize(event: PointerEvent) {
  if (event.button !== 0 || sidebarCollapsed.value) return;
  const handle = event.currentTarget as HTMLElement;
  resizing = {
    pointerId: event.pointerId,
    x: event.clientX,
    width: sidebarWidth.value,
    sign: getComputedStyle(handle).direction === 'rtl' ? -1 : 1,
  };
  handle.setPointerCapture(event.pointerId);
  event.preventDefault();
}

function moveSidebarResize(event: PointerEvent) {
  if (resizing?.pointerId !== event.pointerId) return;
  previewWidth.value = clampSidebarWidth(
    resizing.width + (event.clientX - resizing.x) * resizing.sign,
    viewportWidth.value,
  );
}

function finishSidebarResize(event: PointerEvent, persist = true) {
  if (resizing?.pointerId !== event.pointerId) return;
  if (persist && previewWidth.value !== null) persistSidebarWidth(previewWidth.value);
  resizing = null;
  previewWidth.value = null;
}

function keyboardResize(event: KeyboardEvent) {
  if (event.key === 'Home') {
    event.preventDefault();
    resetSidebarWidth();
    return;
  }

  if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const sign = getComputedStyle(event.currentTarget as HTMLElement).direction === 'rtl' ? -1 : 1;
  persistSidebarWidth(sidebarWidth.value + (event.key === 'ArrowRight' ? 12 : -12) * sign);
}

function pinKey(path: string) {
  return pinPathKey(path, platformStore.isWindows);
}

function isPinned(path: string) {
  return pinnedItems.value.some(item => pinKey(item.path) === pinKey(path));
}

async function pinDirectory(path: string, entry?: DirEntry) {
  if (isPinned(path)) return;
  const verified = entry ?? await resolveDirEntry(path, 3000);

  if (!canPinDirectory(verified)) {
    toast.error(label('Only real folders can be pinned by dragging.', '只能拖入真实文件夹进行固定。'));
    return;
  }

  if (isPinned(path)) return;
  const hiddenDirectory = localDirectories.value.find(directory =>
    pinKey(directory.path) === pinKey(path) && appearance.value.hiddenPinnedDirectoryIds.includes(directory.id));

  if (hiddenDirectory) {
    await userSettingsStore.set('personalAppearance.hiddenPinnedDirectoryIds',
      appearance.value.hiddenPinnedDirectoryIds.filter(id => id !== hiddenDirectory.id));
    return;
  }

  await userStatsStore.addToFavorites(path);
}

async function unpin(item: PinnedItem) {
  // Sidebar references only; do not delete the original or its home card.
  if (item.directoryId) {
    await userSettingsStore.set('personalAppearance.hiddenPinnedDirectoryIds',
      [...new Set([...appearance.value.hiddenPinnedDirectoryIds, item.directoryId])]);
  }
  else {
    await userStatsStore.removeFromFavorites(item.path);
  }

  await userSettingsStore.set('personalAppearance.pinnedOrder',
    appearance.value.pinnedOrder.filter(key => key !== item.key));
}

function reorderPinned(source: string, target: string) {
  void userSettingsStore.set('personalAppearance.pinnedOrder',
    reorderPinnedItems(pinnedItems.value.map(item => item.key), source, target));
}

function movePinned(key: string, delta: number) {
  const index = pinnedItems.value.findIndex(item => item.key === key);
  const target = pinnedItems.value[index + delta];
  if (target) reorderPinned(key, target.key);
}

function handlePinnedKeyboard(event: KeyboardEvent, key: string) {
  if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  movePinned(key, event.key === 'ArrowUp' ? -1 : 1);
}

const draggedPinnedKey = ref('');
const reorderTargetKey = ref('');
let pinReorder: {
  pointerId: number;
  key: string;
  startX: number;
  startY: number;
} | null = null;
let suppressPinnedClickUntil = 0;

function startPinnedDrag(event: PointerEvent, key: string) {
  if (event.button !== 0) return;
  const element = event.currentTarget as HTMLElement;
  pinReorder = {
    pointerId: event.pointerId,
    key,
    startX: event.clientX,
    startY: event.clientY,
  };
  element.setPointerCapture(event.pointerId);
}

function overPinnedItem(event: PointerEvent) {
  if (pinReorder?.pointerId !== event.pointerId) return;

  if (!draggedPinnedKey.value && Math.hypot(event.clientX - pinReorder.startX, event.clientY - pinReorder.startY) < 5) return;
  draggedPinnedKey.value = pinReorder.key;
  event.preventDefault();
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-pinned-key]');
  reorderTargetKey.value = target && pinnedGroup.value?.contains(target) ? target.dataset.pinnedKey ?? '' : '';
}

function finishPinnedDrag(event: PointerEvent, commit = true) {
  if (pinReorder?.pointerId !== event.pointerId) return;

  if (draggedPinnedKey.value) {
    if (commit && reorderTargetKey.value) reorderPinned(draggedPinnedKey.value, reorderTargetKey.value);
    // A pointer-captured drag can generate a synthetic click on release.
    // Suppress that click so reordering does not navigate.
    suppressPinnedClickUntil = performance.now() + 250;
  }

  pinReorder = null;
  draggedPinnedKey.value = '';
  reorderTargetKey.value = '';
}

function openPinnedItem(event: MouseEvent, path: string) {
  if (event.detail !== 0 && performance.now() < suppressPinnedClickUntil) return;
  openNavigatorPath(router, path, { resolvePath: true });
}

const { dragState, cancelDrag } = useFileBrowserDragSession();
const externalPinHover = ref(false);
let unlistenExternalDrop: (() => void) | null = null;
let disposed = false;

function isOverPinGroup(x: number, y: number): boolean {
  const element = pinnedGroup.value;
  if (!element || !element.open) return false;
  const rect = element.getBoundingClientRect();
  if (x < rect.left || y < rect.top || x > rect.right || y > rect.bottom) return false;
  const top = document.elementFromPoint(x, y);
  return Boolean(top && element.contains(top));
}

const internalPinHover = computed(() => dragState.value.isActive
  && isOverPinGroup(dragState.value.cursorX, dragState.value.cursorY)
  && dragState.value.items.some(canPinDirectory));

function interceptSidebarPinDrop(event: MouseEvent) {
  if (!dragState.value.isActive || !isOverPinGroup(event.clientX, event.clientY)) return;
  const entries = [...dragState.value.items];
  // Capture before the regular file-drag mouseup. Cancel that session even
  // for invalid input, so this reference-only drop can never move a file.
  event.preventDefault();
  event.stopImmediatePropagation();
  cancelDrag();
  void pinDroppedEntries(entries);
}

async function pinDroppedEntries(entries: DirEntry[]) {
  const folders = entries.filter(canPinDirectory);

  for (const entry of folders.slice(0, 100)) {
    await pinDirectory(entry.path, entry);
  }

  if (folders.length !== entries.length || entries.length > 100) {
    toast.info(label('Only real folders are pinned (up to 100 per drop).', '仅固定真实文件夹（单次最多100项）。'));
  }
}

onMounted(() => {
  window.addEventListener('resize', updateViewportWidth);
  window.addEventListener('mouseup', interceptSidebarPinDrop, true);
  void getCurrentWebview().onDragDropEvent((event) => {
    const payload = event.payload;

    if (payload.type === 'leave') {
      externalPinHover.value = false;
      return;
    }

    const scale = window.devicePixelRatio || 1;
    const isOver = isOverPinGroup(payload.position.x / scale, payload.position.y / scale);

    if (payload.type === 'drop') {
      externalPinHover.value = false;
      if (!isOver) return;
      const paths = payload.paths.slice(0, 100);

      // The native drop supplies paths but not types; inspect only those
      // explicitly dropped. Never enumerate the directory or modify it.
      void (async () => {
        const entries = await Promise.all(paths.map(path => resolveDirEntry(path, 3000)));
        await pinDroppedEntries(entries.filter((entry): entry is DirEntry => entry !== null));

        if (entries.some(entry => entry === null) || payload.paths.length > paths.length) {
          toast.info(label('Some unverified paths were not pinned.', '未能确认的路径没有固定。'));
        }
      })();

      return;
    }

    externalPinHover.value = isOver;
  }).then((unlisten) => {
    if (disposed) unlisten();
    else unlistenExternalDrop = unlisten;
  }).catch(error => console.error('Failed to listen for sidebar pin drops:', error));
});
onUnmounted(() => {
  disposed = true;
  unlistenExternalDrop?.();
  window.removeEventListener('resize', updateViewportWidth);
  window.removeEventListener('mouseup', interceptSidebarPinDrop, true);
});

function capacityColor(path: string, percentUsed: number, availableSpace: number, totalSpace: number) {
  return resolveDriveProgressColor(path, percentUsed, appearance.value.driveColor, appearance.value.driveOverrides, availableSpace, totalSpace);
}

async function copyText(text: string) {
  try {
    await writeText(text);
    toast.success(label('Copied', '已复制'));
  }
  catch {
    toast.error(label('Copy failed', '复制失败'));
  }
}

async function openSidebarProperties(path: string) {
  try {
    const entry = await resolveDirEntry(path, 3000);

    if (!entry) {
      toast.error(label('Unable to read properties', '无法读取属性'));
      return;
    }

    const result = await openNativeProperties([entry]);
    if (!result.success) toast.error(result.error || label('Could not open properties', '无法打开属性'));
  }
  catch (error) {
    toast.error(String(error));
  }
}

async function openPinnedNewTab(path: string) {
  const entry = await resolveDirEntry(path, 3000);

  if (!entry) {
    toast.error(label('Location is unavailable', '位置不可访问'));
    return;
  }

  const target = entry.is_file ? getParentPath(path) : path;
  if (target) openNavigatorPathInNewTab(router, target);
}

function label(en: string, zh: string): string {
  return locale.value === 'ch' || locale.value.startsWith('zh') ? zh : en;
}

const recycleError = ref('');

async function openRecycleBin() {
  recycleError.value = '';

  try {
    await invoke('open_personal_recycle_bin');
  }
  catch (error) {
    recycleError.value = String(error);
  }
}

const { inlineEndSide } = useTextDirection();

const quickAccessOnHover = computed(() => userSettingsStore.userSettings.quickAccessOnHover);

const quickAccessContextMenuOpenCount = ref(0);
provide(CONTEXT_MENU_OPEN_COUNT_KEY, quickAccessContextMenuOpenCount);

const quickAccessHoverOpen = ref(false);
const quickAccessReorderOpen = ref(false);
const quickAccessTooltipOpen = computed(() =>
  quickAccessHoverOpen.value
  || quickAccessContextMenuOpenCount.value > 0
  || quickAccessReorderOpen.value,
);

function handleQuickAccessTooltipOpenChange(value: boolean) {
  quickAccessHoverOpen.value = value;
}

function handleQuickAccessReorderStart() {
  quickAccessReorderOpen.value = true;
}

function handleQuickAccessReorderEnd() {
  quickAccessHoverOpen.value = true;
  quickAccessReorderOpen.value = false;
}

function isDashboardPage(item: { name?: unknown }) {
  return item.name === 'dashboard';
}

const sortedExtensionPages = computed(() => {
  return [...extensionsStore.sidebarPages].sort((a, b) => {
    const orderA = a.page.order ?? 0;
    const orderB = b.page.order ?? 0;
    return orderA - orderB;
  });
});

function isExtensionPageActive(pageId: string) {
  return router.currentRoute.value.name === 'extension-page'
    && router.currentRoute.value.params.fullPageId === pageId;
}

function openExtensionPage(pageId: string) {
  router.push({
    name: 'extension-page',
    params: { fullPageId: pageId },
  });
}

function getPageShortcutLabel(routeName: unknown): string {
  const shortcut = BUILTIN_NAVIGATION_PAGE_SHORTCUTS.find(
    item => item.routeName === routeName,
  );

  return shortcut ? shortcutsStore.getShortcutLabel(shortcut.id) : '';
}

function getExtensionPageShortcutLabel(pageId: string): string {
  const keybinding = extensionsStore.getSidebarPageKeybinding(pageId);
  return keybinding?.keys?.key ? formatKeybindingKeys(keybinding.keys) : '';
}

function openDrive(path: string) {
  openNavigatorPath(router, path);
}

function handleDriveMouseDown(event: MouseEvent, path: string) {
  if (event.button !== 1) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  openNavigatorPathInNewTab(router, path);
}

function getDriveIcon(drive: {
  drive_type: string;
  is_removable: boolean;
}) {
  if (drive.drive_type === 'Network') {
    return NetworkIcon;
  }

  return drive.is_removable ? UsbIcon : HardDriveIcon;
}
</script>

<template>
  <div
    class="nav-sidebar"
    :class="{ 'nav-sidebar--collapsed': sidebarCollapsed }"
    :style="{ width: sidebarWidth + 'px' }"
    data-e2e-root="nav-sidebar"
  >
    <div class="nav-sidebar-header">
      <NavSidebarCollapseButton />
    </div>
    <div class="nav-sidebar-scroll">
      <div class="nav-sidebar-items">
        <template
          v-for="(item, index) in appStore.pages.filter(page => page.name !== 'settings' && page.name !== 'extensions')"
          :key="index"
        >
          <Tooltip
            v-if="isDashboardPage(item) && quickAccessOnHover"
            :open="quickAccessTooltipOpen"
            @update:open="handleQuickAccessTooltipOpenChange"
          >
            <TooltipTrigger as-child>
              <Button
                class="nav-sidebar-item"
                size="icon"
                :value="item.name"
                :is-active="item.name === router.currentRoute.value.name"
                @click="router.push({ name: item.name })"
              >
                <component
                  :is="item.icon"
                  :size="18"
                  class="nav-sidebar-item-icon"
                />
                <span class="nav-sidebar-label">{{ item.title }}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent
              :side="inlineEndSide"
              align="start"
              :side-offset="12"
              :collision-padding="6"
              class="nav-sidebar__quick-access-tooltip"
            >
              <div class="nav-sidebar__quick-access-title">
                <div class="nav-sidebar__tooltip-row">
                  <span>{{ item.title }}</span>
                  <ContextMenuShortcut v-if="getPageShortcutLabel(item.name)">
                    {{ getPageShortcutLabel(item.name) }}
                  </ContextMenuShortcut>
                </div>
              </div>
              <QuickAccessPanel
                @drag-start="handleQuickAccessReorderStart"
                @drag-end="handleQuickAccessReorderEnd"
              />
            </TooltipContent>
          </Tooltip>
          <Tooltip
            v-else
          >
            <TooltipTrigger as-child>
              <Button
                class="nav-sidebar-item"
                size="icon"
                :value="item.name"
                :is-active="item.name === router.currentRoute.value.name"
                @click="router.push({ name: item.name })"
              >
                <component
                  :is="item.icon"
                  :size="18"
                  class="nav-sidebar-item-icon"
                />
                <span class="nav-sidebar-label">{{ item.title }}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent
              :side="inlineEndSide"
              :side-offset="12"
            >
              <div class="nav-sidebar__tooltip-row">
                <span>{{ item.title }}</span>
                <ContextMenuShortcut v-if="getPageShortcutLabel(item.name)">
                  {{ getPageShortcutLabel(item.name) }}
                </ContextMenuShortcut>
              </div>
            </TooltipContent>
          </Tooltip>
        </template>

        <Tooltip
          v-for="registration in sortedExtensionPages"
          :key="registration.page.id"
        >
          <TooltipTrigger as-child>
            <Button
              class="nav-sidebar-item"
              size="icon"
              :is-active="isExtensionPageActive(registration.page.id)"
              @click="openExtensionPage(registration.page.id)"
            >
              <component
                :is="getLucideIcon(registration.page.icon) ?? BlocksIcon"
                :size="18"
                class="nav-sidebar-item-icon"
              />
              <span class="nav-sidebar-label">{{ registration.page.title }}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent
            :side="inlineEndSide"
            :side-offset="12"
          >
            <div class="nav-sidebar__tooltip-row">
              <span>{{ registration.page.title }}</span>
              <ContextMenuShortcut v-if="getExtensionPageShortcutLabel(registration.page.id)">
                {{ getExtensionPageShortcutLabel(registration.page.id) }}
              </ContextMenuShortcut>
            </div>
          </TooltipContent>
        </Tooltip>
      </div>

      <details
        ref="pinnedGroup"
        open
        class="nav-sidebar-group nav-sidebar-pinned-group"
        :class="{ 'nav-sidebar-pinned-group--drop': internalPinHover || externalPinHover }"
      >
        <summary>{{ label('Pinned', '固定') }}</summary>
        <SidebarObjectMenu
          v-for="(item, index) in pinnedItems"
          :key="item.key"
          kind="pinned"
          :can-properties="platformStore.isWindows"
          :can-move-up="index > 0"
          :can-move-down="index < pinnedItems.length - 1"
          @open="openNavigatorPath(router, item.path, { resolvePath: true })"
          @new-tab="openPinnedNewTab(item.path)"
          @copy="copyText(getPathDisplayValue(item.path))"
          @properties="openSidebarProperties(item.path)"
          @unpin="unpin(item)"
          @move="movePinned(item.key, $event)"
        >
          <button
            type="button"
            class="nav-sidebar-row"
            :class="{ 'nav-sidebar-row--reorder': reorderTargetKey === item.key, 'nav-sidebar-row--dragging': draggedPinnedKey === item.key }"
            :data-pinned-key="item.key"
            :title="item.path"
            @click="openPinnedItem($event, item.path)"
            @mousedown.middle.prevent.stop="openPinnedNewTab(item.path)"
            @keydown="handlePinnedKeyboard($event, item.key)"
            @pointerdown="startPinnedDrag($event, item.key)"
            @pointermove="overPinnedItem"
            @pointerup="finishPinnedDrag"
            @pointercancel="finishPinnedDrag($event, false)"
            @lostpointercapture="finishPinnedDrag($event, false)"
          >
            <component
              :is="item.icon"
              :size="16"
            />
            <span class="nav-sidebar-label">{{ item.title }}</span>
          </button>
        </SidebarObjectMenu>
        <small
          v-if="pinnedItems.length === 0"
          class="nav-sidebar-pin-empty"
        >
          {{ label('Drop folders here to pin references', '拖入文件夹，仅固定路径') }}
        </small>
      </details>
      <details
        open
        class="nav-sidebar-group"
      >
        <summary>{{ t('drives') }}</summary>
        <SidebarObjectMenu
          v-for="drive in localDrives"
          :key="drive.path"
          kind="drive"
          :can-properties="platformStore.isWindows"
          :can-pin="!isPinned(drive.path) && drive.is_mounted"
          @open="openDrive(drive.path)"
          @new-tab="openNavigatorPathInNewTab(router, drive.path)"
          @copy="copyText(getPathDisplayValue(drive.path))"
          @pin="pinDirectory(drive.path)"
          @properties="openSidebarProperties(drive.path)"
        >
          <button
            class="nav-sidebar-row nav-sidebar-drive-row"
            type="button"
            :title="drive.path + ' · ' + drive.percent_used + '%'"
            @click="openDrive(drive.path)"
            @mousedown="handleDriveMouseDown($event, drive.path)"
          >
            <component
              :is="getDriveIcon(drive)"
              :size="16"
            />
            <span class="nav-sidebar-label">
              {{ drive.name || drive.path }}
              <progress
                v-if="drive.total_space > 0"
                :aria-label="label('Used drive space', '已用磁盘容量')"
                :value="drive.percent_used"
                max="100"
                :style="{ '--personal-drive-progress-color': capacityColor(drive.path, drive.percent_used, drive.available_space, drive.total_space) }"
              />
            </span>
          </button>
        </SidebarObjectMenu>
        <SidebarObjectMenu
          kind="locations"
          @open="openDrive(LOCATIONS_VIRTUAL_PATH)"
          @new-tab="openNavigatorPathInNewTab(router, LOCATIONS_VIRTUAL_PATH)"
        >
          <button
            type="button"
            class="nav-sidebar-row"
            :title="t('locations')"
            @click="openDrive(LOCATIONS_VIRTUAL_PATH)"
          >
            <HardDriveIcon :size="16" />
            <span class="nav-sidebar-label">{{ t('locations') }}</span>
          </button>
        </SidebarObjectMenu>
      </details>
      <details
        open
        class="nav-sidebar-group"
      >
        <summary>{{ label('Cloud / Network', '云盘与网络') }}</summary>
        <SidebarObjectMenu
          v-for="drive in remoteDrives"
          :key="drive.path"
          kind="remote"
          :can-pin="!isPinned(drive.path) && drive.is_mounted"
          @open="openDrive(drive.path)"
          @new-tab="openNavigatorPathInNewTab(router, drive.path)"
          @copy="copyText(getPathDisplayValue(drive.path))"
          @pin="pinDirectory(drive.path)"
        >
          <button
            type="button"
            class="nav-sidebar-row"
            :title="drive.path"
            @click="openDrive(drive.path)"
            @mousedown="handleDriveMouseDown($event, drive.path)"
          >
            <UbuntuWslIcon
              v-if="drive.drive_type === 'WSL'"
              :size="16"
            />
            <NetworkIcon
              v-else
              :size="16"
            />
            <span class="nav-sidebar-label">{{ drive.name || drive.path }}</span>
          </button>
        </SidebarObjectMenu>
        <SidebarObjectMenu
          v-for="directory in cloudDirectories"
          :key="directory.id"
          kind="remote"
          :can-pin="!isPinned(directory.path)"
          @open="openDrive(directory.path)"
          @new-tab="openNavigatorPathInNewTab(router, directory.path)"
          @copy="copyText(getPathDisplayValue(directory.path))"
          @pin="pinDirectory(directory.path)"
        >
          <button
            type="button"
            class="nav-sidebar-row"
            :title="directory.path"
            @click="openDrive(directory.path)"
          >
            <NetworkIcon :size="16" />
            <span class="nav-sidebar-label">{{ directory.customTitle || getPathDisplayName(directory.path) }}</span>
          </button>
        </SidebarObjectMenu>
        <small v-if="!remoteDrives.length && !cloudDirectories.length">
          {{ label('No connected locations', '暂无已连接位置') }}
        </small>
      </details>
      <details
        open
        class="nav-sidebar-group"
      >
        <summary>{{ t('quickAccess.tagged') }}</summary>
        <SidebarObjectMenu
          v-for="tag in userStatsStore.tags"
          :key="tag.id"
          kind="tag"
          @open="openDashboardTagged(router, tag.id)"
          @copy="copyText(tag.name)"
        >
          <button
            type="button"
            class="nav-sidebar-row"
            :title="tag.name"
            @click="openDashboardTagged(router, tag.id)"
          >
            <i
              class="nav-sidebar-tag-dot"
              :style="{ backgroundColor: tag.color }"
            />
            <span class="nav-sidebar-label">{{ tag.name }}</span>
          </button>
        </SidebarObjectMenu>
      </details>
    </div>

    <div class="nav-sidebar-bottom">
      <button
        v-if="platformStore.isWindows"
        type="button"
        class="nav-sidebar-row"
        :title="label('Recycle Bin', '回收站')"
        @click="openRecycleBin"
      >
        <Trash2Icon :size="16" />
        <span class="nav-sidebar-label">{{ label('Recycle Bin', '回收站') }}</span>
      </button>
      <small
        v-if="recycleError"
        role="alert"
      >{{ recycleError }}</small>
      <Button
        v-for="item in appStore.pages.filter(page => page.name === 'settings' || page.name === 'extensions')"
        :key="String(item.name)"
        class="nav-sidebar-item"
        :data-e2e-page="item.name"
        :title="item.title"
        :is-active="item.name === router.currentRoute.value.name"
        @click="router.push({ name: item.name })"
      >
        <component
          :is="item.icon"
          :size="18"
          class="nav-sidebar-item-icon"
        />
        <span class="nav-sidebar-label">{{ item.title }}</span>
      </Button>
    </div>
    <div
      v-if="!sidebarCollapsed"
      class="nav-sidebar-resize"
      role="separator"
      aria-orientation="vertical"
      :aria-label="label('Resize sidebar', '调整侧栏宽度')"
      :title="label('Drag to resize; double-click to reset', '拖动调整宽度，双击恢复默认')"
      :aria-valuenow="sidebarWidth"
      :aria-valuemin="145"
      :aria-valuemax="Math.max(145, Math.min(440, viewportWidth - 280))"
      tabindex="0"
      @pointerdown="startSidebarResize"
      @pointermove="moveSidebarResize"
      @pointerup="finishSidebarResize"
      @pointercancel="finishSidebarResize($event, false)"
      @lostpointercapture="finishSidebarResize($event, false)"
      @dblclick="resetSidebarWidth"
      @keydown="keyboardResize"
    />
  </div>
</template>

<style scoped>
.nav-sidebar {
  position: relative;
  z-index: 10;
  display: flex;
  min-height: 0;
  flex: 0 0 auto;
  flex-direction: column;
  align-self: stretch;
  border-radius: var(--radius-sm);
  margin: 6px;
  background-color: var(--personal-sidebar-surface, hsl(var(--background-2)));
}

.nav-sidebar-header {
  display: flex;
  min-width: 0;
  height: var(--window-toolbar-height);
  flex: 0 0 auto;
  align-items: center;
  padding-inline-start: 6px;
}

.nav-sidebar-scroll {
  overflow: auto;
  min-height: 0;
  flex: 1;
}

.nav-sidebar-items, .nav-sidebar-bottom {
  display: flex;
  flex-direction: column;
  padding: 4px 6px;
  gap: 2px;
}

.nav-sidebar-group {
  padding: 4px 6px;
}

.nav-sidebar-group > summary {
  overflow: hidden;
  padding: 7px 6px;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  font-size: 0.6875rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nav-sidebar-row, .nav-sidebar-item {
  display: flex;
  width: 100%;
  min-width: 0;
  min-height: max(28px, 1.75rem);
  align-items: center;
  justify-content: flex-start;
  padding: 4px 7px;
  border-radius: var(--radius-sm);
  background-color: transparent;
  color: hsl(var(--foreground));
  cursor: pointer;
  font-size: 0.75rem;
  gap: 8px;
  text-align: start;
}

.nav-sidebar-row:hover, .nav-sidebar-item:hover,
.nav-sidebar-item[is-active="true"] {
  background-color: hsl(var(--foreground) / 6%);
}

.nav-sidebar-item[is-active="true"] .nav-sidebar-item-icon {
  stroke: hsl(var(--primary));
}

.nav-sidebar-label {
  overflow: hidden;
  min-width: 0;
  flex: 1;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nav-sidebar-row > svg, .nav-sidebar-item > svg {
  flex-shrink: 0;
}

.nav-sidebar-drive-row progress {
  display: block;
  width: 100%;
  height: 4px;
  border: none;
  border-radius: 3px;
  margin-top: 4px;
  accent-color: var(--personal-drive-progress-color, #82c9f6);
  appearance: none;
}

.nav-sidebar-drive-row progress::-webkit-progress-bar {
  border-radius: 3px;
  background-color: hsl(var(--foreground) / 10%);
}

.nav-sidebar-drive-row progress::-webkit-progress-value {
  border-radius: 3px;
  background-color: var(--personal-drive-progress-color, #82c9f6);
}

.nav-sidebar-drive-row progress::-moz-progress-bar {
  border-radius: 3px;
  background-color: var(--personal-drive-progress-color, #82c9f6);
}

.nav-sidebar-tag-dot {
  width: 10px;
  height: 10px;
  flex: 0 0 auto;
  border-radius: 50%;
  margin: 0 3px;
}

.nav-sidebar-bottom {
  flex: 0 0 auto;
  border-top: 1px solid hsl(var(--border) / 50%);
}

.nav-sidebar small {
  display: block;
  padding: 4px 7px;
  color: hsl(var(--muted-foreground));
  font-size: 0.625rem;
  overflow-wrap: anywhere;
}

.nav-sidebar-resize {
  position: absolute;
  z-index: 2;
  top: 0;
  bottom: 0;
  width: 10px;
  cursor: col-resize;
  inset-inline-end: -5px;
  touch-action: none;
}

.nav-sidebar-resize:hover, .nav-sidebar-resize:focus-visible {
  background-color: hsl(var(--primary) / 20%);
}

.nav-sidebar-pinned-group--drop {
  background-color: hsl(var(--primary) / 10%);
  outline: 1px dashed #82c9f6;
  outline-offset: -1px;
}

.nav-sidebar-row[data-pinned-key] {
  touch-action: none;
  user-select: none;
}

.nav-sidebar-row--dragging {
  cursor: grabbing;
  opacity: 0.65;
}

.nav-sidebar-row--reorder {
  box-shadow: inset 0 2px #82c9f6;
}

.nav-sidebar--collapsed .nav-sidebar-label,
.nav-sidebar--collapsed .nav-sidebar-group > summary,
.nav-sidebar--collapsed .nav-sidebar-group > small {
  display: none;
}

.nav-sidebar--collapsed .nav-sidebar-items,
.nav-sidebar--collapsed .nav-sidebar-bottom,
.nav-sidebar--collapsed .nav-sidebar-group {
  padding-inline: 3px;
}

.nav-sidebar--collapsed .nav-sidebar-row,
.nav-sidebar--collapsed .nav-sidebar-item {
  min-height: 32px;
  justify-content: center;
  padding-inline: 2px;
}
</style>

<style>
.sigma-ui-tooltip-content.nav-sidebar__quick-access-tooltip {
  overflow: visible;
  padding: 0;
  border: 1px solid hsl(var(--border) / 50%);
  margin-top: 0;
}

.nav-sidebar__quick-access-title {
  padding: 8px 10px;
  border-bottom: 1px solid hsl(var(--border) / 50%);
}

.nav-sidebar-drive-tooltip {
  padding: 0;
  border: none;
  background: transparent;
}

.nav-sidebar__tooltip-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.nav-sidebar-drive-tooltip .drive-card {
  min-width: 260px;
}
</style>
