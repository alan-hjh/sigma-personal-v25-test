<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { FolderIcon } from '@lucide/vue';
import { SettingsItem } from '@/modules/settings';
import { Switch } from '@/components/ui/switch';
import { useUserSettingsStore } from '@/stores/storage/user-settings';

const { t } = useI18n();
const userSettingsStore = useUserSettingsStore();
</script>

<template>
  <SettingsItem
    :title="t('settings.personalFiles.folderSizes')"
    :description="t('settings.personalFiles.folderSizesDescription')"
    :icon="FolderIcon"
  >
    <label class="folder-sizes-setting">
      {{ t('settings.personalFiles.automaticFolderSizes') }}
      <Switch
        data-e2e-action="folder-size-mode"
        :aria-label="t('settings.personalFiles.automaticFolderSizes')"
        :model-value="userSettingsStore.userSettings.navigator.folderSizeMode === 'automatic'"
        @update:model-value="userSettingsStore.set('navigator.folderSizeMode', $event ? 'automatic' : 'manual')"
      />
    </label>
  </SettingsItem>
</template>

<style scoped>
.folder-sizes-setting {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
