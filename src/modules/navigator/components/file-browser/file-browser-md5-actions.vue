<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { ChevronDownIcon, HashIcon, XIcon } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { DirEntry } from '@/types/dir-entry';
import {
  canCalculateMd5, canCalculateDirectoryMd5, directoryMd5Files,
  MAX_MD5_DIRECTORY_FILES, useFileMd5Store,
} from '@/stores/runtime/file-md5';

const props = defineProps<{
  selectedEntries: DirEntry[];
  directoryEntries: DirEntry[];
  directoryPath: string;
}>();

const { t } = useI18n();
const md5 = useFileMd5Store();
const canSelected = computed(() => canCalculateMd5(props.selectedEntries));
const canDirectory = computed(() => canCalculateDirectoryMd5(props.directoryPath, props.directoryEntries));
const directoryCount = computed(() => directoryMd5Files(props.directoryPath, props.directoryEntries)?.length ?? 0);
const directoryMessage = computed(() => canDirectory.value
  ? t('fileBrowser.md5DirectoryCount', { count: directoryCount.value })
  : directoryCount.value > MAX_MD5_DIRECTORY_FILES
    ? t('fileBrowser.md5DirectoryLimit', { count: MAX_MD5_DIRECTORY_FILES })
    : t('fileBrowser.md5DirectoryUnavailable'));
</script>

<template>
  <div class="file-browser-md5-actions">
    <Button
      v-if="md5.busy"
      variant="ghost"
      size="sm"
      data-e2e-action="md5-cancel"
      :disabled="md5.cancelling"
      :title="`${md5.cancelling ? t('fileBrowser.md5Cancelling') : t('fileBrowser.md5Cancel')} (${md5.progress.complete}/${md5.progress.total})`"
      :aria-label="t('fileBrowser.md5Cancel')"
      @click="md5.cancel()"
    >
      <XIcon :size="15" />
      <span>{{ md5.cancelling ? t('fileBrowser.md5Cancelling') : t('fileBrowser.md5Cancel') }} {{ md5.progress.complete }}/{{ md5.progress.total }}</span>
    </Button>
    <template v-else>
      <Button
        variant="ghost"
        size="sm"
        data-e2e-action="md5-selected"
        :disabled="!canSelected"
        :title="canSelected ? t('fileBrowser.md5Calculate') : t('fileBrowser.md5Unavailable')"
        :aria-label="t('fileBrowser.md5Calculate')"
        @click="md5.calculate(props.selectedEntries)"
      >
        <HashIcon :size="15" />
        {{ t('fileBrowser.md5ActionLabel') }}
      </Button>
      <DropdownMenu :modal="false">
        <DropdownMenuTrigger as-child>
          <Button
            variant="ghost"
            size="icon"
            data-e2e-action="md5-menu"
            :aria-label="t('fileBrowser.md5Directory')"
            :title="directoryMessage"
            class="file-browser-md5-actions__menu"
          >
            <ChevronDownIcon :size="13" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem
            data-e2e-action="md5-directory"
            :disabled="!canDirectory"
            :title="directoryMessage"
            @select="md5.calculateDirectory(props.directoryPath, props.directoryEntries)"
          >
            <HashIcon :size="15" />
            {{ t('fileBrowser.md5Directory') }} ({{ directoryCount }})
          </DropdownMenuItem>
          <div class="file-browser-md5-actions__description">
            {{ directoryMessage }}
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
    </template>
  </div>
</template>

<style scoped>
.file-browser-md5-actions {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 1px;
  white-space: nowrap;
}

.file-browser-md5-actions__menu {
  width: 22px;
  height: 28px;
  flex-shrink: 0;
}

.file-browser-md5-actions__description {
  max-width: 260px;
  padding: 4px 8px;
  color: hsl(var(--muted-foreground));
  font-size: 0.6875rem;
}
</style>
