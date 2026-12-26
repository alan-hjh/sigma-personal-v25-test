<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue';
import { useRoute } from 'vue-router';
import { getCurrentWindow } from '@tauri-apps/api/window';
import Spacer from './spacer.vue';
import WindowActions from './window-actions.vue';
import TabBar from '@/modules/tab-bar/tab-bar.vue';
import { GlobalSearchToolbarButton } from '@/modules/global-search';
import { LanShareReplaceDialog } from '@/modules/lan-share';
import CommandPaletteToolbarButton from '@/modules/extensions/components/command-palette-toolbar-button.vue';
import { ProgressiveBlur, type ProgressiveBlurLayer } from '@/components/ui/progressive-blur';
import { clearDocumentTextSelection } from '@/utils/document-selection';
import { useAppWindowStore } from '@/stores/runtime/app-window';
import { toggleMainWindowMaximized } from '@/utils/window-fullscreen';
import { isBlankWindowToolbarTarget } from './window-toolbar-drag-policy';

interface ToolbarDragSession {
  pointerId: number;
  startClientX: number;
  startClientY: number;
}

const WINDOW_DRAG_MOVE_THRESHOLD_PX = 8;
const WINDOW_DRAG_CLICK_SUPPRESSION_MS = 300;

const route = useRoute();
const appWindow = getCurrentWindow();
const appWindowStore = useAppWindowStore();
let toolbarDragSession: ToolbarDragSession | null = null;
let shouldSuppressNextToolbarClick = false;
let toolbarClickSuppressionTimeout: number | undefined;

const isNavigator = computed(() => route.name === 'navigator');

const isBlurred = computed(() => {
  return route.name === 'extensions';
});

const shouldShowGlobalSearchButton = computed(() => {
  return route.name === 'home';
});

const toolbarProgressiveBlurLayers: ProgressiveBlurLayer[] = [
  {
    amount: '2px',
    start: '0%',
    end: '45%',
  },
  {
    amount: '4px',
    start: '15%',
    end: '60%',
  },
  {
    amount: '8px',
    start: '30%',
    end: '75%',
  },
  {
    amount: '16px',
    start: '45%',
    end: '100%',
  },
];

function clearToolbarClickSuppression() {
  shouldSuppressNextToolbarClick = false;

  if (toolbarClickSuppressionTimeout === undefined) {
    return;
  }

  window.clearTimeout(toolbarClickSuppressionTimeout);
  toolbarClickSuppressionTimeout = undefined;
}

function suppressNextToolbarClick() {
  clearToolbarClickSuppression();
  shouldSuppressNextToolbarClick = true;
  toolbarClickSuppressionTimeout = window.setTimeout(
    clearToolbarClickSuppression,
    WINDOW_DRAG_CLICK_SUPPRESSION_MS,
  );
}

function startToolbarDragTracking() {
  window.addEventListener('pointermove', handleToolbarPointerMove, true);
  window.addEventListener('pointerup', handleToolbarPointerEnd, true);
  window.addEventListener('pointercancel', handleToolbarPointerEnd, true);
}

function stopToolbarDragTracking() {
  window.removeEventListener('pointermove', handleToolbarPointerMove, true);
  window.removeEventListener('pointerup', handleToolbarPointerEnd, true);
  window.removeEventListener('pointercancel', handleToolbarPointerEnd, true);
}

function finishToolbarDragSession() {
  if (!toolbarDragSession) {
    return;
  }

  stopToolbarDragTracking();
  toolbarDragSession = null;
}

function shouldSkipToolbarWindowDrag(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary || event.pointerType !== 'mouse') {
    return true;
  }

  if (appWindowStore.isMainWindowFullscreen) {
    return true;
  }

  return !isBlankWindowToolbarTarget(event.target);
}

function handleToolbarPointerDown(event: PointerEvent) {
  if (shouldSkipToolbarWindowDrag(event)) {
    return;
  }

  clearDocumentTextSelection();
  finishToolbarDragSession();

  toolbarDragSession = {
    pointerId: event.pointerId,
    startClientX: event.clientX,
    startClientY: event.clientY,
  };

  startToolbarDragTracking();
}

function handleToolbarPointerMove(event: PointerEvent) {
  if (!toolbarDragSession || event.pointerId !== toolbarDragSession.pointerId) {
    return;
  }

  const pointerMoveX = event.clientX - toolbarDragSession.startClientX;
  const pointerMoveY = event.clientY - toolbarDragSession.startClientY;
  const pointerMoveDistanceSquared = pointerMoveX * pointerMoveX + pointerMoveY * pointerMoveY;

  if (pointerMoveDistanceSquared < WINDOW_DRAG_MOVE_THRESHOLD_PX ** 2) {
    return;
  }

  finishToolbarDragSession();
  suppressNextToolbarClick();
  appWindow.startDragging().catch((error: unknown) => {
    console.error('Failed to start window drag:', error);
  });
}

function handleToolbarPointerEnd(event: PointerEvent) {
  if (!toolbarDragSession || event.pointerId !== toolbarDragSession.pointerId) {
    return;
  }

  finishToolbarDragSession();
}

function handleToolbarDoubleClick(event: MouseEvent) {
  if (event.button !== 0 || shouldSuppressNextToolbarClick || !isBlankWindowToolbarTarget(event.target)) return;
  finishToolbarDragSession();
  void toggleMainWindowMaximized().catch((error: unknown) => console.error('Failed to toggle window maximize:', error));
}

function handleToolbarClick(event: MouseEvent) {
  if (!shouldSuppressNextToolbarClick) {
    return;
  }

  if (isBlankWindowToolbarTarget(event.target)) {
    event.preventDefault();
    event.stopPropagation();
  }

  clearToolbarClickSuppression();
}

onBeforeUnmount(() => {
  finishToolbarDragSession();
  clearToolbarClickSuppression();
});
</script>

<template>
  <div
    class="window-toolbar"
    :class="{
      'window-toolbar--blurred': isBlurred,
      'personal-v22-titlebar': isNavigator,
      'window-toolbar--fullscreen': appWindowStore.isMainWindowFullscreen
    }"
  >
    <ProgressiveBlur
      v-if="isBlurred"
      class="window-toolbar-progressive-blur"
      :layers="toolbarProgressiveBlurLayers"
    />
    <div
      class="window-toolbar-action-layer"
      @click.capture="handleToolbarClick"
      @pointerdown.capture="handleToolbarPointerDown"
      @dblclick.capture="handleToolbarDoubleClick"
    >
      <LanShareReplaceDialog />
      <div
        v-show="!isNavigator"
        class="window-toolbar-leading-teleport-target"
      />
      <CommandPaletteToolbarButton v-if="!isNavigator" />
      <div
        v-show="!isNavigator"
        class="window-toolbar-extension-embed-teleport-target"
      />
      <div class="window-toolbar-primary-teleport-target">
        <!-- The titlebar owns navigator tabs; no page-scoped Teleport can
             lose its destination during startup or route replacement. -->
        <TabBar v-if="isNavigator" />
      </div>
      <Spacer class="window-toolbar-spacer" />
      <div
        v-show="!isNavigator"
        class="window-toolbar-secondary-teleport-target"
      />
      <div
        v-if="!isNavigator"
        class="window-toolbar-tertiary"
      >
        <GlobalSearchToolbarButton v-if="shouldShowGlobalSearchButton" />
      </div>
      <WindowActions />
    </div>
  </div>
</template>

<style scoped>
.window-toolbar-leading-teleport-target {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  align-self: stretch;
}

.window-toolbar-leading-teleport-target:empty {
  display: none;
}

.window-toolbar-extension-embed-teleport-target {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 12px;
}

.window-toolbar-extension-embed-teleport-target:empty {
  display: none;
}

.window-toolbar-primary-teleport-target {
  display: flex;
  max-width: 50%;
}

@media (width <= 1024px) {
  .window-toolbar-primary-teleport-target {
    display: flex;
    max-width: 30%;
  }
}

.window-toolbar-secondary-teleport-target {
  display: flex;
  min-width: 0;
  max-width: 50%;
  align-items: center;
  align-self: stretch;
  justify-content: flex-end;
  gap: 4px;
}

.window-toolbar-secondary-teleport-target :deep(> *) {
  align-self: stretch;
}

.window-toolbar-tertiary {
  display: flex;
  gap: 4px;
}

.window-toolbar {
  position: relative;
  z-index: 10;
  display: flex;
  height: var(--window-toolbar-height);
  align-items: center;
  justify-content: space-between;
  background-color: transparent;
}

.window-toolbar--blurred {
  background-color: hsl(var(--background-3) / 20%);
}

.window-toolbar-progressive-blur {
  z-index: 1;
  top: 0;
  height: calc(var(--window-toolbar-height) + 48px);
  inset-inline: 0;
}

.window-toolbar-action-layer > .window-toolbar-spacer {
  z-index: 4;
  min-width: 24px;
  -webkit-app-region: no-drag;
}

.window-toolbar-action-layer {
  position: absolute;
  top: 0;
  display: flex;
  width: 100%;
  height: 100%;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  -webkit-app-region: no-drag;
  gap: 8px;
  inset-inline-start: 0;
  padding-inline-start: 4px;
}

.window-toolbar-action-layer :deep(*) {
  -webkit-app-region: no-drag;
}

.window-toolbar-action-layer > * {
  z-index: 6;
}

.personal-v22-titlebar .window-toolbar-primary-teleport-target {
  min-width: 0;
  max-width: none;
  flex: 0 1 auto;
}

.personal-v22-titlebar :deep(.window-actions) {
  flex: 0 0 auto;
}

.window-toolbar--fullscreen .window-toolbar-action-layer > .window-toolbar-spacer,
.window-toolbar--fullscreen .window-toolbar-action-layer {
  -webkit-app-region: no-drag;
}
</style>
