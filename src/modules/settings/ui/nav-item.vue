<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { Button } from '@/components/ui/button';
import { useSettingsStore } from '@/stores/runtime/settings';
import { computed, type Component } from 'vue';
import {
  SettingsIcon, PaletteIcon, FolderIcon, KeyboardIcon, PanelTopIcon,
  SearchIcon, HardDriveIcon, BlocksIcon, ChartNoAxesColumnIcon, FlaskConicalIcon,
} from '@lucide/vue';

type Props = {
  name: string;
  label: string;
};

const props = defineProps<Props>();
const settingsStore = useSettingsStore();

const icons: Record<string, Component> = {
  general: SettingsIcon,
  appearance: PaletteIcon,
  files: FolderIcon,
  shortcuts: KeyboardIcon,
  tabs: PanelTopIcon,
  search: SearchIcon,
  storage: HardDriveIcon,
  extensions: BlocksIcon,
  stats: ChartNoAxesColumnIcon,
  experimental: FlaskConicalIcon,
};

const isActive = computed(() => settingsStore.currentTab === props.name);
const variant = computed(() => isActive.value ? 'secondary' : 'ghost');

function handleClick() {
  settingsStore.setCurrentTab(props.name);
}
</script>

<template>
  <Button
    :variant="variant"
    :data-e2e-settings-category="name"
    :aria-current="isActive && !settingsStore.search ? 'page' : undefined"
    size="sm"
    class="settings-nav-item"
    :class="{ 'settings-nav-item--active': isActive }"
    @click="handleClick"
  >
    <component
      :is="icons[props.name]"
      :size="16"
      aria-hidden="true"
    />
    {{ props.label }}
  </Button>
</template>

<style scoped>
.settings-nav-item {
  width: 100%;
  min-height: 34px;
  justify-content: flex-start;
  gap: 8px;
  text-align: start;
}

.settings-nav-item--active {
  font-weight: 600;
}
</style>
