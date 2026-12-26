<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { useFileBrowserListColumns } from './composables/use-file-browser-list-columns';
import type { FileBrowserListColumnId } from './utils/file-browser-list-columns';
import { useTextDirection } from '@/composables/use-text-direction';

const props = withDefaults(defineProps<{
  columnId: FileBrowserListColumnId;
  showResizeHandle?: boolean;
}>(), {
  showResizeHandle: true,
});

const {
  activeResizeColumnId,
  beginColumnResize,
  updateColumnResize,
  finishColumnResize,
  cancelColumnResize,
  fitColumnWidth,
} = useFileBrowserListColumns();
const { isRtl } = useTextDirection();
const { t } = useI18n();
let cleanupResize: (() => void) | null = null;
onBeforeUnmount(() => cleanupResize?.());
const resizeDeltaMultiplier = computed(() => isRtl.value ? -1 : 1);

function handleResizePointerDown(event: PointerEvent) {
  if (event.button !== 0) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();

  const cellElement = (event.currentTarget as HTMLElement).closest('.file-browser-list-view__header-cell');

  if (!cellElement) {
    return;
  }

  const handleElement = event.currentTarget as HTMLElement;
  const definitionStartWidth = cellElement.getBoundingClientRect().width;
  const pointerStartX = event.clientX;
  const pointerId = event.pointerId;

  beginColumnResize(props.columnId, definitionStartWidth);

  function handlePointerMove(moveEvent: PointerEvent) {
    if (moveEvent.pointerId !== pointerId) {
      return;
    }

    const delta = (moveEvent.clientX - pointerStartX) * resizeDeltaMultiplier.value;
    updateColumnResize(props.columnId, definitionStartWidth + delta);
  }

  async function handlePointerEnd(endEvent: PointerEvent) {
    if (endEvent.pointerId !== pointerId) {
      return;
    }

    cleanupListeners();

    if (endEvent.type !== 'pointerup') {
      cancelColumnResize();
      return;
    }

    await finishColumnResize(props.columnId);
  }

  function cleanupListeners() {
    cleanupResize = null;
    handleElement.removeEventListener('pointermove', handlePointerMove);
    handleElement.removeEventListener('pointerup', handlePointerEnd);
    handleElement.removeEventListener('pointercancel', handlePointerEnd);
    handleElement.removeEventListener('lostpointercapture', handlePointerEnd);

    if (handleElement.hasPointerCapture(pointerId)) {
      handleElement.releasePointerCapture(pointerId);
    }
  }

  cleanupResize = () => {
    cleanupListeners();
    cancelColumnResize();
  };

  handleElement.setPointerCapture(pointerId);
  handleElement.addEventListener('pointermove', handlePointerMove);
  handleElement.addEventListener('pointerup', handlePointerEnd);
  handleElement.addEventListener('pointercancel', handlePointerEnd);
  handleElement.addEventListener('lostpointercapture', handlePointerEnd);
}
</script>

<template>
  <div
    class="file-browser-list-view__header-cell"
    :data-list-column-id="props.columnId"
  >
    <slot />
    <div
      v-if="props.showResizeHandle"
      class="file-browser-list-view__header-resize-handle"
      :class="{
        'file-browser-list-view__header-resize-handle--active': activeResizeColumnId === props.columnId,
      }"
      :title="t('fileBrowser.columnResize')"
      role="separator"
      aria-orientation="vertical"
      :aria-label="t('fileBrowser.columnResize')"
      tabindex="0"
      @pointerdown="handleResizePointerDown"
      @dblclick.stop.prevent="fitColumnWidth(props.columnId)"
      @keydown.enter.stop.prevent="fitColumnWidth(props.columnId)"
    />
  </div>
</template>

<style scoped>
.file-browser-list-view__header-cell {
  position: relative;
  display: flex;
  overflow: visible;
  min-width: 0;
  align-items: center;
}

.file-browser-list-view__header-resize-handle {
  position: absolute;
  z-index: 2;
  top: -2px;
  bottom: -2px;
  width: 12px;
  border-radius: 2px;
  cursor: col-resize;
  inset-inline-end: calc((var(--file-browser-list-column-gap) / -2) - 6px);
  opacity: 0.45;
  touch-action: none;
  transition: opacity 0.15s ease;
}

.file-browser-list-view__header-resize-handle--active {
  opacity: 1;
}

.file-browser-list-view__header-resize-handle::after {
  position: absolute;
  top: 18%;
  bottom: 18%;
  width: 2px;
  border-radius: 1px;
  background-color: hsl(var(--border));
  content: '';
  inset-inline-start: calc(50% - 1px);
  transition: background-color 0.15s ease;
}

.file-browser-list-view__header-resize-handle:focus-visible::after,
.file-browser-list-view__header-resize-handle:hover::after,
.file-browser-list-view__header-resize-handle--active::after {
  background-color: hsl(var(--primary));
}
</style>
