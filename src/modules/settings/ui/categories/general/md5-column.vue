<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { HashIcon } from '@lucide/vue';
import { SettingsItem } from '@/modules/settings';
import { Switch } from '@/components/ui/switch';
import { useUserSettingsStore } from '@/stores/storage/user-settings';

const { t } = useI18n();
const userSettingsStore = useUserSettingsStore();
</script>

<template>
  <SettingsItem
    :title="t('settings.personalFiles.md5Column')"
    :description="t('settings.personalFiles.md5ColumnDescription')"
    :icon="HashIcon"
  >
    <Switch
      data-e2e-action="settings-md5-column"
      :aria-label="t('settings.personalFiles.md5Column')"
      :model-value="userSettingsStore.userSettings.navigator.listColumnVisibility.md5"
      @update:model-value="userSettingsStore.set('navigator.listColumnVisibility.md5', $event)"
    />
  </SettingsItem>
</template>
