<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed, nextTick } from 'vue';
import { useDirEntryActions } from '@/composables/use-dir-entry-actions';
import { openPathDefault } from '@/utils/open-path-default';
import { isSelectionVirtualLocation } from '@/utils/entry-action-policy';
import FileBrowserMoreOptionsSubmenu from './file-browser-more-options-submenu.vue';
import { useFileMd5Store, canCalculateMd5 } from '@/stores/runtime/file-md5';
import { HashIcon } from '@lucide/vue';
import { toast } from 'vue-sonner';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { useI18n } from 'vue-i18n';
import type { DirEntry } from '@/types/dir-entry';
import { canCustomizeFolder } from '@/modules/navigator/utils/display-customizations';
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuLabel,
} from '@/components/ui/context-menu';
import FileBrowserActionsMenu from './file-browser-actions-menu.vue';
import type { ContextMenuItemRegistration } from '@/types/extension';
import FileBrowserExtensionMenuItems from './file-browser-extension-menu-items.vue';
import { useFileBrowserContext } from './composables/use-file-browser-context';
import { arePathsEquivalent } from '@/utils/file-operation-paths';
import type { LinkCreationKind } from '@/utils/link-operations';

const ctx = useFileBrowserContext();
const { openEntry } = useDirEntryActions();

async function openDefault(entry: DirEntry) {
  if (isSelectionVirtualLocation([entry])) return;

  try {
    if (entry.is_dir) openEntry(entry.path, false);
    else if (entry.is_file) await openPathDefault(entry.path);
  }
  catch (error) { toast.error(String(error)); }
}

const contextKind = computed(() => isCurrentDirectoryContext.value
  ? 'background'
  : ctx.contextMenu.value.selectedEntries.length !== 1
    ? 'multiple'
    : ctx.contextMenu.value.selectedEntries[0].is_dir ? 'directory' : 'file');
const { t } = useI18n();
const md5Store = useFileMd5Store();
const canMd5 = computed(() => !md5Store.busy && canCalculateMd5(ctx.contextMenu.value.selectedEntries));

const md5CopyEntry = computed(() => {
  const entries = ctx.contextMenu.value.selectedEntries;
  return entries.length === 1 && md5Store.stateFor(entries[0])?.status === 'done' ? entries[0] : null;
});

async function copyContextMd5() {
  const entry = md5CopyEntry.value;
  if (!entry) return;
  const hash = await md5Store.validatedHash(entry);

  if (!hash) {
    toast.error(t('fileBrowser.md5CannotCopy'));
    return;
  }

  try {
    await writeText(hash);
    toast.success(t('fileBrowser.md5Copied'));
  }
  catch (error) {
    toast.error(String(error));
  }
}

function calculateContextMd5() {
  const entries = [...ctx.contextMenu.value.selectedEntries];
  void md5Store.calculate(entries);
}

const emit = defineEmits<{ customize: [entry: DirEntry] }>();
const customizable = computed(() => {
  const entries = ctx.contextMenu.value.selectedEntries;
  return entries.length === 1 && canCustomizeFolder(entries[0]) ? entries[0] : null;
});

function customize() {
  const entry = customizable.value;
  if (entry) emit('customize', entry);
}

const isCurrentDirectoryContext = computed(() => {
  const entries = ctx.contextMenu.value.selectedEntries;
  if (entries.length !== 1) return false;

  const entry = entries[0];
  return entry.is_dir && arePathsEquivalent(entry.path, ctx.currentPath.value);
});

function handleAction(action: Parameters<typeof ctx.onContextMenuAction>[0]) {
  if (action === 'create-file' || action === 'create-directory') {
    const targetPaths = ctx.contextMenu.value.selectedEntries
      .filter(entry => entry.is_dir)
      .map(entry => entry.path);
    ctx.openNewItemDialog(action === 'create-file' ? 'file' : 'directory', targetPaths);
    return;
  }

  ctx.onContextMenuAction(action);
}

function handleOpenCustomDialog() {
  ctx.openOpenWithDialog(ctx.contextMenu.value.selectedEntries);
}

async function handleCreateLink(linkKind: LinkCreationKind) {
  const entries = [...ctx.contextMenu.value.selectedEntries];

  void nextTick(() => {
    ctx.closeContextMenu();
  });

  await ctx.createLinksForEntries(entries, linkKind, ctx.currentPath.value);
}

async function handleExtensionAction(registration: ContextMenuItemRegistration) {
  const context = {
    selectedEntries: ctx.contextMenu.value.selectedEntries.map(entry => ({
      path: entry.path,
      name: entry.name,
      isDirectory: entry.is_dir,
      size: entry.size,
      extension: entry.ext ?? undefined,
    })),
  };

  try {
    await registration.handler(context);
  }
  catch (error) {
    console.error('Extension action failed:', error);
  }
}
</script>

<template>
  <ContextMenuContent
    class="file-browser-context-menu personal-compact-context-menu"
    :data-e2e-context-kind="contextKind"
  >
    <FileBrowserActionsMenu
      :selected-entries="ctx.contextMenu.value.selectedEntries"
      :menu-item-component="ContextMenuItem"
      :menu-separator-component="ContextMenuSeparator"
      :is-current-directory-context="isCurrentDirectoryContext"
      compact-context
      :background-context="isCurrentDirectoryContext"
      @open-default="openDefault"
      @refresh="ctx.refresh"
      @action="handleAction"
      @create-link="handleCreateLink"
      @open-custom-dialog="handleOpenCustomDialog"
    />
    <ContextMenuItem
      v-if="!isCurrentDirectoryContext && canMd5"
      data-e2e-context-action="md5"
      @select="calculateContextMd5"
    >
      <HashIcon :size="16" />
      {{ t('fileBrowser.md5Calculate') }}
    </ContextMenuItem>
    <ContextMenuItem
      v-if="!isCurrentDirectoryContext && md5CopyEntry"
      @select="copyContextMd5"
    >
      {{ t('fileBrowser.md5Copy') }}
    </ContextMenuItem>
    <ContextMenuItem
      v-if="customizable"
      @select="customize"
    >
      {{ t('personalDisplay.title') }}
    </ContextMenuItem>
    <FileBrowserExtensionMenuItems
      v-if="!isCurrentDirectoryContext"
      :selected-entries="ctx.contextMenu.value.selectedEntries"
      :menu-item-component="ContextMenuItem"
      :menu-separator-component="ContextMenuSeparator"
      :menu-label-component="ContextMenuLabel"
      @extension-action="handleExtensionAction"
    />
    <ContextMenuSeparator v-if="!isSelectionVirtualLocation(ctx.contextMenu.value.selectedEntries)" />
    <FileBrowserMoreOptionsSubmenu
      v-if="!isSelectionVirtualLocation(ctx.contextMenu.value.selectedEntries)"
      :selected-entries="ctx.contextMenu.value.selectedEntries"
      :background-context="isCurrentDirectoryContext"
    />
  </ContextMenuContent>
</template>

<style>
.file-browser-context-menu.sigma-ui-context-menu-content {
  min-width: 220px;
  max-width: 300px;
  padding: 4px;
}

.personal-compact-context-menu {
  max-height: 85vh;
  overflow-y: auto;
}

.personal-compact-context-menu .sigma-ui-context-menu-item,
.personal-compact-context-menu .sigma-ui-context-menu-sub-trigger {
  padding: 0.25rem 0.5rem;
  font-size: 0.8125rem;
  gap: 0.5rem;
}
</style>
