<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { useScrollRestoration } from '@/composables/use-scroll-restoration';
import { getScrollRestorationKey, useScrollRestorationStore } from '@/stores/runtime/scroll-restoration';
import { useSettingsStore } from '@/stores/runtime/settings';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { resetSettingsItemStaggerIndex } from '@/utils/settings-item-stagger';
import { ChevronRightIcon, SearchIcon } from '@lucide/vue';

const settingsStore = useSettingsStore();
const scrollStore = useScrollRestorationStore();
const { t } = useI18n();
const scrollContainerRef = ref<HTMLElement | null>(null);
const scrollStateKey = computed(() => getScrollRestorationKey(
  'settings',
  scrollStore.getResetVersion('settings'),
  settingsStore.search ? 'search' : settingsStore.currentTab,
  'panel',
));
useScrollRestoration({
  stateKey: scrollStateKey,
  scrollContainerRef,
});
const currentTabLabel = computed(() => settingsStore.tabs.find(tab => tab.name === settingsStore.currentTab)?.label ?? '');
const categorySections = computed(() => settingsStore.getSectionsForCategory(settingsStore.currentTab));

function nextFrame(): Promise<void> {
  return new Promise(resolve => requestAnimationFrame(() => resolve()));
}

watch(() => [settingsStore.currentTab, !!settingsStore.search], resetSettingsItemStaggerIndex, { flush: 'pre' });
watch(() => settingsStore.searchTarget, async (target) => {
  if (!target) return;
  await nextTick();
  // Allow scroll restoration to finish before focusing the newly requested card.
  await nextFrame();
  await nextFrame();
  if (settingsStore.searchTarget?.sequence !== target.sequence) return;
  const card = Array.from(scrollContainerRef.value?.querySelectorAll<HTMLElement>('[data-settings-section]') ?? [])
    .find(element => element.dataset.settingsSection === target.section);
  if (!card) return;
  let focusTarget = card;

  if (target.detailKey) {
    const detailKey = /^settings\.personalFiles\.view(Detailed|List|Cards|Grid|Photos|Columns)$/.test(target.detailKey)
      ? 'settings.personalFiles.defaultLayout'
      : target.detailKey;
    const label = t(detailKey).trim();
    const candidates = Array.from(card.querySelectorAll<HTMLElement>('label, button, input, select, [aria-label], [data-settings-search-key]'))
      .filter(element => element.getClientRects().length);
    const candidate = candidates.find(element => element.dataset.settingsSearchKey === detailKey)
      ?? candidates.find(element => element.getAttribute('aria-label') === label)
      ?? candidates.find(element => element.textContent?.trim() === label);
    if (candidate) focusTarget = candidate;
  }

  focusTarget.scrollIntoView({
    block: 'center',
    inline: 'nearest',
    behavior: 'instant',
  });
  if (focusTarget !== card && focusTarget.tabIndex >= 0) focusTarget.focus({ preventScroll: true });
  if (!card.contains(document.activeElement)) card.focus({ preventScroll: true });
}, { flush: 'post' });
</script>

<template>
  <section class="settings-view">
    <header class="settings-view__header">
      <h2 class="settings-view__title">
        {{ settingsStore.search ? t('globalSearch.searchResults') : currentTabLabel }}
      </h2>
      <button
        v-if="settingsStore.shortcutTargetQuery && !settingsStore.search"
        class="settings-view__clear-filter"
        type="button"
        @click="settingsStore.clearSearch"
      >
        {{ t('globalSearch.clearSearchField') }}: {{ settingsStore.shortcutTargetQuery }}
      </button>
      <p
        v-if="settingsStore.search"
        class="settings-view__search-info"
        role="status"
      >
        {{ t('settings.personalSearch.resultCount', { count: settingsStore.searchResults.length }) }}
      </p>
    </header>

    <div
      ref="scrollContainerRef"
      class="settings-view__content"
    >
      <template v-if="!settingsStore.search">
        <div
          v-for="section in categorySections"
          :key="section.key"
          :data-settings-section="section.key"
          :class="['settings-view__section', { 'settings-view__section--target': settingsStore.searchTarget?.section === section.key }]"
          :aria-label="t(section.titleKey)"
          tabindex="-1"
        >
          <component :is="section.component" />
        </div>
      </template>

      <div
        v-else
        id="settings-search-results"
        role="listbox"
        :aria-label="t('globalSearch.searchResults')"
        class="settings-view__results"
      >
        <p
          v-if="!settingsStore.searchResults.length && settingsStore.isInitialized"
          class="settings-view__empty"
          data-e2e-root="settings-search-empty"
        >
          {{ t('settings.personalSearch.empty') }}
        </p>
        <button
          v-for="(result, index) in settingsStore.searchResults"
          :id="'settings-result-' + index"
          :key="result.section.key"
          type="button"
          role="option"
          :aria-selected="settingsStore.selectedResultIndex === index"
          :data-settings-result="result.section.key"
          class="settings-view__result"
          @click="settingsStore.activateSearchResult(result)"
          @mouseenter="settingsStore.selectedResultIndex = index"
        >
          <SearchIcon :size="16" />
          <span class="settings-view__result-text">
            <strong>{{ result.detailKey ? t(result.detailKey) : t(result.section.titleKey) }}</strong>
            <small>{{ settingsStore.tabs.find(tab => tab.name === result.section.category)?.label }} · {{ t(result.section.titleKey) }}</small>
          </span>
          <ChevronRightIcon :size="16" />
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.settings-view {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  gap: 10px;
}

.settings-view__header {
  padding-bottom: 10px;
  border-bottom: 1px solid hsl(var(--border));
}

.settings-view__title {
  margin: 0;
  color: hsl(var(--foreground));
  font-size: 1.35rem;
  font-weight: 600;
}

.settings-view__clear-filter {
  padding: 5px 8px;
  border: 1px solid hsl(var(--border));
  border-radius: var(--radius);
  margin-top: 5px;
  background: hsl(var(--secondary));
  color: inherit;
  cursor: pointer;
  font: inherit;
  font-size: 0.79rem;
}

.settings-view__search-info {
  margin: 3px 0 0;
  color: hsl(var(--muted-foreground));
  font-size: 0.825rem;
}

.settings-view__content,
.settings-view__results {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  padding: 2px 4px 12px;
  gap: 8px;
  overflow-y: auto;
}

.settings-view__section {
  flex-shrink: 0;
  border-radius: var(--radius);
  outline: none;
  scroll-margin: 12px;
}

.settings-view__section--target,
.settings-view__section:focus-visible {
  outline: 2px solid hsl(var(--ring));
  outline-offset: 1px;
}

/* A specific search result must be usable when focus arrives, rather than
   remaining invisible for its category position's stagger delay. Ordinary
   navigation and non-target cards retain their configured entrance motion. */

.settings-view__section--target :deep(.animate-stagger-slide-up) {
  animation: none;
  opacity: 1;
  transform: none;
}

.settings-view__result {
  display: flex;
  min-height: 52px;
  flex-shrink: 0;
  align-items: center;
  padding: 8px 12px;
  border: 1px solid hsl(var(--border));
  border-radius: var(--radius);
  background: hsl(var(--card));
  color: hsl(var(--foreground));
  cursor: pointer;
  font: inherit;
  gap: 10px;
  text-align: start;
}

.settings-view__result[aria-selected="true"],
.settings-view__result:focus-visible {
  border-color: hsl(var(--primary));
  background: hsl(var(--secondary));
}

.settings-view__result-text {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  overflow-wrap: anywhere;
}

.settings-view__result-text small,
.settings-view__empty {
  color: hsl(var(--muted-foreground));
  font-size: 0.82rem;
}
</style>
