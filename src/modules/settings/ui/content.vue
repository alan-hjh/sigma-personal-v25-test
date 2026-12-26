<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { SettingsNav, SettingsView } from '@/modules/settings';

</script>

<template>
  <div class="settings-content">
    <div class="settings-content__container">
      <div class="settings-content__inner">
        <SettingsNav />
        <SettingsView />
      </div>
    </div>
  </div>
</template>

<style scoped>
.settings-content {
  min-height: 0;
  flex: 1;
}

.settings-content__container {
  height: 100%;
}

.settings-content__inner {
  display: grid;
  height: 100%;
  gap: 16px;
  grid-template-columns: 212px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}

@media (width <= 768px) {
  .settings-content__inner {
    gap: 1rem;
    grid-template-columns: 1fr;
    grid-template-rows: auto minmax(0, 1fr);
  }
}

</style>
