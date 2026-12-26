<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script setup lang="ts">
import { inject } from 'vue';
import { navigatorFilterTargetKey } from '@/modules/navigator/utils/personal-v22-toolbar-target';

defineProps<{ topNavigation?: boolean }>();
const destination = inject(navigatorFilterTargetKey, null);
</script>

<template>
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
