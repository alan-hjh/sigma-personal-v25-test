<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { SettingsNavItem } from '@/modules/settings';
import { useSettingsStore } from '@/stores/runtime/settings';
import { useI18n } from 'vue-i18n';

const settingsStore = useSettingsStore();
const { t } = useI18n();
</script>

<template>
  <nav
    class="settings-nav"
    :aria-label="t('settingsTabs.categories')"
  >
    <div class="settings-nav__items">
      <template
        v-for="tab in settingsStore.tabs"
        :key="tab.name"
      >
        <SettingsNavItem
          :name="tab.name"
          :label="tab.label"
        />
        <div
          v-if="settingsStore.currentTab === tab.name && !settingsStore.search"
          class="settings-nav__sections"
        >
          <button
            v-for="section in settingsStore.getSectionsForCategory(tab.name)"
            :key="section.key"
            class="settings-nav__section"
            :class="{ 'settings-nav__section--active': settingsStore.searchTarget?.section === section.key }"
            type="button"
            :title="t(section.titleKey)"
            @click="settingsStore.revealSection(section)"
          >
            {{ t(section.titleKey) }}
          </button>
        </div>
      </template>
    </div>
  </nav>
</template>

<style scoped>
.settings-nav {
  position: sticky;
  top: 0;
  display: flex;
  min-height: 0;
  flex-direction: column;
  padding-right: 8px;
  border-right: 1px solid hsl(var(--border));
  overflow-y: auto;
}

.settings-nav__items {
  display: flex;
  flex-direction: column;
  padding: 3px;
  gap: 3px;
}

.settings-nav__sections {
  display: grid;
  padding-left: 8px;
  border-left: 1px solid hsl(var(--border));
  margin: 2px 0 5px 15px;
  gap: 2px;
}

.settings-nav__section {
  padding: 5px 7px;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  font: inherit;
  font-size: 0.79rem;
  overflow-wrap: anywhere;
  text-align: start;
}

.settings-nav__section:hover,
.settings-nav__section--active {
  background: hsl(var(--secondary));
  color: hsl(var(--foreground));
}

@media (width <= 768px) {
  .settings-nav {
    position: static;
    max-height: 200px;
    padding-right: 0;
    border-right: none;
  }

  .settings-nav__items {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  }

  .settings-nav__sections {
    display: none;
  }
}
</style>
