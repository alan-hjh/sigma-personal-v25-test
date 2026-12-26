<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed, onMounted, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { SettingsHeader, SettingsContent, SettingsSearch, SettingsActions } from '@/modules/settings';
import { usePageLayoutScrollRestoration } from '@/composables/use-page-layout-scroll-restoration';
import { PageDefaultLayout } from '@/layouts';
import { useSettingsStore } from '@/stores/runtime/settings';
import {
  getScrollRestorationKey,
  useScrollRestorationStore,
} from '@/stores/runtime/scroll-restoration';

const { t } = useI18n();
const settingsStore = useSettingsStore();
const scrollStore = useScrollRestorationStore();

const settingsScrollKey = computed(() => getScrollRestorationKey(
  scrollStore.getResetVersion('settings'),
  settingsStore.search ? 'search' : settingsStore.currentTab,
));
const { pageLayoutRef } = usePageLayoutScrollRestoration({
  pageKey: 'settings',
  activeTab: settingsScrollKey,
});

onMounted(() => {
  settingsStore.init();
});

watch(
  () => settingsStore.currentTab,
  (currentTab, previousTab) => {
    if (previousTab && currentTab !== previousTab) {
      scrollStore.resetScrollNamespace('settings');
    }
  },
);
</script>

<template>
  <PageDefaultLayout
    ref="pageLayoutRef"
    class="settings-page"
    :title="t('pages.settings')"
  >
    <SettingsActions />
    <SettingsSearch />
    <SettingsHeader />
    <SettingsContent />
  </PageDefaultLayout>
</template>

<style scoped>
.settings-page {
  color: hsl(var(--foreground));
}

/* Dedicated settings layout: category navigation and content have their own
 * scroll regions; the search bar stays available while browsing long pages. */

.settings-page :deep(.sigma-ui-scroll-area__viewport > div:first-child) {
  height: 100%;
}

.settings-page :deep(.page-layout__container) {
  height: 100%;
  min-height: 390px;
  padding: 14px 24px;
  gap: 12px;
}

.settings-page :deep(.page-layout__title) {
  margin: 0;
  font-size: 1.6rem;
}

@media (width <= 768px) {
  .settings-page :deep(.page-layout__container) {
    padding: 10px 14px;
    gap: 8px;
  }
}
</style>
