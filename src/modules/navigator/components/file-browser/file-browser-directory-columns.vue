<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script setup lang="ts">
import {
  computed, nextTick, onBeforeUnmount, ref, shallowRef, watch,
} from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { clampDirectoryColumnWidth, withDirectoryColumnWidth, fitDirectoryColumnWidth, DIRECTORY_COLUMN_DEFAULT_WIDTH } from './utils/directory-column-sizing';
import type { DirEntry, DirContents } from '@/types/dir-entry';
import { getPathDisplayName } from '@/utils/normalize-path';
import { arePathsEquivalent } from '@/utils/file-operation-paths';
import { resolveDirectoryContents } from '@/utils/virtual-locations';
import { isAlwaysHiddenWindowsSystemEntry } from '@/utils/is-always-hidden-windows-system-entry';
import { buildDirectoryColumnPaths, createDirectoryColumnLoader } from './utils/directory-columns';

const props = defineProps<{
  currentPath: string;
  contents: DirContents | null;
  enabled: boolean;
  showHidden?: boolean;
  standalone?: boolean;
  sizePct?: number;
}>();
const emit = defineEmits<{
  'update:enabled': [value: boolean];
  'navigate': [path: string];
  'reveal': [directory: string, path: string];
}>();
const { locale } = useI18n();
const userSettingsStore = useUserSettingsStore();
const zh = computed(() => locale.value.startsWith('zh') || locale.value === 'ch');
const labels = computed(() => zh.value
  ? {
      columns: '多级目录',
      error: '读取失败',
      retry: '重试',
      loading: '正在读取…',
      more: '显示更多',
      resize: '拖动调整列宽，双击自动适配',
    }
  : {
      columns: 'Directory columns',
      error: 'Read failed',
      retry: 'Retry',
      loading: 'Loading…',
      more: 'Show more',
      resize: 'Drag to resize; double-click to fit',
    });
const icon = {
  expanded: '▾',
  collapsed: '▸',
  file: '·',
};
const viewport = ref<HTMLElement | null>(null);
const paths = computed(() => buildDirectoryColumnPaths(props.currentPath));
const displayedPaths = computed(() => props.standalone ? paths.value.slice(0, -1) : paths.value);
const ancestorEntries = shallowRef<Record<string, DirEntry[]>>({});
const errors = shallowRef<Record<string, string>>({});
const limits = ref<Record<string, number>>({});
const loader = createDirectoryColumnLoader(async (path) => {
  const result = await resolveDirectoryContents(path, {
    includeShortcutTargets: false,
    includeHardLinkCounts: false,
    includeItemCounts: false,
  }, 15000);
  return result.entries;
});

const provisionalWidths = ref<Record<string, number>>({});
const storedWidths = computed(() => userSettingsStore.userSettings.personalAppearance?.directoryColumnWidths ?? {});
let activeResize: {
  path: string;
  originX: number;
  originWidth: number;
  pointerId: number;
  direction: number;
} | null = null;

function widthFor(path: string): number {
  return clampDirectoryColumnWidth(provisionalWidths.value[path] ?? storedWidths.value[path] ?? (props.standalone ? DIRECTORY_COLUMN_DEFAULT_WIDTH * (props.sizePct ?? 100) / 100 : DIRECTORY_COLUMN_DEFAULT_WIDTH));
}

async function persistWidth(path: string, width: number) {
  const value = clampDirectoryColumnWidth(width);
  provisionalWidths.value = {
    ...provisionalWidths.value,
    [path]: value,
  };

  try {
    await userSettingsStore.set('personalAppearance.directoryColumnWidths', withDirectoryColumnWidth(storedWidths.value, path, value));
  }
  catch (error) {
    console.error('Failed to save directory column width', error);
  }
  finally {
    const remaining = { ...provisionalWidths.value };
    if (remaining[path] === value) delete remaining[path];
    provisionalWidths.value = remaining;
  }
}

function beginResize(event: PointerEvent, path: string) {
  if (event.button !== 0) return;
  const handle = event.currentTarget as HTMLElement;
  const direction = getComputedStyle(handle).direction === 'rtl' ? -1 : 1;
  activeResize = {
    path,
    originX: event.clientX,
    originWidth: widthFor(path),
    pointerId: event.pointerId,
    direction,
  };
  handle.setPointerCapture?.(event.pointerId);
}

function moveResize(event: PointerEvent) {
  if (!activeResize || event.pointerId !== activeResize.pointerId) return;
  const { path, originX, originWidth, direction } = activeResize;
  provisionalWidths.value = {
    ...provisionalWidths.value,
    [path]: clampDirectoryColumnWidth(originWidth + (event.clientX - originX) * direction),
  };
}

function finishResize(event: PointerEvent, cancelled = false) {
  if (!activeResize || event.pointerId !== activeResize.pointerId) return;
  const { path, originWidth } = activeResize;
  activeResize = null;

  if (!cancelled && widthFor(path) !== originWidth) void persistWidth(path, widthFor(path));
  else {
    const remaining = { ...provisionalWidths.value };
    delete remaining[path];
    provisionalWidths.value = remaining;
  }
}

function fitColumn(path: string) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const style = viewport.value ? getComputedStyle(viewport.value) : undefined;
  const fontSize = style?.fontSize || '12px';
  const family = style?.fontFamily || 'system-ui';
  if (ctx) ctx.font = `600 ${fontSize} ${family}`;

  function measure(text: string) {
    return ctx?.measureText(text).width ?? Array.from(text).length * (Number.parseFloat(fontSize) || 12) * 2 / 3;
  }

  const titles = [getPathDisplayName(path) || path, ...visibleEntries(path, undefined).map(entry => entry.name)];
  void persistWidth(path, fitDirectoryColumnWidth(titles, measure));
}

function handleResizeKey(event: KeyboardEvent, path: string) {
  const direction = getComputedStyle(event.currentTarget as HTMLElement).direction === 'rtl' ? -1 : 1;

  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    const delta = (event.key === 'ArrowRight' ? 16 : -16) * direction;
    void persistWidth(path, widthFor(path) + delta);
  }
  else if (event.key === 'Enter') {
    event.preventDefault();
    fitColumn(path);
  }
}

let loadGeneration = 0;

async function loadColumns() {
  const request = ++loadGeneration;
  loader.cancel();
  if (!props.enabled) return;
  // Keep shared ancestor results visible while refreshing all current ancestor columns.
  const ancestors = paths.value.slice(0, -1);
  ancestorEntries.value = Object.fromEntries(ancestors.filter(path => ancestorEntries.value[path]).map(path => [path, ancestorEntries.value[path]!]));
  errors.value = {};
  await nextTick();
  if (request !== loadGeneration) return;
  if (viewport.value) viewport.value.scrollLeft = viewport.value.scrollWidth;
  await loader.load(ancestors, (path, entries) => {
    ancestorEntries.value = {
      ...ancestorEntries.value,
      [path]: entries,
    };
  }, (path, error) => {
    errors.value = {
      ...errors.value,
      [path]: error instanceof Error ? error.message : String(error),
    };
  });
}

watch(() => [props.currentPath, props.enabled] as const, () => {
  void loadColumns();
}, { immediate: true });
onBeforeUnmount(() => {
  loadGeneration++;
  loader.cancel();
});

function sortedEntriesAt(path: string): DirEntry[] {
  const entries = arePathsEquivalent(path, props.currentPath) && props.contents && arePathsEquivalent(path, props.contents.path)
    ? props.contents.entries
    : ancestorEntries.value[path] ?? [];
  const sorted = entries.filter(entry => !isAlwaysHiddenWindowsSystemEntry(entry.path, entry.name)
    && (props.showHidden || (!entry.is_hidden && !entry.name.startsWith('.'))))
    .sort((a, b) => Number(b.is_dir) - Number(a.is_dir) || a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: 'base',
    }));
  return sorted;
}

const entriesByPath = computed(() => Object.fromEntries(paths.value.map(path => [path, sortedEntriesAt(path)])));

function entriesAt(path: string): DirEntry[] {
  return entriesByPath.value[path] ?? [];
}

function visibleEntries(path: string, nextPath: string | undefined): DirEntry[] {
  const entries = entriesAt(path);
  const visible = entries.slice(0, limits.value[path] ?? 200);
  const selected = nextPath && entries.find(entry => arePathsEquivalent(entry.path, nextPath));
  if (selected && !visible.includes(selected)) visible.unshift(selected);
  return visible;
}

function clickEntry(directory: string, entry: DirEntry) {
  if (entry.is_dir) emit('navigate', entry.path);
  else emit('reveal', directory, entry.path);
}
</script>

<template>
  <section
    v-if="!standalone || displayedPaths.length"
    class="directory-columns"
    :class="{ 'directory-columns--standalone': standalone }"
    :style="standalone ? { '--standalone-column-row-height': `${Math.max(20, 24 * (sizePct ?? 100) / 100)}px` } : undefined"
  >
    <button
      v-if="!standalone"
      type="button"
      class="directory-columns__toggle"
      :aria-expanded="enabled"
      @click="emit('update:enabled', !enabled)"
    >
      {{ enabled ? icon.expanded : icon.collapsed }} {{ labels.columns }}
    </button>
    <div
      v-if="enabled && displayedPaths.length"
      ref="viewport"
      class="directory-columns__viewport"
    >
      <section
        v-for="(path, index) in displayedPaths"
        :key="path"
        class="directory-columns__column"
        :style="{ width: `${widthFor(path)}px`, flexBasis: `${widthFor(path)}px` }"
      >
        <button
          type="button"
          class="directory-columns__heading"
          :title="path"
          @click="emit('navigate', path)"
        >
          {{ getPathDisplayName(path) || path }}
        </button>
        <div class="directory-columns__entries">
          <div
            v-if="errors[path]"
            class="directory-columns__message"
            :title="errors[path]"
          >
            {{ labels.error }}
            <button
              type="button"
              @click="loadColumns"
            >
              {{ labels.retry }}
            </button>
          </div>
          <div
            v-else-if="index < paths.length - 1 && !ancestorEntries[path]"
            class="directory-columns__message"
          >
            {{ labels.loading }}
          </div>
          <button
            v-for="entry in visibleEntries(path, paths[index + 1])"
            :key="entry.path"
            type="button"
            class="directory-columns__entry"
            :class="{ 'directory-columns__entry--ancestor': paths[index + 1] && arePathsEquivalent(entry.path, paths[index + 1]!) }"
            :data-entry-path="entry.path"
            :title="entry.name + '\n' + entry.path"
            @click="clickEntry(path, entry)"
          >
            <span aria-hidden="true">{{ entry.is_dir ? icon.collapsed : icon.file }}</span>
            <span>{{ entry.name }}</span>
          </button>
          <button
            v-if="entriesAt(path).length > (limits[path] ?? 200)"
            type="button"
            @click="limits[path] = (limits[path] ?? 200) + 200"
          >
            {{ labels.more }}
          </button>
        </div>
        <div
          class="directory-columns__resize"
          role="separator"
          tabindex="0"
          aria-orientation="vertical"
          :aria-label="labels.resize"
          :aria-valuemin="120"
          :aria-valuemax="600"
          :aria-valuenow="widthFor(path)"
          :title="labels.resize"
          @pointerdown.stop.prevent="beginResize($event, path)"
          @pointermove="moveResize"
          @pointerup.stop="finishResize($event)"
          @pointercancel="finishResize($event, true)"
          @lostpointercapture="finishResize($event, true)"
          @dblclick.stop.prevent="fitColumn(path)"
          @keydown="handleResizeKey($event, path)"
        />
      </section>
    </div>
  </section>
</template>

<style scoped>
.directory-columns--standalone {
  display: flex;
  overflow: hidden;
  width: min(63%, 660px);
  min-width: 0;
  flex: 0 0 auto;
  border-bottom: 0;
  border-inline-end: 1px solid hsl(var(--border));
}

.directory-columns--standalone .directory-columns__viewport {
  max-height: none;
  flex: 1;
}

.directory-columns--standalone .directory-columns__entry {
  height: var(--standalone-column-row-height);
}

.directory-columns {
  min-height: 0;
  flex-shrink: 0;
  border-bottom: 1px solid hsl(var(--border));
}

.directory-columns__toggle {
  padding: 3px 8px;
  font-size: 0.75rem;
}

.directory-columns__viewport {
  display: flex;
  overflow: auto hidden;
  max-height: min(24vh, 210px);
  font-size: 0.75rem;
}

.directory-columns__column {
  position: relative;
  display: flex;
  width: 220px;
  min-height: 90px;
  flex: 0 0 220px;
  flex-direction: column;
  border-right: 1px solid hsl(var(--border));
}

.directory-columns__heading {
  overflow: hidden;
  height: max(24px, 1.5rem);
  flex-shrink: 0;
  padding: 2px 10px 2px 8px;
  border-bottom: 1px solid hsl(var(--border));
  font-weight: 600;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.directory-columns__entries {
  overflow: hidden auto;
  min-height: 0;
}

.directory-columns__entry {
  display: flex;
  width: 100%;
  height: max(24px, 1.5rem);
  align-items: center;
  padding: 2px 10px 2px 8px;
  font-size: 0.75rem;
  gap: 4px;
  text-align: left;
  white-space: nowrap;
}

.directory-columns__entry span:first-child {
  flex-shrink: 0;
}

.directory-columns__entry span:last-child {
  overflow: hidden;
  min-width: 0;
  text-overflow: ellipsis;
}

.directory-columns__entry:hover,
.directory-columns__entry:focus-visible,
.directory-columns__entry--ancestor {
  background: hsl(var(--primary) / 18%);
}

.directory-columns__message {
  padding: 6px 8px;
  font-size: 0.75rem;
}

.directory-columns__resize {
  position: absolute;
  z-index: 2;
  width: 10px;
  cursor: col-resize;
  inset-block: 0;
  inset-inline-end: -3px;
  touch-action: none;
  user-select: none;
}

.directory-columns__resize:hover,
.directory-columns__resize:focus-visible {
  background: hsl(var(--primary) / 24%);
}
</style>
