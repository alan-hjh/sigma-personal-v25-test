<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { GaugeIcon } from '@lucide/vue';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemText,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { SettingsItem } from '@/modules/settings';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { useDrives } from '@/modules/home/composables';
import { DEFAULT_DRIVE_PROGRESS_COLOR, driveColorKey, normalizeProgressColor } from '@/modules/home/utils/drive-progress-color';
import type { DriveSpaceIndicatorStyle } from '@/types/user-settings';

const userSettingsStore = useUserSettingsStore();
const { t, locale } = useI18n();
const { drives } = useDrives();

function label(en: string, zh: string): string {
  return locale.value === 'ch' || locale.value.startsWith('zh') ? zh : en;
}

const globalColor = computed(() => normalizeProgressColor(userSettingsStore.userSettings.personalAppearance.driveColor)
  ?? DEFAULT_DRIVE_PROGRESS_COLOR);
const overrides = computed(() => userSettingsStore.userSettings.personalAppearance.driveOverrides);

function setGlobalColor(event: Event) {
  const color = normalizeProgressColor((event.target as HTMLInputElement).value);
  if (color) void userSettingsStore.set('personalAppearance.driveColor', color);
}

function setDriveColor(path: string, event: Event) {
  const color = normalizeProgressColor((event.target as HTMLInputElement).value);
  if (color) void userSettingsStore.set('personalAppearance.driveOverrides', {
    ...overrides.value,
    [driveColorKey(path)]: color,
  });
}

function resetDriveColor(path: string) {
  const next = { ...overrides.value };
  delete next[driveColorKey(path)];
  void userSettingsStore.set('personalAppearance.driveOverrides', next);
}

const styleOptions = computed(() => [
  {
    name: t('settings.uiElements.linearVertical'),
    value: 'linearVertical' as DriveSpaceIndicatorStyle,
  },
  {
    name: t('settings.uiElements.linearHorizontal'),
    value: 'linearHorizontal' as DriveSpaceIndicatorStyle,
  },
  {
    name: t('settings.uiElements.linearHorizontalCentered'),
    value: 'linearHorizontalCentered' as DriveSpaceIndicatorStyle,
  },
  {
    name: t('settings.uiElements.circular'),
    value: 'circular' as DriveSpaceIndicatorStyle,
  },
]);

const showIndicator = computed({
  get: () => userSettingsStore.userSettings.driveCard.showSpaceIndicator,
  set: (value: boolean) => {
    userSettingsStore.set('driveCard.showSpaceIndicator', value);
  },
});

const selectedStyle = computed({
  get: () => styleOptions.value.find(
    option => option.value === userSettingsStore.userSettings.driveCard.spaceIndicatorStyle,
  ),
  set: (option) => {
    if (option) {
      userSettingsStore.set('driveCard.spaceIndicatorStyle', option.value);
    }
  },
});
</script>

<template>
  <SettingsItem
    :title="t('settings.uiElements.showDriveSpaceIndicator')"
    :icon="GaugeIcon"
  >
    <Switch
      :model-value="showIndicator"
      @update:model-value="showIndicator = $event"
    />

    <template
      v-if="showIndicator"
      #nested
    >
      <div class="nested-label">
        {{ t('settings.uiElements.driveSpaceIndicatorStyle') }}
      </div>
      <Select
        v-model="selectedStyle"
        by="value"
      >
        <SelectTrigger class="style-select-trigger">
          <SelectValue>
            {{ selectedStyle?.name }}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem
            v-for="option in styleOptions"
            :key="option.value"
            :value="option"
          >
            <SelectItemText>
              {{ option.name }}
            </SelectItemText>
          </SelectItem>
        </SelectContent>
      </Select>
    </template>
  </SettingsItem>
  <SettingsItem
    :title="label('Drive capacity colors', '磁盘容量条颜色')"
    :icon="GaugeIcon"
  >
    <template #nested>
      <div class="drive-color-row">
        <label for="personal-drive-default">{{ label('Default color', '全局颜色') }}</label>
        <input
          id="personal-drive-default"
          type="color"
          :value="globalColor"
          @change="setGlobalColor"
        >
        <button
          type="button"
          @click="userSettingsStore.set('personalAppearance.driveColor', DEFAULT_DRIVE_PROGRESS_COLOR)"
        >
          {{ label('Reset', '恢复默认') }}
        </button>
      </div>
      <small class="nested-label">
        {{ label('Free space at or below 15% is always shown in red.', '剩余容量 ≤15% 时始终显示红色警告。') }}
      </small>
      <div
        v-for="drive in drives.filter(item => item.total_space > 0)"
        :key="drive.path"
        class="drive-color-row"
      >
        <label :for="'personal-drive-' + drive.path">{{ drive.name || drive.path }}</label>
        <input
          :id="'personal-drive-' + drive.path"
          type="color"
          :value="normalizeProgressColor(overrides[driveColorKey(drive.path)]) || globalColor"
          @change="setDriveColor(drive.path, $event)"
        >
        <button
          type="button"
          :disabled="!overrides[driveColorKey(drive.path)]"
          @click="resetDriveColor(drive.path)"
        >
          {{ label('Use default', '跟随全局') }}
        </button>
      </div>
    </template>
  </SettingsItem>
</template>

<style scoped>
.nested-label {
  color: hsl(var(--muted-foreground));
  font-size: 0.875rem;
}

.style-select-trigger {
  width: 260px;
}

.drive-color-row {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.drive-color-row label {
  overflow: hidden;
  min-width: 0;
  flex: 1;
  text-overflow: ellipsis;
}

.drive-color-row input {
  width: 38px;
  height: 26px;
  cursor: pointer;
}

.drive-color-row button {
  padding: 5px 8px;
  border-radius: var(--radius-sm);
  background-color: hsl(var(--muted));
  cursor: pointer;
}

.drive-color-row button:disabled {
  cursor: default;
  opacity: 0.5;
}
</style>
