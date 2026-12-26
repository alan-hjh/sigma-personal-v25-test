<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import FileBrowserToolbarAddressBar from './file-browser-toolbar-address-bar.vue';
import FileBrowserToolbarNavButtons from './file-browser-toolbar-nav-buttons.vue';
import FileBrowserToolbarCreateButton from './file-browser-toolbar-create-button.vue';
import FileBrowserToolbarFilter from './file-browser-toolbar-filter.vue';
import FileBrowserPaneOptionsMenu from './file-browser-pane-options-menu.vue';
import { SearchIcon, HashIcon, XIcon } from '@lucide/vue';
import { computed } from 'vue';
import FileBrowserFilterDestination from './file-browser-filter-destination.vue';
import { useFileBrowserContext } from './composables/use-file-browser-context';
import { useFileMd5Store, canCalculateMd5 } from '@/stores/runtime/file-md5';
import { Button } from '@/components/ui/button';
import { useI18n } from 'vue-i18n';
import { useGlobalSearchStore } from '@/stores/runtime/global-search';
import { isVirtualDirectoryPath } from '@/utils/virtual-locations';

const { t } = useI18n();
const globalSearchStore = useGlobalSearchStore();
const ctx = useFileBrowserContext();
const md5Store = useFileMd5Store();
const canMd5 = computed(() => canCalculateMd5(ctx.selectedEntries.value));

function calculateMd5() {
  void md5Store.calculate(ctx.selectedEntries.value);
}

const props = withDefaults(defineProps<{
  pathInput: string;
  filterQuery: string;
  canGoBack: boolean;
  canGoForward: boolean;
  canGoUp: boolean;
  isLoading: boolean;
  isFilterOpen: boolean;
  focusFilterInput: boolean;
  folderPath?: string;
  isSplitView?: boolean;
  topNavigation?: boolean;
  activePath?: string;
}>(), {
  folderPath: '',
  isSplitView: false,
  topNavigation: false,
  activePath: '',
});

const navigationBlockedBySearch = computed(() => props.topNavigation && globalSearchStore.isOpen);

const emit = defineEmits<{
  (event: 'update:pathInput', value: string): void;
  (event: 'update:filterQuery', value: string): void;
  (event: 'update:isFilterOpen', value: boolean): void;
  (event: 'goBack'): void;
  (event: 'goForward'): void;
  (event: 'goUp'): void;
  (event: 'goHome'): void;
  (event: 'refresh'): void;
  (event: 'submitPath'): void;
  (event: 'navigateTo', path: string): void;
  (event: 'openFile', path: string): void;
  (event: 'openAddressEditor'): void;
  (event: 'createNewDirectory'): void;
  (event: 'createNewFile'): void;
  (event: 'filterInputFocused'): void;
}>();

function handleAddressBarNavigate(path: string) {
  emit('update:pathInput', path);
  emit('navigateTo', path);
}
</script>

<template>
  <div
    class="file-browser-toolbar"
    :class="{ 'file-browser-toolbar--global': topNavigation }"
    :data-active-path="topNavigation ? activePath : undefined"
  >
    <div
      class="file-browser-toolbar__layout"
      :class="{ 'file-browser-toolbar__layout--split-view': isSplitView && !topNavigation }"
    >
      <div
        class="file-browser-toolbar__nav-group"
        :inert="navigationBlockedBySearch"
      >
        <FileBrowserToolbarNavButtons
          :can-go-back="canGoBack"
          :can-go-forward="canGoForward"
          :can-go-up="canGoUp"
          :is-loading="isLoading"
          :navigation-only="topNavigation"
          @go-back="emit('goBack')"
          @go-forward="emit('goForward')"
          @go-up="emit('goUp')"
          @go-home="emit('goHome')"
          @refresh="emit('refresh')"
          @create-new-directory="emit('createNewDirectory')"
          @create-new-file="emit('createNewFile')"
        />
      </div>

      <FileBrowserToolbarAddressBar
        class="file-browser-toolbar__address-bar"
        :inert="navigationBlockedBySearch"
        :current-path="pathInput"
        @navigate="handleAddressBarNavigate"
        @open-file="emit('openFile', $event)"
        @edit="emit('openAddressEditor')"
      />

      <div class="file-browser-toolbar__actions">
        <div
          v-if="!topNavigation"
          class="file-browser-toolbar__create-button"
        >
          <FileBrowserToolbarCreateButton
            @create-new-directory="emit('createNewDirectory')"
            @create-new-file="emit('createNewFile')"
          />
        </div>
        <!-- Preserve the active pane's filter state and component while moving
             its one real trigger to the mounted command row. Non-Navigator
             panes keep their existing local filter. -->
        <FileBrowserFilterDestination :top-navigation="topNavigation">
          <div
            :inert="navigationBlockedBySearch"
            class="file-browser-toolbar__filter-group"
          >
            <FileBrowserToolbarFilter
              :filter-query="filterQuery"
              :is-filter-open="isFilterOpen"
              :focus-input="focusFilterInput"
              @update:filter-query="emit('update:filterQuery', $event)"
              @update:is-filter-open="emit('update:isFilterOpen', $event)"
              @filter-input-focused="emit('filterInputFocused')"
            />
          </div>
        </FileBrowserFilterDestination>
        <Button
          v-if="navigationBlockedBySearch"
          variant="ghost"
          size="sm"
          data-e2e-action="nav-search-close"
          @click="globalSearchStore.close()"
        >
          {{ t('fileBrowser.goBack') }}
        </Button>
        <Button
          v-else-if="folderPath && !isVirtualDirectoryPath(folderPath)"
          variant="ghost"
          :size="topNavigation ? 'sm' : 'icon'"
          :class="{ 'file-browser-toolbar__scope-search': topNavigation }"
          data-e2e-action="nav-search"
          :title="t('globalSearch.scopeSearch')"
          :aria-label="t('globalSearch.scopeSearch')"
          @click="globalSearchStore.openScoped(folderPath)"
        >
          <SearchIcon :size="16" />
          <span
            v-if="topNavigation"
            class="file-browser-toolbar__scope-label"
          >{{ t('globalSearch.scopeSearch') }}</span>
        </Button>
        <Button
          v-if="!topNavigation && md5Store.busy"
          variant="ghost"
          size="icon"
          :disabled="md5Store.cancelling"
          :title="`${md5Store.cancelling ? t('fileBrowser.md5Cancelling') : t('fileBrowser.md5Cancel')} (${md5Store.progress.complete}/${md5Store.progress.total})`"
          :aria-label="t('fileBrowser.md5Cancel')"
          @click="md5Store.cancel()"
        >
          <XIcon :size="16" />
        </Button>
        <Button
          v-else-if="!topNavigation"
          variant="ghost"
          size="icon"
          :disabled="!canMd5"
          :title="canMd5 ? t('fileBrowser.md5Calculate') : t('fileBrowser.md5Unavailable')"
          :aria-label="t('fileBrowser.md5Calculate')"
          @click="calculateMd5"
        >
          <HashIcon :size="16" />
        </Button>
        <FileBrowserPaneOptionsMenu
          v-if="!topNavigation"
          :path="folderPath"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.file-browser-toolbar {
  position: relative;
  z-index: 10;
  border-bottom: 1px solid hsl(var(--border));
  container-type: inline-size;
}

.file-browser-toolbar--global {
  width: 100%;
  min-width: 0;
  flex: 1;
}

.file-browser-toolbar__nav-group, .file-browser-toolbar__filter-group {
  display: flex;
  flex-shrink: 0;
  align-items: center;
}

.file-browser-toolbar__layout {
  display: flex;
  height: 48px;
  align-items: center;
  padding: 8px;
  gap: 12px;
}

.file-browser-toolbar--global .file-browser-toolbar__layout {
  height: var(--personal-v22-navigation-row-height, 46px);
  min-height: var(--personal-v22-navigation-row-height, 46px);
  padding: 5px 10px;
  gap: 8px;
}

.file-browser-toolbar__scope-search {
  display: flex;
  max-width: 210px;
  min-height: 30px;
  justify-content: flex-start;
  border: 1px solid hsl(var(--border));
  border-radius: var(--radius-sm);
  gap: 6px;
}

.file-browser-toolbar__scope-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-browser-toolbar__address-bar {
  min-width: 0;
  flex: 1;
}

.file-browser-toolbar__actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 4px;
}

@container (width < 600px) {
  .file-browser-toolbar__create-button {
    display: none;
  }
}

@container (width < 520px) {
  .file-browser-toolbar__scope-label {
    display: none;
  }
}

@container (width < 380px) {
  .file-browser-toolbar__layout,
  .file-browser-toolbar--global .file-browser-toolbar__layout {
    height: auto;
    min-height: 48px;
    flex-wrap: wrap;
    gap: 4px 8px;
  }

  .file-browser-toolbar__address-bar {
    flex-basis: 100%;
    order: 2;
  }

  .file-browser-toolbar__actions {
    margin-inline-start: auto;
  }
}
</style>
