<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script setup lang="ts">
import { inject } from 'vue';
import { navigatorNavigationTargetKey } from '@/modules/navigator/utils/personal-v22-toolbar-target';

defineProps<{ topNavigation?: boolean }>();
const destination = inject(navigatorNavigationTargetKey, null);
</script>

<template>
  <!-- The target ref is populated only after mounting the Navigator. Until then,
       don't resolve a global selector against a detached DOM or the old route. -->
  <template v-if="!topNavigation">
    <slot />
  </template>
  <Teleport
    v-else-if="destination"
    :to="destination"
  >
    <slot />
  </Teleport>
</template>
