<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import { useSettingsStore } from '@/stores/runtime/settings';
import { useShortcutsStore } from '@/stores/runtime/shortcuts';
import { useI18n } from 'vue-i18n';
import { SearchIcon, XIcon } from '@lucide/vue';

const settingsStore = useSettingsStore();
const shortcutsStore = useShortcutsStore();
const { t } = useI18n();
const searchInputRef = ref<HTMLInputElement | null>(null);

function focusSearch() {
  searchInputRef.value?.focus();
  searchInputRef.value?.select();
}

function clearSearch() {
  settingsStore.clearSearch();
  searchInputRef.value?.focus();
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) return;
  const results = settingsStore.searchResults;

  if (event.key === 'Escape' && settingsStore.search) {
    event.preventDefault();
    clearSearch();
  }
  else if (event.key === 'Enter' && results.length) {
    event.preventDefault();
    settingsStore.activateSearchResult(results[settingsStore.selectedResultIndex] ?? results[0]);
  }
  else if (['ArrowDown', 'ArrowUp'].includes(event.key) && results.length) {
    event.preventDefault();
    const direction = event.key === 'ArrowDown' ? 1 : -1;
    settingsStore.selectedResultIndex = (settingsStore.selectedResultIndex + direction + results.length) % results.length;
    document.getElementById('settings-result-' + settingsStore.selectedResultIndex)?.scrollIntoView({ block: 'nearest' });
  }
}

watch(() => settingsStore.search, () => {
  settingsStore.selectedResultIndex = 0;
});
onMounted(() => shortcutsStore.registerHandler('toggleSettingsSearch', focusSearch));
onBeforeUnmount(() => shortcutsStore.unregisterHandler('toggleSettingsSearch'));
</script>

<template>
  <div class="settings-search">
    <SearchIcon
      :size="18"
      class="settings-search__icon"
      aria-hidden="true"
    />
    <input
      ref="searchInputRef"
      v-model="settingsStore.search"
      data-e2e-action="settings-search"
      type="search"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="!!settingsStore.search"
      aria-controls="settings-search-results"
      :aria-activedescendant="settingsStore.searchResults.length ? 'settings-result-' + settingsStore.selectedResultIndex : undefined"
      :placeholder="t('settings.personalSearch.placeholder')"
      :aria-label="t('settings.searchSettings')"
      class="settings-search__input"
      @keydown.stop="onKeydown"
    >
    <button
      v-if="settingsStore.search"
      type="button"
      class="settings-search__clear"
      :aria-label="t('globalSearch.clearSearchField')"
      @click="clearSearch"
    >
      <XIcon :size="16" />
    </button>
    <kbd v-else>{{ shortcutsStore.getShortcutLabel('toggleSettingsSearch') }}</kbd>
  </div>
</template>

<style scoped>
.settings-search {
  display: flex;
  width: 100%;
  max-width: 36rem;
  min-height: 36px;
  align-items: center;
  padding: 0 10px;
  border: 1px solid hsl(var(--border));
  border-radius: var(--radius);
  background-color: hsl(var(--card));
  gap: 8px;
}

.settings-search:focus-within {
  border-color: hsl(var(--ring));
  box-shadow: 0 0 0 2px hsl(var(--ring) / 20%);
}

.settings-search__icon {
  flex: none;
  color: hsl(var(--muted-foreground));
}

.settings-search__input {
  width: 100%;
  min-width: 0;
  padding: 8px 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  outline: 0;
}

.settings-search__input::-webkit-search-cancel-button {
  display: none;
}

.settings-search__clear {
  display: grid;
  padding: 4px;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  color: inherit;
  cursor: pointer;
  place-items: center;
}

.settings-search kbd {
  flex: none;
  color: hsl(var(--muted-foreground));
  font-size: 0.72rem;
}
</style>
