<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { WandSparklesIcon } from '@lucide/vue';
import { SettingsItem } from '@/modules/settings';
import { Switch } from '@/components/ui/switch';
import { useUserSettingsStore } from '@/stores/storage/user-settings';

const { t } = useI18n();
const userSettingsStore = useUserSettingsStore();
</script>

<template>
  <SettingsItem
    :title="t('settings.animations.title')"
    :description="t('settings.animations.description')"
    :icon="WandSparklesIcon"
  >
    <Switch
      :model-value="userSettingsStore.userSettings.uiElements.animationsEnabled"
      :aria-label="t('settings.animations.title')"
      data-e2e-action="interface-animations"
      @update:model-value="userSettingsStore.set('uiElements.animationsEnabled', $event)"
    />
  </SettingsItem>
</template>
