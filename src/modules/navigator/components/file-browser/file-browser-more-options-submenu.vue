<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { toast } from 'vue-sonner';
import { useI18n } from 'vue-i18n';
import { invoke } from '@tauri-apps/api/core';
import type { DirEntry } from '@/types/dir-entry';
import { ContextMenuSub } from 'reka-ui';
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSubTrigger,
  ContextMenuSubContent,
} from '@/components/ui/context-menu';
import {
  MoreHorizontalIcon,
  Loader2Icon,
} from '@lucide/vue';

type MenuItemSource = 'legacy' | 'modern';

interface ShellContextMenuItem {
  id: number;
  name: string;
  verb: string | null;
  icon: string | null;
  children: ShellContextMenuItem[] | null;
  source?: MenuItemSource;
  isSeparator?: false;
}

interface MenuSeparatorItem {
  id: 0;
  name: string;
  verb: null;
  icon: null;
  children: null;
  isSeparator: true;
}

type MenuListItem = ShellContextMenuItem | MenuSeparatorItem;

interface GetShellContextMenuResult {
  success: boolean;
  items: ShellContextMenuItem[];
  error: string | null;
}

interface OpenWithResult {
  success: boolean;
  error: string | null;
}

const props = defineProps<{
  selectedEntries: DirEntry[];
  backgroundContext?: boolean;
}>();

const { t, locale } = useI18n();
const zh = computed(() => locale.value === 'ch' || locale.value.startsWith('zh'));
const multiSelectionNotice = computed(() => zh.value ? '经典菜单仅支持单选' : 'Classic extensions support one item only');
const triggerLabel = computed(() => zh.value ? '显示更多选项' : 'Show more options');
const open = ref(false);
const isLoading = ref(false);
const menuItems = ref<MenuListItem[]>([]);
const loadError = ref<string | null>(null);
const selectionKey = computed(() => JSON.stringify(props.selectedEntries.map(entry => entry.path)));
let generation = 0;
let loadedKey: string | null = null;
let loadedPaths: string[] = [];
let invoking = false;

function filterMenuItems(items: ShellContextMenuItem[], source: MenuItemSource): ShellContextMenuItem[] {
  return items.flatMap((item) => {
    if (!item.name || item.name.startsWith('-')) return [];
    const children = item.children ? filterMenuItems(item.children, source) : null;
    if (children ? children.length === 0 : item.id <= 0 || !item.verb) return [];
    return [{
      ...item,
      source,
      children,
    }];
  });
}

function failure(error: unknown): GetShellContextMenuResult {
  return {
    success: false,
    items: [],
    error: String(error),
  };
}

watch([open, selectionKey, () => props.backgroundContext], async () => {
  const currentGeneration = ++generation;
  loadedKey = null;
  menuItems.value = [];
  loadError.value = null;
  isLoading.value = false;
  if (!open.value || props.backgroundContext || props.selectedEntries.length === 0) return;
  const paths = props.selectedEntries.map(entry => entry.path);
  const key = JSON.stringify(paths);
  isLoading.value = true;
  const [legacy, modern] = await Promise.all([
    paths.length === 1 ? invoke<GetShellContextMenuResult>('get_shell_context_menu', { filePath: paths[0] }).catch(failure) : Promise.resolve(null),
    invoke<GetShellContextMenuResult>('get_modern_context_menu', { filePaths: paths }).catch(failure),
  ]);
  if (generation !== currentGeneration || !open.value || selectionKey.value !== key) return;
  const modernItems = modern.success ? filterMenuItems(modern.items, 'modern') : [];
  const legacyItems = legacy?.success ? filterMenuItems(legacy.items, 'legacy') : [];
  const separator: MenuSeparatorItem = {
    id: 0,
    name: '__separator',
    verb: null,
    icon: null,
    children: null,
    isSeparator: true,
  };
  menuItems.value = [...modernItems, ...(modernItems.length && legacyItems.length ? [separator] : []), ...legacyItems];
  if (!modern.success && !legacy?.success) loadError.value = modern.error || legacy?.error || t('moreOptions.failedToLoad');
  loadedKey = key;
  loadedPaths = paths;
  isLoading.value = false;
});

async function invokeMenuItem(item: MenuListItem) {
  if (item.isSeparator || !item.id || !item.verb || item.children || !loadedKey
    || loadedKey !== selectionKey.value || props.backgroundContext || invoking) return;
  const paths = [...loadedPaths];
  if (item.source === 'legacy' && paths.length !== 1) return;
  invoking = true;

  try {
    const result = item.source === 'modern'
      ? await invoke<OpenWithResult>('invoke_modern_context_menu_item', {
          filePaths: paths,
          commandId: item.id,
          expectedName: item.name,
          expectedIdentity: item.verb,
        })
      : await invoke<OpenWithResult>('invoke_shell_context_menu_item', {
          filePath: paths[0],
          commandId: item.id,
          commandVerb: item.verb,
          expectedName: item.name,
        });
    if (!result.success) toast.error(result.error || t('moreOptions.failedToLoad'));
  }
  catch (error) {
    toast.error(String(error));
  }
  finally {
    invoking = false;
  }
}
</script>

<template>
  <ContextMenuSub v-model:open="open">
    <ContextMenuSubTrigger data-e2e-context-action="windows-more">
      <MoreHorizontalIcon :size="16" />
      <span>{{ triggerLabel }}</span>
    </ContextMenuSubTrigger>
    <ContextMenuSubContent
      class="more-options-submenu"
      data-e2e-root="windows-shell-options"
    >
      <div class="more-options-submenu__scroll-container">
        <div class="more-options-submenu__empty">
          {{ backgroundContext
            ? (zh ? '暂不支持 Windows 原生空白区域菜单' : 'Windows background menu is not supported')
            : (zh ? 'Windows 扩展 · Sigma 菜单' : 'Windows extensions · Sigma menu') }}
          <br v-if="!backgroundContext && selectedEntries.length > 1">
          <span v-if="!backgroundContext && selectedEntries.length > 1">{{ multiSelectionNotice }}</span>
        </div>
        <template v-if="!backgroundContext">
          <div
            v-if="isLoading"
            class="more-options-submenu__loading"
          >
            <Loader2Icon
              :size="16"
              class="more-options-submenu__spinner"
            />
            <span>{{ t('moreOptions.loading') }}</span>
          </div>

          <template v-else-if="loadError">
            <div class="more-options-submenu__error">
              {{ loadError }}
            </div>
          </template>

          <template v-else>
            <template v-if="menuItems.length > 0">
              <template
                v-for="item in menuItems"
                :key="item.isSeparator ? item.name : `${item.source}-${item.id}-${item.name}`"
              >
                <ContextMenuSeparator v-if="item.isSeparator" />
                <ContextMenuSub v-else-if="item.children && item.children.length > 0">
                  <ContextMenuSubTrigger class="more-options-submenu__item">
                    <span class="more-options-submenu__item-icon">
                      <img
                        v-if="item.icon"
                        :src="item.icon"
                        class="more-options-submenu__item-icon-img"
                      >
                    </span>
                    <span>{{ item.name }} <small>{{ item.source === 'legacy' ? (zh ? '经典' : 'Classic') : (zh ? '现代' : 'Modern') }}</small></span>
                  </ContextMenuSubTrigger>
                  <ContextMenuSubContent class="more-options-submenu more-options-submenu--nested">
                    <div class="more-options-submenu__scroll-container more-options-submenu__scroll-container--nested">
                      <ContextMenuItem
                        v-for="child in item.children"
                        :key="child.id"
                        class="more-options-submenu__item"
                        :data-e2e-shell-source="child.source"
                        @select="invokeMenuItem(child)"
                      >
                        <span class="more-options-submenu__item-icon">
                          <img
                            v-if="child.icon"
                            :src="child.icon"
                            class="more-options-submenu__item-icon-img"
                          >
                        </span>
                        <span>{{ child.name }}</span>
                      </ContextMenuItem>
                    </div>
                  </ContextMenuSubContent>
                </ContextMenuSub>
                <ContextMenuItem
                  v-else
                  class="more-options-submenu__item"
                  :data-e2e-shell-source="item.source"
                  @select="invokeMenuItem(item)"
                >
                  <span class="more-options-submenu__item-icon">
                    <img
                      v-if="item.icon"
                      :src="item.icon"
                      class="more-options-submenu__item-icon-img"
                    >
                  </span>
                  <span>{{ item.name }} <small>{{ item.source === 'legacy' ? (zh ? '经典' : 'Classic') : (zh ? '现代' : 'Modern') }}</small></span>
                </ContextMenuItem>
              </template>
            </template>

            <template v-else>
              <div class="more-options-submenu__empty">
                {{ t('moreOptions.noOptionsAvailable') }}
              </div>
            </template>
          </template>
        </template>
      </div>
    </ContextMenuSubContent>
  </ContextMenuSub>
</template>

<style>
.more-options-submenu {
  min-width: 200px;
  max-width: 320px;
  padding: 4px 0;
}

.more-options-submenu__scroll-container {
  overflow: hidden auto;
  max-height: 400px;
  scrollbar-color: hsl(var(--border)) transparent;
  scrollbar-width: thin;
}

.more-options-submenu__scroll-container--nested {
  max-height: 300px;
}

.more-options-submenu__scroll-container::-webkit-scrollbar {
  width: 8px;
}

.more-options-submenu__scroll-container::-webkit-scrollbar-track {
  background: transparent;
}

.more-options-submenu__scroll-container::-webkit-scrollbar-thumb {
  border-radius: 4px;
  background-color: hsl(var(--border));
}

.more-options-submenu__loading {
  display: flex;
  align-items: center;
  padding: 8px 12px;
  color: hsl(var(--muted-foreground));
  font-size: 0.8125rem;
  gap: 8px;
}

.more-options-submenu__spinner {
  animation: more-options-spin 1s linear infinite;
}

@keyframes more-options-spin {
  from {
    transform: rotate(0deg);
  }

  to {
    transform: rotate(360deg);
  }
}

.more-options-submenu__error {
  padding: 8px 12px;
  color: hsl(var(--destructive));
  font-size: 0.8125rem;
}

.more-options-submenu__empty {
  padding: 8px 12px;
  color: hsl(var(--muted-foreground));
  font-size: 0.8125rem;
}

.more-options-submenu__item {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.more-options-submenu__item > span:last-child {
  overflow: hidden;
  min-width: 0;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.more-options-submenu__item-icon {
  display: flex;
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
}

.more-options-submenu__item-icon-img {
  width: 16px;
  height: 16px;
  object-fit: contain;
}
</style>
