<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { DirEntry } from '@/types/dir-entry';
import { canUseFolderSizeAction, useDirSizesStore } from '@/stores/runtime/dir-sizes';
import { DIR_SIZE_HINT_MESSAGE_KEYS, getSettledDirSizeDisplay } from '@/utils/dir-size-display';
import { formatBytes } from './utils';

const props = defineProps<{ entry: DirEntry }>();
const { t, locale } = useI18n();
const sizes = useDirSizesStore();
const zh = computed(() => locale.value === 'ch' || locale.value.startsWith('zh'));
const allowed = computed(() => canUseFolderSizeAction(props.entry));
const info = computed(() => sizes.getSize(props.entry.path));
const settled = computed(() => getSettledDirSizeDisplay(info.value));
const running = computed(() => sizes.manualSinglePath === props.entry.path || sizes.manualBatch?.currentPath === props.entry.path);
const loading = computed(() => sizes.isLoading(props.entry.path));
const stale = computed(() => sizes.isFolderSizeStale(props.entry));
const state = computed(() => {
  if (running.value || loading.value) return 'loading';
  if (stale.value) return 'stale';
  if (info.value?.status === 'Complete' && (info.value.skippedCount ?? 0) > 0) return 'partial';
  return info.value?.status?.toLowerCase() ?? 'unknown';
});
const display = computed(() => {
  if (running.value || loading.value) {
    return info.value?.size ? formatBytes(info.value.size) : (zh.value ? '计算中…' : 'Calculating…');
  }

  if (stale.value) return zh.value ? '重新计算' : 'Recalculate';
  if (settled.value?.text && settled.value.text !== '—') return settled.value.text;
  if (state.value === 'error') return zh.value ? '失败，重试' : 'Retry';
  return zh.value ? '计算' : 'Calculate';
});
const tooltip = computed(() => {
  if (running.value) return zh.value ? '取消文件夹大小计算' : 'Cancel folder size calculation';
  if (loading.value) return zh.value ? '正在计算文件夹大小' : 'Calculating folder size';
  if (stale.value) return zh.value ? '文件夹可能已变化，点击重新计算' : 'Folder changed; click to recalculate';
  if (settled.value?.hint) return t(DIR_SIZE_HINT_MESSAGE_KEYS[settled.value.hint]);
  return zh.value ? '点击计算文件夹大小' : 'Calculate folder size';
});

async function activate() {
  if (running.value) await sizes.cancelFolderSize(props.entry);
  else if (allowed.value && !loading.value) await sizes.calculateFolderSize(props.entry);
}
</script>

<template>
  <span
    v-if="allowed && state === 'complete'"
    data-file-drag-content
    data-folder-size-state="complete"
    :data-folder-size-path="entry.path"
    :data-folder-size-bytes="info?.size"
    :title="settled?.hint ? t(DIR_SIZE_HINT_MESSAGE_KEYS[settled.hint]) : undefined"
  >{{ display }}</span>
  <button
    v-else-if="allowed"
    type="button"
    class="file-browser-folder-size-action"
    data-e2e-action="folder-size-calculate"
    :data-folder-size-state="state"
    :data-folder-size-path="entry.path"
    :title="tooltip"
    :aria-label="tooltip"
    :disabled="!running && (sizes.manualBusy || loading)"
    @pointerdown.stop
    @mousedown.stop
    @mouseup.stop
    @click.stop="activate"
    @dblclick.stop
    @keydown.stop
  >
    {{ display }}
  </button>
</template>

<style scoped>
.file-browser-folder-size-action {
  overflow: hidden;
  max-width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: hsl(var(--primary));
  cursor: pointer;
  font: inherit;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-browser-folder-size-action[data-folder-size-state="complete"] {
  color: inherit;
}

.file-browser-folder-size-action:disabled {
  cursor: default;
  opacity: 0.7;
}
</style>
