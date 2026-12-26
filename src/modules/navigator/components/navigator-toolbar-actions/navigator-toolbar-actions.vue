<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import {
  computed, inject, onMounted, onUnmounted, ref, type Component, type ComponentPublicInstance,
} from 'vue';
import { useI18n } from 'vue-i18n';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { Switch } from '@/components/ui/switch';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ContextMenuShortcut } from '@/components/ui/context-menu';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  ArchiveIcon, CheckIcon, ClipboardPasteIcon, CopyIcon, FileDiffIcon, FlipHorizontalIcon,
  PanelLeftOpenIcon, PanelLeftRightDashedIcon, PanelRightIcon, PanelRightOpenIcon,
  CircleHelpIcon, EllipsisIcon, PencilIcon, ScissorsIcon, Trash2Icon,
  LinkIcon, EyeIcon, InfoIcon, Share2Icon, CalculatorIcon, XIcon,
} from '@lucide/vue';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { useShortcutsStore } from '@/stores/runtime/shortcuts';
import { usePlatformStore } from '@/stores/runtime/platform';
import type { SplitViewMode } from '@/types/user-settings';
import type { Tab } from '@/types/workspaces';
import type { DirEntry } from '@/types/dir-entry';
import { useNavigationPanelLayoutContext } from '@/modules/navigator/components/navigation-panel/composables/use-navigation-panel-layout';
import { eligibleDirectorySizeEntries, MANUAL_DIRECTORY_SIZE_LIMIT, useDirSizesStore } from '@/stores/runtime/dir-sizes';
import { navigatorFilterTargetKey } from '@/modules/navigator/utils/personal-v22-toolbar-target';
import { useFileShelfStore } from '@/modules/navigator/components/file-shelf/file-shelf';
import { providePaneSortTab } from '../file-browser/utils/pane-sort-state';
import FileBrowserToolbarCreateButton from '../file-browser/file-browser-toolbar-create-button.vue';
import FileBrowserPaneOptionsMenu from '../file-browser/file-browser-pane-options-menu.vue';
import FileBrowserLayoutPanel from '../file-browser/file-browser-layout-panel.vue';
import FileBrowserMd5Actions from '../file-browser/file-browser-md5-actions.vue';
import { GlobalSearchToolbarButton } from '@/modules/global-search';
import { LanShareToolbarButton } from '@/modules/lan-share';
import { StatusCenterToolbarButton } from '@/modules/status-center';
import CommandPaletteToolbarButton from '@/modules/extensions/components/command-palette-toolbar-button.vue';
import {
  canRunToolbarAction, getToolbarOverflow, hasRealToolbarDirectory,
  type PrimaryFileAction, type ToolbarFileAction,
} from './file-action-toolbar-policy';

const props = defineProps<{
  isSplitView: boolean;
  showInfoPanel: boolean;
  isGlobalSearchOpen: boolean;
  selection: DirEntry[];
  directoryEntries: DirEntry[];
  directoryPath: string;
  activeTab?: Tab;
  canPaste: boolean;
  fileShelfOpen: boolean;
  comparisonOpen: boolean;
}>();

const emit = defineEmits<{
  'toggle-split-view': [];
  'toggle-info-panel': [];
  'toggle-file-shelf': [];
  'toggle-comparison': [];
  'file-action': [action: ToolbarFileAction];
  'paste': [];
  'create': [kind: 'file' | 'directory'];
}>();

const { t, locale } = useI18n();
const userSettingsStore = useUserSettingsStore();
const shortcutsStore = useShortcutsStore();
const platformStore = usePlatformStore();
const shelf = useFileShelfStore();
const dirSizes = useDirSizesStore();
const filterTarget = inject(navigatorFilterTargetKey, null);

function setFilterTarget(element: Element | ComponentPublicInstance | null) {
  if (filterTarget) filterTarget.value = element instanceof HTMLElement ? element : null;
}

const { showNavigationPanel, toggleNavigationPanel } = useNavigationPanelLayoutContext();

// This is outside the pane DOM. Provide the actual focused tab so sort settings
// still affect only that pane even if the two panes show the same directory.
providePaneSortTab(() => props.isGlobalSearchOpen ? undefined : props.activeTab);

function tr(zh: string, en: string): string {
  return locale.value === 'ch' || locale.value.startsWith('zh') ? zh : en;
}

const definitions = computed<Record<PrimaryFileAction, {
  label: string;
  icon: Component;
  shortcut: string;
}>>(() => ({
  copy: {
    label: t('fileBrowser.actions.copy'),
    icon: CopyIcon,
    shortcut: shortcutsStore.getShortcutLabel('copy'),
  },
  cut: {
    label: tr('剪切', 'Cut'),
    icon: ScissorsIcon,
    shortcut: shortcutsStore.getShortcutLabel('cut'),
  },
  paste: {
    label: t('fileBrowser.actions.paste'),
    icon: ClipboardPasteIcon,
    shortcut: shortcutsStore.getShortcutLabel('paste'),
  },
  rename: {
    label: t('fileBrowser.actions.rename'),
    icon: PencilIcon,
    shortcut: shortcutsStore.getShortcutLabel('rename'),
  },
  share: {
    label: t('fileBrowser.actions.share'),
    icon: Share2Icon,
    shortcut: '',
  },
  delete: {
    label: t('fileBrowser.actions.delete'),
    icon: Trash2Icon,
    shortcut: shortcutsStore.getShortcutLabel('delete'),
  },
}));

const actionContext = computed(() => ({
  selection: props.selection,
  directoryPath: props.directoryPath,
  platform: platformStore.currentPlatform,
  canPaste: props.canPaste && !props.isGlobalSearchOpen,
}));
const canCreate = computed(() => !props.isGlobalSearchOpen && hasRealToolbarDirectory(props.directoryPath));

function actionEnabled(action: ToolbarFileAction | 'paste'): boolean {
  return canRunToolbarAction(action, actionContext.value);
}

function runAction(action: ToolbarFileAction | 'paste') {
  // Re-evaluate against the current props on activation: the focused pane
  // or selected rows may have changed while a menu was open.
  if (!actionEnabled(action)) return;
  if (action === 'paste') emit('paste');
  else emit('file-action', action);
}

function create(kind: 'file' | 'directory') {
  if (canCreate.value) emit('create', kind);
}

const secondaryActions = computed(() => [
  {
    key: 'shelf' as const,
    label: tr('临时文件篮', 'File basket') + ' ' + shelf.items.length,
    icon: ArchiveIcon,
    pressed: props.fileShelfOpen,
    disabled: false,
  },
  {
    key: 'comparison' as const,
    label: tr('目录对比', 'Compare folders'),
    icon: FileDiffIcon,
    pressed: props.comparisonOpen && props.isSplitView,
    disabled: !props.isSplitView || props.isGlobalSearchOpen,
  },
  {
    key: 'split' as const,
    label: t('splitView'),
    icon: splitViewMode.value === 'linked' ? PanelLeftRightDashedIcon : FlipHorizontalIcon,
    pressed: props.isSplitView,
    disabled: props.isGlobalSearchOpen,
  },
]);

function runSecondary(key: 'shelf' | 'comparison' | 'split') {
  if (key === 'shelf') emit('toggle-file-shelf');
  else if (key === 'comparison' && props.isSplitView && !props.isGlobalSearchOpen) emit('toggle-comparison');
  else if (key === 'split' && !props.isGlobalSearchOpen) emit('toggle-split-view');
}

const toolbarRef = ref<HTMLElement | null>(null);
const width = ref(0);
const overflow = computed(() => getToolbarOverflow(width.value));
let resizeObserver: ResizeObserver | undefined;

function updateWidth() {
  if (toolbarRef.value) width.value = toolbarRef.value.getBoundingClientRect().width;
}

onMounted(() => {
  updateWidth();

  if (typeof ResizeObserver !== 'undefined' && toolbarRef.value) {
    resizeObserver = new ResizeObserver(updateWidth);
    resizeObserver.observe(toolbarRef.value);
  }

  window.addEventListener('resize', updateWidth);
});

onUnmounted(() => {
  resizeObserver?.disconnect();
  window.removeEventListener('resize', updateWidth);
});

const inlineRightActions = computed(() => secondaryActions.value.filter(item =>
  item.key === 'shelf' || (item.key === 'split' && overflow.value.inlineSecondary),
).reverse());
const toolsSecondaryActions = computed(() => secondaryActions.value.filter(item =>
  item.key === 'comparison' || (item.key === 'split' && !overflow.value.inlineSecondary),
));

const folderSizeEligibility = computed(() => eligibleDirectorySizeEntries(
  props.isGlobalSearchOpen ? '' : props.directoryPath, props.directoryEntries,
));
const canCalculateFolderSizes = computed(() => !props.isGlobalSearchOpen
  && hasRealToolbarDirectory(props.directoryPath) && !folderSizeEligibility.value.reason && !dirSizes.manualBusy);
const folderSizeLabel = computed(() => tr('计算当前目录全部文件夹大小', 'Calculate all folder sizes in current directory'));
const folderSizeReason = computed(() => {
  if (dirSizes.manualBusy) return tr('正在计算文件夹大小', 'Folder size calculation is already running');

  switch (folderSizeEligibility.value.reason) {
    case 'invalid': return tr('仅限已加载的真实目录', 'Requires a loaded filesystem directory');
    case 'empty': return tr('没有可计算的文件夹', 'No eligible folders');
    case 'limit': return tr(`最多计算 ${MANUAL_DIRECTORY_SIZE_LIMIT.toLocaleString()} 个直接子文件夹`, `At most ${MANUAL_DIRECTORY_SIZE_LIMIT.toLocaleString()} direct child folders`);
    default: return tr('直接子文件夹', 'Direct child folders') + ': ' + folderSizeEligibility.value.entries.length;
  }
});
const folderSizeProgress = computed(() => {
  const batch = dirSizes.manualBatch;
  if (!batch) return '';
  const progress = `${batch.completed}/${batch.total}`;
  if (batch.cancelling) return tr('正在取消', 'Cancelling') + ' ' + progress;
  if (batch.running) return tr('文件夹大小', 'Folder sizes') + ' ' + progress;
  return tr('上次批量大小计算', 'Last folder-size batch') + ': ' + progress
    + ' · ' + tr('完成', 'Complete') + ' ' + batch.succeeded
    + ' · ' + tr('部分', 'Partial') + ' ' + batch.partial
    + ' · ' + tr('失败', 'Failed') + ' ' + batch.failed
    + ' · ' + tr('跳过', 'Skipped') + ' ' + batch.skipped
    + (batch.cancelled ? ' · ' + tr('已取消', 'Cancelled') : '');
});

async function calculateAllFolderSizes() {
  if (!canCalculateFolderSizes.value) return;
  await dirSizes.startDirectorySizeBatch(props.directoryPath, [...props.directoryEntries]);
}

function cancelFolderSizes() {
  if (dirSizes.manualBatchRunning && !dirSizes.manualBatch?.cancelling) {
    void dirSizes.cancelDirectorySizeBatch();
  }
}

const infoPanelDynamicSize = computed(() => userSettingsStore.userSettings.navigator.infoPanel.dynamicSize);
const splitViewMode = computed(() => userSettingsStore.userSettings.navigator.splitViewMode);

async function handleSplitViewModeChange(value: string | number) {
  if (props.isGlobalSearchOpen || (value !== 'split' && value !== 'linked')) return;
  await userSettingsStore.set('navigator.splitViewMode', value as SplitViewMode);
}

async function handleToggleInfoPanelDynamicSize(enabled: boolean) {
  await userSettingsStore.set('navigator.infoPanel.dynamicSize', enabled);
}
</script>

<template>
  <div
    ref="toolbarRef"
    class="navigator-toolbar-actions"
    data-e2e-root="personal-file-actions"
    :aria-label="tr('文件操作工具栏', 'File actions toolbar')"
    role="toolbar"
  >
    <div class="navigator-toolbar-actions__primary">
      <FileBrowserToolbarCreateButton
        :text-label="tr('新建', 'New')"
        :disabled="!canCreate"
        @create-new-file="create('file')"
        @create-new-directory="create('directory')"
      />
      <span
        v-if="overflow.visible.length"
        class="navigator-toolbar-actions__divider"
        aria-hidden="true"
      />
      <Tooltip
        v-for="action in overflow.visible"
        :key="action"
      >
        <TooltipTrigger as-child>
          <Button
            variant="ghost"
            size="icon"
            class="navigator-toolbar-actions__file-button"
            :data-personal-file-action="action"
            :aria-label="definitions[action].label"
            :title="definitions[action].label"
            :disabled="!actionEnabled(action)"
            @click="runAction(action)"
          >
            <component
              :is="definitions[action].icon"
              :size="17"
            />
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          <div class="navigator-toolbar-actions__tooltip-row">
            {{ definitions[action].label }}
            <ContextMenuShortcut v-if="definitions[action].shortcut">
              {{ definitions[action].shortcut }}
            </ContextMenuShortcut>
          </div>
        </TooltipContent>
      </Tooltip>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger as-child>
            <DropdownMenuTrigger as-child>
              <Button
                variant="ghost"
                size="sm"
                class="navigator-toolbar-actions__tools-button"
                data-personal-file-action="overflow"
                :aria-label="tr('更多文件操作', 'More file actions')"
                :title="tr('更多文件操作', 'More file actions')"
              >
                <EllipsisIcon :size="18" />
                <span>{{ tr('工具', 'Tools') }}</span>
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{{ tr('更多文件操作', 'More file actions') }}</TooltipContent>
          <DropdownMenuContent
            side="bottom"
            align="end"
            class="navigator-settings-menu personal-toolbar-overflow-menu"
            :prevent-close-focus-return="true"
          >
            <ScrollArea
              type="auto"
              class="navigator-settings-menu__scroll"
            >
              <div class="navigator-settings-menu__scroll-content">
                <DropdownMenuItem
                  v-for="action in overflow.overflow"
                  :key="action"
                  :data-personal-overflow-action="action"
                  :disabled="!actionEnabled(action)"
                  @select="runAction(action)"
                >
                  <component
                    :is="definitions[action].icon"
                    :size="16"
                  />
                  {{ definitions[action].label }}
                  <ContextMenuShortcut v-if="definitions[action].shortcut">
                    {{ definitions[action].shortcut }}
                  </ContextMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuSeparator v-if="overflow.overflow.length" />
                <DropdownMenuItem
                  data-e2e-action="folder-size-all"
                  :disabled="!canCalculateFolderSizes"
                  :title="folderSizeReason"
                  @select="calculateAllFolderSizes"
                >
                  <CalculatorIcon :size="16" />
                  {{ folderSizeLabel }}
                </DropdownMenuItem>
                <div
                  v-if="folderSizeProgress"
                  class="navigator-toolbar-actions__batch-summary"
                  data-e2e-root="folder-size-batch-status"
                  :data-total="dirSizes.manualBatch?.total"
                  :data-completed="dirSizes.manualBatch?.completed"
                  :data-succeeded="dirSizes.manualBatch?.succeeded"
                  :data-partial="dirSizes.manualBatch?.partial"
                  :data-failed="dirSizes.manualBatch?.failed"
                  :data-skipped="dirSizes.manualBatch?.skipped"
                  :data-running="String(dirSizes.manualBatch?.running ?? false)"
                  role="status"
                >
                  {{ folderSizeProgress }}
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  data-personal-overflow-action="copy-path"
                  :disabled="!actionEnabled('copy-path')"
                  @select="runAction('copy-path')"
                >
                  <LinkIcon :size="16" />
                  {{ tr('复制路径', 'Copy path') }}
                </DropdownMenuItem>
                <DropdownMenuItem
                  data-personal-overflow-action="quick-view"
                  :disabled="!actionEnabled('quick-view')"
                  @select="runAction('quick-view')"
                >
                  <EyeIcon :size="16" />
                  {{ t('fileBrowser.actions.quickView') }}
                </DropdownMenuItem>
                <DropdownMenuItem
                  v-if="platformStore.isWindows"
                  data-personal-overflow-action="properties"
                  :disabled="!actionEnabled('properties')"
                  @select="runAction('properties')"
                >
                  <InfoIcon :size="16" />
                  {{ t('fileBrowser.actions.properties') }}
                </DropdownMenuItem>
                <template v-if="toolsSecondaryActions.length">
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    v-for="item in toolsSecondaryActions"
                    :key="item.key"
                    :data-personal-overflow-action="item.key"
                    :disabled="item.disabled"
                    @select="runSecondary(item.key)"
                  >
                    <component
                      :is="item.icon"
                      :size="16"
                    />
                    {{ item.label }}
                    <CheckIcon
                      v-if="item.pressed"
                      :size="14"
                    />
                  </DropdownMenuItem>
                </template>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  data-personal-overflow-action="navigation"
                  @select="toggleNavigationPanel"
                >
                  <PanelLeftOpenIcon :size="16" />
                  {{ t('navigator.navigationPanel') }}
                  <CheckIcon
                    v-if="showNavigationPanel"
                    :size="14"
                  />
                </DropdownMenuItem>
                <DropdownMenuItem
                  v-if="!overflow.inlineSecondary"
                  data-personal-overflow-action="info-panel"
                  @select="emit('toggle-info-panel')"
                >
                  <PanelRightOpenIcon :size="16" />
                  {{ t('settings.infoPanel.title') }}
                  <CheckIcon
                    v-if="showInfoPanel"
                    :size="14"
                  />
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <div class="navigator-settings-menu__title">
                  {{ t('settings.navigator.navigatorOptions') }}
                </div>
                <DropdownMenuItem
                  @select.prevent
                  class="navigator-settings-menu__item navigator-settings-menu__row"
                >
                  <span class="navigator-settings-menu__row-label">
                    <FlipHorizontalIcon
                      :size="16"
                      class="navigator-settings-menu__row-icon"
                    />
                    {{ t('splitView') }}
                  </span>
                  <Tabs
                    :model-value="splitViewMode"
                    class="navigator-settings-menu__choice-tabs"
                    @update:model-value="handleSplitViewModeChange"
                  >
                    <TabsList class="sigma-ui-tabs-list--page">
                      <Tooltip>
                        <TooltipTrigger as-child>
                          <TabsTrigger
                            value="split"
                            :disabled="isGlobalSearchOpen"
                          >
                            {{ t('splitViewModeSplit') }}
                          </TabsTrigger>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">
                          {{ t('splitViewModeSplitTooltip') }}
                        </TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger as-child>
                          <TabsTrigger
                            value="linked"
                            :disabled="isGlobalSearchOpen"
                          >
                            {{ t('splitViewModeLinked') }}
                          </TabsTrigger>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">
                          {{ t('splitViewModeLinkedTooltip') }}
                        </TooltipContent>
                      </Tooltip>
                    </TabsList>
                  </Tabs>
                </DropdownMenuItem>
                <DropdownMenuItem
                  @select.prevent
                  class="navigator-settings-menu__item navigator-settings-menu__row"
                >
                  <span class="navigator-settings-menu__row-label">
                    <PanelRightIcon
                      :size="16"
                      class="navigator-settings-menu__row-icon"
                    />
                    {{ t('settings.infoPanel.dynamicSize') }}
                  </span>
                  <div class="navigator-settings-menu__item-controls">
                    <Tooltip>
                      <TooltipTrigger as-child>
                        <button
                          type="button"
                          class="navigator-settings-menu__info-trigger"
                          :aria-label="t('settings.infoPanel.dynamicSizeTooltip')"
                          @click.stop
                        >
                          <CircleHelpIcon :size="14" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent
                        side="top"
                        class="navigator-settings-menu__info-tooltip"
                      >
                        {{ t('settings.infoPanel.dynamicSizeTooltip') }}
                      </TooltipContent>
                    </Tooltip>
                    <Switch
                      class="navigator-settings-menu__switch"
                      :model-value="infoPanelDynamicSize"
                      @update:model-value="handleToggleInfoPanelDynamicSize"
                    />
                  </div>
                </DropdownMenuItem>
              </div>
            </ScrollArea>
          </DropdownMenuContent>
        </Tooltip>
      </DropdownMenu>
    </div>

    <div class="navigator-toolbar-actions__right">
      <div
        :ref="setFilterTarget"
        class="navigator-toolbar-actions__filter-target"
        data-e2e-root="toolbar-filter-target"
      />
      <FileBrowserPaneOptionsMenu
        v-if="hasRealToolbarDirectory(directoryPath) && !isGlobalSearchOpen"
        :path="directoryPath"
      />
      <FileBrowserLayoutPanel
        v-if="!isGlobalSearchOpen"
        :folder-path="directoryPath"
        :is-split-view="isSplitView"
        :file-shelf-open="fileShelfOpen"
        @toggle-split-view="emit('toggle-split-view')"
        @toggle-file-shelf="emit('toggle-file-shelf')"
      />
      <Button
        v-if="dirSizes.manualBatchRunning"
        variant="ghost"
        size="sm"
        data-e2e-action="folder-size-cancel"
        :title="folderSizeProgress"
        :aria-label="tr('取消文件夹大小计算', 'Cancel folder size calculation')"
        :disabled="dirSizes.manualBatch?.cancelling"
        @click="cancelFolderSizes"
      >
        <XIcon :size="15" />
        {{ folderSizeProgress }}
      </Button>
      <Tooltip
        v-for="item in inlineRightActions"
        :key="item.key"
      >
        <TooltipTrigger as-child>
          <Button
            variant="ghost"
            size="icon"
            class="navigator-toolbar-actions__file-button"
            :class="{
              'navigator-toolbar-actions__button--active': item.pressed,
              'navigator-toolbar-actions__count-button': item.key === 'shelf' && shelf.items.length > 0,
            }"
            :data-personal-file-action="item.key"
            :aria-pressed="item.pressed"
            :aria-label="item.label"
            :title="item.label"
            :disabled="item.disabled"
            @click="runSecondary(item.key)"
          >
            <component
              :is="item.icon"
              :size="17"
            />
            <span
              v-if="item.key === 'shelf' && shelf.items.length > 0"
              class="navigator-toolbar-actions__count"
            >{{ shelf.items.length }}</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>{{ item.label }}</TooltipContent>
      </Tooltip>
      <FileBrowserMd5Actions
        :selected-entries="selection"
        :directory-entries="directoryEntries"
        :directory-path="directoryPath"
      />
      <Tooltip v-if="overflow.inlineSecondary">
        <TooltipTrigger as-child>
          <Button
            variant="ghost"
            size="icon"
            class="navigator-toolbar-actions__file-button"
            :class="{ 'navigator-toolbar-actions__button--active': showInfoPanel }"
            data-personal-file-action="info-panel"
            :aria-pressed="showInfoPanel"
            :aria-label="t('settings.infoPanel.title')"
            @click="emit('toggle-info-panel')"
          >
            <PanelRightOpenIcon :size="17" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{{ t('settings.infoPanel.title') }}</TooltipContent>
      </Tooltip>
      <div class="navigator-toolbar-actions__utilities">
        <CommandPaletteToolbarButton />
        <LanShareToolbarButton />
        <StatusCenterToolbarButton />
        <GlobalSearchToolbarButton />
      </div>
    </div>
  </div>
</template>

<style>
.navigator-toolbar-actions {
  display: flex;
  width: 100%;
  min-width: 0;
  min-height: 38px;
  flex-wrap: wrap;
  align-items: center;
  padding: 3px 0.5rem;
  gap: 3px 0.5rem;
}

.navigator-toolbar-actions__primary,
.navigator-toolbar-actions__right,
.navigator-toolbar-actions__utilities {
  display: flex;
  min-width: 0;
  max-width: 100%;
  flex-wrap: wrap;
  align-items: center;
  gap: 3px;
}

.navigator-toolbar-actions__right {
  margin-inline-start: auto;
}

.navigator-toolbar-actions__filter-target {
  display: flex;
  flex-shrink: 0;
  align-items: center;
}

.navigator-toolbar-actions__divider {
  width: 1px;
  height: 19px;
  background: hsl(var(--border));
  margin-inline: 0.125rem;
}

.navigator-toolbar-actions__tools-button {
  gap: 0.25rem;
  white-space: nowrap;
}

.navigator-toolbar-actions__batch-summary {
  padding: 0.375rem 0.5rem;
  color: hsl(var(--muted-foreground));
  font-size: 0.75rem;
  overflow-wrap: anywhere;
}

.navigator-toolbar-actions__utilities {
  flex: 0 1 auto;
}

.navigator-toolbar-actions__file-button {
  width: 31px;
  height: 32px;
  flex-shrink: 0;
}

.navigator-toolbar-actions__utilities > .status-center-toolbar-button,
.navigator-toolbar-actions__utilities .status-center-toolbar-button__button {
  min-width: 0;
  max-inline-size: 100%;
}

.navigator-toolbar-actions__count-button {
  width: auto;
  min-width: 31px;
  gap: 3px;
}

.navigator-toolbar-actions__count,
.navigator-toolbar-actions__overflow-count {
  min-width: 12px;
  padding: 0 3px;
  border-radius: var(--radius-sm);
  background-color: hsl(var(--primary) / 15%);
  color: hsl(var(--primary));
  font-size: 0.625rem;
  font-variant-numeric: tabular-nums;
}

.navigator-toolbar-actions__button--active {
  background-color: hsl(var(--secondary));
}

.navigator-toolbar-actions__button--active svg {
  color: hsl(var(--primary));
}

.personal-toolbar-overflow-menu.sigma-ui-dropdown-menu-content {
  max-width: calc(100vw - 16px);
}

.navigator-toolbar-actions__tooltip-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.navigator-settings-menu__title {
  padding: 6px 8px 2px;
  color: hsl(var(--foreground));
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1.25rem;
}

.navigator-settings-menu__row-label {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  color: hsl(var(--foreground));
  font-size: 0.8125rem;
  gap: 8px;
  line-height: 1.25rem;
}

.navigator-settings-menu__row-icon {
  flex-shrink: 0;
  color: hsl(var(--muted-foreground));
}

.navigator-settings-menu__grouping-select.sigma-ui-select-trigger {
  width: 7.5rem;
  height: 28px;
  flex-shrink: 0;
  border: none;
  border-radius: var(--radius-sm);
  background-color: hsl(var(--secondary) / 60%);
  font-size: 0.75rem;
}

.navigator-settings-menu__grouping-select.sigma-ui-select-trigger:hover {
  background-color: hsl(var(--secondary));
}

.navigator-settings-menu__choice-tabs {
  flex-shrink: 0;
}

.navigator-settings-menu.sigma-ui-dropdown-menu-content {
  --navigator-settings-menu-scroll-max: min(
    80vh,
    var(--reka-dropdown-menu-content-available-height, calc(100vh - var(--window-toolbar-height) - 12px))
  );

  width: 320px;
  max-height: var(--navigator-settings-menu-scroll-max);
  padding: 0;
}

.navigator-settings-menu__scroll {
  max-height: var(--navigator-settings-menu-scroll-max);
}

.navigator-settings-menu__scroll [data-reka-scroll-area-viewport] {
  height: auto;
  max-height: var(--navigator-settings-menu-scroll-max);
}

.navigator-settings-menu__scroll-content {
  padding: 0.25rem;
}

.navigator-settings-menu__item.sigma-ui-dropdown-menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: default;
  gap: 12px;
}

.navigator-settings-menu__row.sigma-ui-dropdown-menu-item {
  min-height: 36px;
  padding-block: 4px;
}

.navigator-settings-menu__item.sigma-ui-dropdown-menu-item:focus,
.navigator-settings-menu__item.sigma-ui-dropdown-menu-item:hover {
  background-color: transparent;
  color: inherit;
}

.navigator-settings-menu__item-controls {
  display: flex;
  align-items: center;
  gap: 6px;
}

.navigator-settings-menu__info-trigger {
  display: flex;
  padding: 0;
  border: none;
  background: transparent;
  color: hsl(var(--muted-foreground));
  cursor: help;
  line-height: 0;
}

.navigator-settings-menu__info-trigger:hover {
  color: hsl(var(--foreground));
}

.navigator-settings-menu__info-trigger:focus-visible {
  border-radius: var(--radius-xs);
  outline: 2px solid hsl(var(--ring) / 50%);
  outline-offset: 2px;
}

.navigator-settings-menu__info-tooltip.sigma-ui-tooltip-content {
  max-width: 240px;
}

.navigator-settings-menu__switch.sigma-ui-switch {
  width: 1.75rem;
  height: 1rem;
}

.navigator-settings-menu__switch .sigma-ui-switch__thumb {
  width: 0.75rem;
  height: 0.75rem;
}

.navigator-settings-menu__switch .sigma-ui-switch__thumb[data-state="checked"] {
  transform: translateX(0.75rem);
}
</style>
