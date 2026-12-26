<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script setup lang="ts">
import { computed, ref } from 'vue';
import { XIcon } from '@lucide/vue';
import { useI18n } from 'vue-i18n';
import { Button } from '@/components/ui/button';
import { useCopyMoveJobsStore } from '@/stores/runtime/copy-move-jobs';
import { useDirSizesStore } from '@/stores/runtime/dir-sizes';
import { createCopyUndo, createMoveUndo } from '@/composables/file-operation-undo';
import { recordMovedPaths } from '@/composables/record-moved-paths';
import { getParentPath } from '@/utils/file-operation-paths';
import type { DirEntry } from '@/types/dir-entry';
import { canTransferShelfItem, isShelfPath, shelfItemCompleted, useFileShelfStore } from './file-shelf';

const props = defineProps<{
  selection: DirEntry[];
  destination?: string;
}>();
const emit = defineEmits<{ refresh: [paths: string[]] }>();
const { locale, t } = useI18n();
const shelf = useFileShelfStore();
const jobs = useCopyMoveJobsStore();
const sizes = useDirSizesStore();
const isOpen = defineModel<boolean>('open', { default: false });
const status = ref('');
const text = computed(() => locale.value === 'ch' || locale.value.startsWith('zh')
  ? {
      title: '临时文件篮',
      add: '加入所选',
      clear: '清空引用',
      copy: '复制到当前目录',
      move: '移动到当前目录',
      empty: '在任意目录选中文件后加入。这里只记录路径，不移动或删除文件。',
      target: '目标目录',
      invalid: '请选择实际文件夹',
      hint: '按当前路径操作；同名项目跳过，失败引用保留。',
      completed: '已完成',
      retained: '未完成的引用已保留',
      remove: '移除引用',
      close: '关闭文件篮',
      moving: '操作中…',
    }
  : {
      title: 'File shelf',
      add: 'Add selection',
      clear: 'Clear references',
      copy: 'Copy here',
      move: 'Move here',
      empty: 'Select files anywhere and add them. The shelf records paths only, without moving or deleting files.',
      target: 'Destination',
      invalid: 'Choose a real folder',
      hint: 'Uses current paths. Conflicts are skipped, unfinished references remain.',
      completed: 'Completed',
      retained: 'Unfinished references retained',
      remove: 'Remove reference',
      close: 'Close shelf',
      moving: 'Working…',
    });
const ready = computed(() => Boolean(props.destination && isShelfPath(props.destination) && shelf.items.length && !shelf.busy));

async function transfer(kind: 'copy' | 'move') {
  const destination = props.destination;
  if (!destination || !ready.value) return;
  shelf.busy = true;
  status.value = text.value.moving;
  const changed = new Set<string>([destination]);
  let completed = 0;

  try {
    // Do not infer success from an aggregate count; a partially copied folder must stay.
    for (const item of [...shelf.items]) {
      if (!canTransferShelfItem(item, destination)) continue;

      try {
        const result = await jobs.startJob(kind, [item.path], destination, 'skip', undefined, {
          label: t(kind === 'copy' ? 'notifications.copyingItems' : 'notifications.movingItems'),
          displayPath: destination,
          getUndo: kind === 'copy' ? createCopyUndo : createMoveUndo,
        });

        if (shelfItemCompleted(item, kind, result)) {
          shelf.remove(item.path);
          completed++;
        }

        if (kind === 'move') {
          changed.add(getParentPath(item.path));
          if (result.moved_paths?.length) await recordMovedPaths(result.moved_paths);
        }

        await sizes.refreshSizesAfterCopyMove([item], destination, [destination]);
        if (result.cancelled) break;
      }
      catch {
        // Keep the affected and remaining references available for review.
        break;
      }
    }
  }
  finally {
    shelf.busy = false;
    status.value = `${text.value.completed}: ${completed}. ${text.value.retained}: ${shelf.items.length}`;
    emit('refresh', [...changed]);
  }
}
</script>

<template>
  <aside
    v-if="isOpen"
    class="personal-file-shelf"
    :aria-label="text.title"
  >
    <header class="personal-file-shelf__header">
      <strong>{{ text.title }} ({{ shelf.items.length }})</strong>
      <Button
        variant="ghost"
        size="icon"
        :title="text.close"
        :aria-label="text.close"
        @click="isOpen = false"
      >
        <XIcon :size="16" />
      </Button>
    </header>
    <div class="personal-file-shelf__actions">
      <Button
        size="sm"
        :disabled="shelf.busy || selection.length === 0"
        @click="shelf.add(selection)"
      >
        {{ text.add }}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        :disabled="shelf.busy || shelf.items.length === 0"
        @click="shelf.clear()"
      >
        {{ text.clear }}
      </Button>
    </div>
    <p v-if="shelf.items.length === 0">
      {{ text.empty }}
    </p>
    <ul
      v-else
      class="personal-file-shelf__items"
    >
      <li
        v-for="item in shelf.items"
        :key="item.path"
        class="personal-file-shelf__item"
      >
        <div
          class="personal-file-shelf__path"
          :title="item.path"
        >
          <strong>{{ item.name }}</strong><small>{{ item.path }}</small>
        </div>
        <Button
          variant="ghost"
          size="icon"
          :title="text.remove"
          :aria-label="text.remove"
          :disabled="shelf.busy"
          @click="shelf.remove(item.path)"
        >
          <XIcon :size="14" />
        </Button>
      </li>
    </ul>
    <small>{{ text.target }}: {{ destination && isShelfPath(destination) ? destination : text.invalid }}</small>
    <small>{{ text.hint }}</small>
    <div class="personal-file-shelf__actions">
      <Button
        size="sm"
        :disabled="!ready"
        @click="transfer('copy')"
      >
        {{ text.copy }}
      </Button>
      <Button
        variant="outline"
        size="sm"
        :disabled="!ready"
        @click="transfer('move')"
      >
        {{ text.move }}
      </Button>
    </div>
    <p
      v-if="status"
      aria-live="polite"
    >
      {{ status }}
    </p>
  </aside>
</template>

<style scoped>
.personal-file-shelf {
  position: fixed;
  z-index: 30;
  top: calc(var(--window-toolbar-height) + var(--personal-v22-navigation-row-height, 46px) + 3px);
  right: 8px;
  bottom: 8px;
  display: flex;
  width: min(340px, calc(100vw - 16px));
  flex-direction: column;
  padding: 12px;
  border: 1px solid hsl(var(--border));
  border-radius: var(--radius);
  background: hsl(var(--background));
  box-shadow: 0 8px 32px #00000033;
  color: hsl(var(--foreground));
  gap: 10px;
}

.personal-file-shelf__header,
.personal-file-shelf__actions,
.personal-file-shelf__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.personal-file-shelf__items {
  display: flex;
  overflow: auto;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  padding: 0;
  gap: 4px;
  list-style: none;
}

.personal-file-shelf__item {
  min-width: 0;
  padding: 6px;
  border-radius: var(--radius);
  background: hsl(var(--secondary));
}

.personal-file-shelf__path {
  display: flex;
  overflow: hidden;
  min-width: 0;
  flex: 1;
  flex-direction: column;
}

.personal-file-shelf__path > * {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.personal-file-shelf small {
  overflow-wrap: anywhere;
}
</style>
