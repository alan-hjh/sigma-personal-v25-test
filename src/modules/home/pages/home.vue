<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from 'vue';
import { useDrives } from '@/modules/home/composables/use-drives';
import { markStartupPhase } from '@/utils/startup-profile';
import { useI18n } from 'vue-i18n';
import {
  DrivesSection,
  HomeBanner,
  UserDirectoriesSection,
} from '@/modules/home/components';
import { PageHomeLayout } from '@/layouts';
import { usePageDropZone } from '@/composables/use-page-drop-zone';
import { useFileDropOperation } from '@/composables/use-file-drop-operation';
import FileBrowserConflictDialog from '@/modules/navigator/components/file-browser/file-browser-conflict-dialog.vue';
import FileBrowserTopLevelConflictDialog from '@/modules/navigator/components/file-browser/file-browser-top-level-conflict-dialog.vue';
import { getStaggerSlideUpBinding } from '@/utils/stagger-animation';
import { useUserSettingsStore } from '@/stores/storage/user-settings';

const dropContainerRef = ref<HTMLElement | null>(null);
const { t, locale } = useI18n();

function label(en: string, zh: string): string {
  return locale.value === 'ch' || locale.value.startsWith('zh') ? zh : en;
}

const userSettingsStore = useUserSettingsStore();
const showHomeBanner = computed(() => userSettingsStore.userSettings.showHomeBanner);
const { hasSuccessfulFetch } = useDrives();
let homeDisposed = false;
onUnmounted(() => {
  homeDisposed = true;
});
watch(hasSuccessfulFetch, (loaded) => {
  if (!loaded) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!homeDisposed) markStartupPhase('home-ready');
  }));
}, { immediate: true });

async function toggleHomeStyle() {
  await userSettingsStore.set('showHomeBanner', !showHomeBanner.value);
}

const {
  conflictDialogState,
  handleConflictResolution,
  handleConflictCancel,
  topLevelNameConflictDialogState,
  handleTopLevelNameConflictRename,
  handleTopLevelNameConflictMerge,
  handleTopLevelNameConflictCancel,
  performDrop,
} = useFileDropOperation();

usePageDropZone({
  containerRef: dropContainerRef,
  onDrop: (sourcePaths, targetPath, operation) => {
    performDrop(sourcePaths, targetPath, operation);
  },
});
</script>

<template>
  <PageHomeLayout>
    <HomeBanner v-if="showHomeBanner" />

    <div
      ref="dropContainerRef"
      class="home-page__content"
      :class="{ 'home-page__content--without-banner': !showHomeBanner }"
    >
      <header class="home-page__header">
        <h1 class="home-page__title">
          {{ t('pages.home') }}
        </h1>
        <div class="home-page__styles">
          <span class="home-page__style-label">{{ label('Home style', '主页样式') }}</span>
          <button
            type="button"
            class="home-page__style-button"
            :aria-pressed="!showHomeBanner"
            @click="showHomeBanner && toggleHomeStyle()"
          >
            {{ label('Simple', '简洁') }}
          </button>
          <button
            type="button"
            class="home-page__style-button"
            :aria-pressed="showHomeBanner"
            @click="!showHomeBanner && toggleHomeStyle()"
          >
            {{ label('Decorative', '美观') }}
          </button>
        </div>
      </header>

      <UserDirectoriesSection v-bind="getStaggerSlideUpBinding(0, {initialDelayMs: 0, stepMs: 300})" />
      <DrivesSection v-bind="getStaggerSlideUpBinding(1, {initialDelayMs: 0, stepMs: 300})" />
    </div>

    <FileBrowserConflictDialog
      v-model:open="conflictDialogState.isOpen"
      :conflicts="conflictDialogState.conflicts"
      :operation-type="conflictDialogState.operationType"
      :is-checking-conflicts="conflictDialogState.isCheckingConflicts"
      @resolve="handleConflictResolution"
      @cancel="handleConflictCancel"
    />

    <FileBrowserTopLevelConflictDialog
      v-model:open="topLevelNameConflictDialogState.isOpen"
      :conflicts="topLevelNameConflictDialogState.conflicts"
      @rename="handleTopLevelNameConflictRename"
      @merge="handleTopLevelNameConflictMerge"
      @cancel="handleTopLevelNameConflictCancel"
    />
  </PageHomeLayout>
</template>

<style>
.home-page__content {
  display: flex;
  flex-direction: column;
  padding: 0 16px 24px;
  gap: 8px;
}

.home-page__content--without-banner {
  margin-top: 52px;
}

.home-page__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  gap: 8px;
}

.home-page__styles {
  display: flex;
  align-items: center;
  padding: 3px;
  border-radius: var(--radius-sm);
  background: hsl(var(--background-2));
  font-size: 0.75rem;
  gap: 4px;
}

.home-page__style-label {
  color: hsl(var(--muted-foreground));
  padding-inline: 6px;
}

.home-page__style-button {
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.home-page__style-button[aria-pressed='true'] {
  background: hsl(var(--foreground) / 8%);
  color: hsl(var(--primary));
  font-weight: 600;
}

.home-page__content--without-banner .user-directories-section__grid {
  gap: 4px 12px;
  grid-auto-rows: minmax(44px, auto);
  grid-template-columns: repeat(auto-fill, minmax(min(210px, 100%), 1fr));
}

.home-page__content--without-banner .drives-section__grid {
  gap: 8px 12px;
  grid-auto-rows: minmax(72px, auto);
  grid-template-columns: repeat(auto-fill, minmax(min(210px, 100%), 1fr));
}

.home-page__content--without-banner .drive-card {
  height: auto;
  min-height: 72px;
  flex: 1 0 auto;
  padding: 4px 8px;
  grid-template-columns: 48px minmax(0, 1fr) auto;
}

.home-page__content--without-banner .drives-section__grid .dir-entry-interactive {
  display: flex;
  min-width: 0;
}

.home-page__content--without-banner .drive-card--circular {
  grid-template-columns: 52px minmax(0, 1fr) auto;
}

.home-page__content--without-banner .drive-card__preview {
  width: 44px;
  height: auto;
  min-height: 44px;
}

.home-page__content--without-banner .user-directory-card {
  height: 100%;
  padding: 4px 8px;
}

.home-page__content--without-banner .user-directory-card__icon-container {
  width: 32px;
  height: 32px;
}

.home-page__title {
  color: hsl(var(--foreground));
  font-size: 2rem;
  font-weight: 600;
  letter-spacing: -0.025em;
}
</style>
