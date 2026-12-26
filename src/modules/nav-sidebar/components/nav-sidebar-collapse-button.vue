<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { PanelLeftCloseIcon, PanelLeftOpenIcon } from '@lucide/vue';
import { useUserSettingsStore } from '@/stores/storage/user-settings';

const userSettingsStore = useUserSettingsStore();
const { locale } = useI18n();
const sidebarCollapsed = computed(() => userSettingsStore.userSettings.personalAppearance.sidebarCollapsed);
const sidebarToggleLabel = computed(() => {
  const isChinese = locale.value === 'ch' || locale.value.startsWith('zh');
  return sidebarCollapsed.value
    ? (isChinese ? '展开侧栏' : 'Expand sidebar')
    : (isChinese ? '折叠侧栏' : 'Collapse sidebar');
});

function toggleSidebar() {
  void userSettingsStore.set('personalAppearance.sidebarCollapsed', !sidebarCollapsed.value);
}

</script>

<template>
  <button
    type="button"
    class="nav-sidebar-collapse"
    :title="sidebarToggleLabel"
    :aria-label="sidebarToggleLabel"
    :aria-expanded="!sidebarCollapsed"
    @click="toggleSidebar"
  >
    <component
      :is="sidebarCollapsed ? PanelLeftOpenIcon : PanelLeftCloseIcon"
      :size="19"
    />
  </button>
</template>

<style scoped>
.nav-sidebar-collapse {
  display: grid;
  width: 32px;
  height: 32px;
  flex: 0 0 auto;
  border-radius: var(--radius-sm);
  cursor: pointer;
  place-items: center;
}

.nav-sidebar-collapse > * {
  pointer-events: none;
}

.nav-sidebar-collapse:hover {
  background-color: hsl(var(--foreground) / 8%);
}
</style>
