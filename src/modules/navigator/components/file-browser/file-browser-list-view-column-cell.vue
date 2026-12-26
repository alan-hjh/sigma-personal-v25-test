<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { toast } from 'vue-sonner';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { useFileMd5Store, isMd5File } from '@/stores/runtime/file-md5';
import type { ListReorderableColumnId } from '@/types/user-settings';
import type { ItemTag } from '@/types/user-stats';
import { Skeleton } from '@/components/ui/skeleton';
import { ItemTagsField } from '@/components/ui/tag-selector';
import type { DirEntry } from '@/types/dir-entry';
import FileBrowserListSizeSpinner from './file-browser-list-size-spinner.vue';
import FileBrowserFolderSizeAction from './file-browser-folder-size-action.vue';
import { canUseFolderSizeAction } from '@/stores/runtime/dir-sizes';
import FileBrowserListSizeValue from './file-browser-list-size-value.vue';

interface FileBrowserListDateDisplay {
  primary: string;
  absolute: string;
  showHoverSwap: boolean;
  ageBand?: string;
}

interface FileBrowserListTagBadge {
  id: string;
  name: string;
  style: Record<string, string>;
}

interface FileBrowserListViewColumnRow {
  entry: DirEntry;
  itemsDisplay: string;
  sizeDisplay: string | null;
  sizeTitle?: string;
  isDirLoadingWithProgress: boolean;
  isSizeSkeletonVisible: boolean;
  modifiedDate: FileBrowserListDateDisplay;
  createdDate: FileBrowserListDateDisplay;
  selectedTagIds: string[];
  tagBadges: FileBrowserListTagBadge[];
  tagSummary: string;
  isTagSelectorMounted: boolean;
  kindLabel: string;
  linksDisplay: string;
  linkStatusLabel: string;
  isLinkSkeletonVisible: boolean;
}

const props = defineProps<{
  columnId: ListReorderableColumnId;
  row: FileBrowserListViewColumnRow;
  availableTags: ItemTag[];
}>();

const emit = defineEmits<{
  toggleTag: [entry: DirEntry, tagId: string];
  createTag: [entry: DirEntry, name: string];
  renameTag: [tagId: string, name: string];
  updateTagColor: [tagId: string, color: string];
  reorderTags: [tags: ItemTag[]];
  tagsOpenChange: [entryPath: string, open: boolean];
  openTagSelector: [entryPath: string];
}>();

const { t } = useI18n();
const md5Store = useFileMd5Store();
const md5State = computed(() => props.columnId === 'md5'
  ? md5Store.stateFor(props.row.entry)
  : undefined);
const md5Text = computed(() => {
  switch (md5State.value?.status) {
    case 'done': return md5State.value.result.digest;
    case 'pending': return t('fileBrowser.md5Pending');
    case 'running': return t('fileBrowser.md5Running');
    case 'verifying': return t('fileBrowser.md5Verifying');
    case 'cancelled': return t('fileBrowser.md5Cancelled');
    case 'stale': return t('fileBrowser.md5Stale');
    case 'error': return t('fileBrowser.md5Error');
    case 'unverifiable': return t('fileBrowser.md5Unverifiable');
    default: return isMd5File(props.row.entry) ? t('fileBrowser.md5NotCalculated') : '—';
  }
});
const md5Title = computed(() => {
  const state = md5State.value;

  if (state?.status === 'done') {
    return `${state.result.digest} · ${t('fileBrowser.md5Snapshot', { time: new Date(state.calculatedAt).toLocaleString() })}`;
  }

  return (state?.status === 'error' || state?.status === 'unverifiable') ? state.error : md5Text.value;
});

const md5Status = computed(() => md5State.value?.status
  ?? (isMd5File(props.row.entry) ? 'not-calculated' : 'unsupported'));

watch(() => props.columnId === 'md5' ? props.row.entry : null, (entry) => {
  if (entry) void md5Store.verifyForDisplay(entry);
}, { immediate: true });

async function copyMd5() {
  const hash = await md5Store.validatedHash(props.row.entry);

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

const columnClass = computed(() => `file-browser-list-view__entry-${props.columnId}`);

const tagsColumnInteractionAttrs = computed(() => {
  if (props.columnId !== 'tags') {
    return {};
  }

  return {
    onMousedown: (event: MouseEvent) => event.stopPropagation(),
    onMouseup: (event: MouseEvent) => event.stopPropagation(),
    onClick: (event: MouseEvent) => event.stopPropagation(),
    onContextmenu: (event: MouseEvent) => event.stopPropagation(),
  };
});
</script>

<template>
  <span
    :class="columnClass"
    :data-list-column-id="props.columnId"
    :data-md5-status="props.columnId === 'md5' ? md5Status : undefined"
    v-bind="tagsColumnInteractionAttrs"
  >
    <template v-if="props.columnId === 'md5'">
      <button
        v-if="md5State?.status === 'done' && isMd5File(props.row.entry)"
        class="file-browser-md5-copy"
        data-e2e-action="copy-md5"
        type="button"
        :aria-label="t('fileBrowser.md5Copy')"
        :title="md5Title"
        @pointerdown.stop
        @mousedown.stop
        @mouseup.stop
        @click.stop="copyMd5"
      >{{ md5Text }}</button>
      <span
        v-else
        data-file-drag-content
        :title="md5Title"
      >{{ md5Text }}</span>
    </template>
    <template v-else-if="props.columnId === 'items'">
      <span data-file-drag-content>{{ props.row.itemsDisplay }}</span>
    </template>
    <template v-else-if="props.columnId === 'size'">
      <FileBrowserFolderSizeAction
        v-if="canUseFolderSizeAction(props.row.entry)"
        :entry="props.row.entry"
      />
      <FileBrowserListSizeSpinner
        v-else-if="props.row.isDirLoadingWithProgress"
        data-file-drag-content
        v-memo="[props.row.isDirLoadingWithProgress]"
      />
      <Skeleton
        v-if="props.row.isSizeSkeletonVisible"
        data-file-drag-content
        class="file-browser-list-view__size-skeleton"
      />
      <FileBrowserListSizeValue
        v-else
        data-file-drag-content
        :display="props.row.sizeDisplay"
        :title="props.row.sizeTitle"
      />
    </template>
    <template v-else-if="props.columnId === 'modified'">
      <span
        v-if="props.row.modifiedDate.showHoverSwap"
        data-file-drag-content
        class="file-browser-list-view__date-hover file-browser-list-view__date-hover--relative"
        :data-age="props.row.modifiedDate.ageBand || undefined"
        :title="props.row.modifiedDate.absolute"
      >
        <span class="file-browser-list-view__date-hover-primary">{{ props.row.modifiedDate.primary }}</span>
        <span class="file-browser-list-view__date-hover-absolute">{{ props.row.modifiedDate.absolute }}</span>
      </span>
      <span
        v-else
        data-file-drag-content
        class="file-browser-list-view__date-hover"
        :data-age="props.row.modifiedDate.ageBand || undefined"
        :title="props.row.modifiedDate.absolute"
      >{{ props.row.modifiedDate.primary }}</span>
    </template>
    <template v-else-if="props.columnId === 'created'">
      <span
        v-if="props.row.createdDate.showHoverSwap"
        data-file-drag-content
        class="file-browser-list-view__date-hover file-browser-list-view__date-hover--relative"
      >
        <span class="file-browser-list-view__date-hover-primary">{{ props.row.createdDate.primary }}</span>
        <span class="file-browser-list-view__date-hover-absolute">{{ props.row.createdDate.absolute }}</span>
      </span>
      <span
        v-else
        data-file-drag-content
        class="file-browser-list-view__date-hover"
      >{{ props.row.createdDate.primary }}</span>
    </template>
    <template v-else-if="props.columnId === 'tags'">
      <ItemTagsField
        :tags="props.availableTags"
        :selected-tag-ids="props.row.selectedTagIds"
        :is-selector-mounted="props.row.isTagSelectorMounted"
        :tag-summary="props.row.tagSummary"
        @open="emit('openTagSelector', props.row.entry.path)"
        @open-change="open => emit('tagsOpenChange', props.row.entry.path, open)"
        @toggle-tag="tagId => emit('toggleTag', props.row.entry, tagId)"
        @create-tag="name => emit('createTag', props.row.entry, name)"
        @rename-tag="(tagId, name) => emit('renameTag', tagId, name)"
        @update-tag-color="(tagId, color) => emit('updateTagColor', tagId, color)"
        @reorder-tags="nextTags => emit('reorderTags', nextTags)"
      />
    </template>
    <template v-else-if="props.columnId === 'kind'">
      <span data-file-drag-content>{{ props.row.kindLabel }}</span>
    </template>
    <template v-else-if="props.columnId === 'links'">
      <Skeleton
        v-if="props.row.isLinkSkeletonVisible"
        data-file-drag-content
        class="file-browser-list-view__metadata-skeleton"
      />
      <span
        v-else
        data-file-drag-content
        class="file-browser-list-view__column-value"
      >{{ props.row.linksDisplay }}</span>
    </template>
    <template v-else-if="props.columnId === 'linkStatus'">
      <Skeleton
        v-if="props.row.isLinkSkeletonVisible"
        data-file-drag-content
        class="file-browser-list-view__metadata-skeleton"
      />
      <span
        v-else
        data-file-drag-content
        class="file-browser-list-view__column-value"
      >{{ props.row.linkStatusLabel }}</span>
    </template>
  </span>
</template>

<style scoped>
.file-browser-md5-copy {
  overflow: hidden;
  max-width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: hsl(var(--primary));
  cursor: copy;
  font: inherit;
  font-family: monospace;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-browser-md5-copy:hover {
  text-decoration: underline;
}

[data-age] {
  border-inline-start: 4px solid var(--age-color);
  padding-inline-start: 4px;
}

[data-age="recent"] { --age-color: #22c55e; }

[data-age="week"] { --age-color: #eab308; }

[data-age="older"] { --age-color: #94a3b8; }
</style>
