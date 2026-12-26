<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { LayoutGridIcon } from '@lucide/vue';
import type { NavigatorFolderLayoutName } from '@/types/user-settings';
import { SettingsItem } from '@/modules/settings';
import { Switch } from '@/components/ui/switch';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { persistNavigatorOptions } from '@/modules/navigator/utils/persist-navigator-folder-settings';

const { t } = useI18n();
const store = useUserSettingsStore();
const options = [
  {
    id: 'list',
    key: 'settings.personalFiles.viewDetailed',
  },
  {
    id: 'compact-list',
    key: 'settings.personalFiles.viewList',
  },
  {
    id: 'cards',
    key: 'settings.personalFiles.viewCards',
  },
  {
    id: 'grid',
    key: 'settings.personalFiles.viewGrid',
  },
  {
    id: 'photos',
    key: 'settings.personalFiles.viewPhotos',
  },
  {
    id: 'columns',
    key: 'settings.personalFiles.viewColumns',
  },
] as const;
const layout = computed(() => store.userSettings.navigator.layout.type.name);
const size = computed(() => store.userSettings.navigator.viewSizePct ?? 100);
const toggles = [
  {
    field: 'showFileExtensions',
    key: 'settings.personalFiles.showFileExtensions',
  },
  {
    field: 'showThumbnails',
    key: 'settings.personalFiles.showThumbnails',
  },
  {
    field: 'adaptiveLayout',
    key: 'settings.personalFiles.adaptiveLayout',
  },
] as const;

function selectLayout(event: Event) {
  const value = (event.target as HTMLSelectElement).value;

  if (options.some(option => option.id === value)) {
    void persistNavigatorOptions('global', { layout: value as NavigatorFolderLayoutName });
  }
}

function setSize(event: Event) {
  const value = (event.target as HTMLInputElement).valueAsNumber;

  if (Number.isFinite(value) && value >= 70 && value <= 150) {
    void persistNavigatorOptions('global', { viewSizePct: value });
  }
}
</script>

<template>
  <SettingsItem
    :title="t('settings.personalFiles.defaultLayout')"
    :description="t('settings.personalFiles.defaultLayoutDescription')"
    :icon="LayoutGridIcon"
  >
    <template #nested>
      <div class="default-view-layout">
        <label class="default-view-layout__row">
          <span>{{ t('settings.personalFiles.defaultLayout') }}</span>
          <select
            :value="layout"
            data-e2e-action="default-view-layout"
            :aria-label="t('settings.personalFiles.defaultLayout')"
            @change="selectLayout"
          >
            <option
              v-for="option in options"
              :key="option.id"
              :value="option.id"
            >
              {{ t(option.key) }}
            </option>
          </select>
        </label>
        <label class="default-view-layout__row">
          <span>{{ t('settings.personalFiles.defaultViewSizeValue', { size }) }}</span>
          <input
            type="range"
            min="70"
            max="150"
            step="5"
            :value="size"
            :aria-label="t('settings.personalFiles.defaultViewSize')"
            data-e2e-action="default-view-size"
            @change="setSize"
          >
        </label>
        <label
          v-for="toggle in toggles"
          :key="toggle.field"
          class="default-view-layout__row"
        >
          <span>{{ t(toggle.key) }}</span>
          <Switch
            :model-value="store.userSettings.navigator[toggle.field] ?? true"
            :aria-label="t(toggle.key)"
            :data-settings-search-key="toggle.key"
            @update:model-value="persistNavigatorOptions('global', { [toggle.field]: $event })"
          />
        </label>
      </div>
    </template>
  </SettingsItem>
</template>

<style scoped>
.default-view-layout {
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 10px;
}

.default-view-layout__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  font-size: .875rem;
  gap: 12px;
}

.default-view-layout__row select {
  min-width: 150px;
  padding: 6px 9px;
  border: 1px solid hsl(var(--border));
  border-radius: var(--radius);
  background: hsl(var(--card));
  color: hsl(var(--foreground));
  font: inherit;
}

.default-view-layout__row input {
  width: min(200px, 100%);
  accent-color: hsl(var(--primary));
}
</style>
