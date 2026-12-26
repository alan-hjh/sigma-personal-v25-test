<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { ref, watch, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { invoke } from '@tauri-apps/api/core';
import type { DirEntry } from '@/types/dir-entry';
import { ContextMenuSub } from 'reka-ui';
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuLabel,
  ContextMenuSubTrigger,
  ContextMenuSubContent,
} from '@/components/ui/context-menu';
import { usePlatformStore } from '@/stores/runtime/platform';
import {
  ExternalLinkIcon,
  Loader2Icon,
  FolderOpenIcon,
  SettingsIcon,
  FileIcon,
} from '@lucide/vue';

interface AssociatedProgram {
  name: string;
  path: string;
  icon: string | null;
  is_default: boolean;
}

interface GetAssociatedProgramsResult {
  success: boolean;
  recommended_programs: AssociatedProgram[];
  other_programs: AssociatedProgram[];
  default_program: AssociatedProgram | null;
  error: string | null;
}

interface OpenWithResult {
  success: boolean;
  error: string | null;
}

const props = defineProps<{
  selectedEntries: DirEntry[];
}>();

const emit = defineEmits<{
  openCustomDialog: [];
}>();

const { t } = useI18n();
const platformStore = usePlatformStore();

const isLoading = ref(false);
const recommendedPrograms = ref<AssociatedProgram[]>([]);
const defaultProgram = ref<AssociatedProgram | null>(null);
const loadError = ref<string | null>(null);

const firstEntry = computed(() => props.selectedEntries[0]);
const isDirectory = computed(() => firstEntry.value?.is_dir ?? false);
const showNativeOpenWith = computed(() => !isDirectory.value && !platformStore.isLinux);
const submenuOpen = ref(false);
const selectionKey = computed(() => JSON.stringify(props.selectedEntries.map(entry => entry.path)));
let loadGeneration = 0;
let loadedSelection: string | null = null;

async function loadAssociatedPrograms() {
  const generation = ++loadGeneration;
  loadedSelection = null;

  if (!firstEntry.value || !submenuOpen.value) {
    isLoading.value = false;
    return;
  }

  const currentPath = firstEntry.value.path;
  const key = selectionKey.value;

  isLoading.value = true;
  loadError.value = null;
  recommendedPrograms.value = [];
  defaultProgram.value = null;

  try {
    const result = await invoke<GetAssociatedProgramsResult>('get_associated_programs', {
      filePath: currentPath,
    });

    if (generation !== loadGeneration || selectionKey.value !== key || !submenuOpen.value) return;

    if (result.success) {
      loadedSelection = key;
      recommendedPrograms.value = result.recommended_programs;
      defaultProgram.value = result.default_program;
    }
    else {
      loadError.value = result.error || t('openWith.failedToLoadPrograms');
    }
  }
  catch (invokeError) {
    if (generation === loadGeneration) loadError.value = String(invokeError);
  }
  finally {
    if (generation === loadGeneration) isLoading.value = false;
  }
}

watch(
  [submenuOpen, selectionKey],
  () => { void loadAssociatedPrograms(); },
);

async function openWithProgram(programPath: string) {
  if (!loadedSelection || loadedSelection !== selectionKey.value) return;
  const entries = [...props.selectedEntries];

  try {
    for (const entry of entries) {
      const result = await invoke<OpenWithResult>('open_with_program', {
        filePath: entry.path,
        programPath: programPath,
        arguments: [],
      });

      if (!result.success) {
        console.error('Failed to open file:', result.error);
        return;
      }
    }
  }
  catch (invokeError) {
    console.error('Failed to open file:', invokeError);
  }
}

async function handleOpenNativeDialog() {
  if (!firstEntry.value) return;

  try {
    await invoke<OpenWithResult>('open_native_open_with_dialog', {
      filePath: firstEntry.value.path,
    });
  }
  catch (invokeError) {
    console.error('Failed to open native dialog:', invokeError);
  }
}

function handleOpenCustomDialog() {
  emit('openCustomDialog');
}
</script>

<template>
  <ContextMenuSub v-model:open="submenuOpen">
    <ContextMenuSubTrigger>
      <ExternalLinkIcon :size="16" />
      <span>{{ t('fileBrowser.actions.openWith') }}</span>
    </ContextMenuSubTrigger>
    <ContextMenuSubContent class="open-with-submenu">
      <div
        v-if="isLoading"
        class="open-with-submenu__loading"
      >
        <Loader2Icon
          :size="16"
          class="open-with-submenu__spinner"
        />
        <span>{{ t('openWith.loadingPrograms') }}</span>
      </div>

      <template v-else-if="loadError">
        <div class="open-with-submenu__error">
          {{ loadError }}
        </div>
      </template>

      <template v-else>
        <template v-if="defaultProgram">
          <ContextMenuLabel class="open-with-submenu__label">
            {{ t('openWith.defaultApp') }}
          </ContextMenuLabel>
          <ContextMenuItem
            class="open-with-submenu__app"
            @select="openWithProgram(defaultProgram.path)"
          >
            <img
              v-if="defaultProgram.icon"
              :src="defaultProgram.icon"
              class="open-with-submenu__app-icon"
              alt=""
            >
            <FileIcon
              v-else
              :size="16"
              class="open-with-submenu__app-icon-fallback"
            />
            <span>{{ defaultProgram.name }}</span>
          </ContextMenuItem>
        </template>

        <template v-if="recommendedPrograms.length > 0">
          <ContextMenuSeparator v-if="defaultProgram" />
          <ContextMenuLabel class="open-with-submenu__label">
            {{ t('openWith.suggestedApps') }}
          </ContextMenuLabel>
          <ContextMenuItem
            v-for="program in recommendedPrograms"
            :key="program.path"
            class="open-with-submenu__app"
            @select="openWithProgram(program.path)"
          >
            <img
              v-if="program.icon"
              :src="program.icon"
              class="open-with-submenu__app-icon"
              alt=""
            >
            <FileIcon
              v-else
              :size="16"
              class="open-with-submenu__app-icon-fallback"
            />
            <span>{{ program.name }}</span>
          </ContextMenuItem>
        </template>

        <template v-if="!defaultProgram && recommendedPrograms.length === 0">
          <div class="open-with-submenu__empty">
            {{ t('openWith.noProgramsFound') }}
          </div>
        </template>

        <ContextMenuSeparator v-if="!isDirectory" />

        <ContextMenuItem
          v-if="showNativeOpenWith"
          class="open-with-submenu__action"
          @select="handleOpenNativeDialog"
        >
          <FolderOpenIcon :size="16" />
          <span>{{ t('openWith.chooseAnotherApp') }}</span>
        </ContextMenuItem>

        <ContextMenuItem
          v-if="!isDirectory"
          class="open-with-submenu__action"
          @select="handleOpenCustomDialog"
        >
          <SettingsIcon :size="16" />
          <span>{{ t('openWith.customCommandWithFlags') }}</span>
        </ContextMenuItem>
      </template>
    </ContextMenuSubContent>
  </ContextMenuSub>
</template>

<style>
.open-with-submenu {
  min-width: 200px;
  max-width: 280px;
}

.open-with-submenu__loading {
  display: flex;
  align-items: center;
  padding: 8px 12px;
  color: hsl(var(--muted-foreground));
  font-size: 0.8125rem;
  gap: 8px;
}

.open-with-submenu__spinner {
  animation: open-with-spin 1s linear infinite;
}

@keyframes open-with-spin {
  from {
    transform: rotate(0deg);
  }

  to {
    transform: rotate(360deg);
  }
}

.open-with-submenu__error {
  padding: 8px 12px;
  color: hsl(var(--destructive));
  font-size: 0.8125rem;
}

.open-with-submenu__empty {
  padding: 8px 12px;
  color: hsl(var(--muted-foreground));
  font-size: 0.8125rem;
}

.open-with-submenu__label {
  padding: 4px 8px;
  color: hsl(var(--muted-foreground));
  font-size: 0.6875rem;
  font-weight: 500;
  letter-spacing: 0.03em;
  text-transform: uppercase;
}

.open-with-submenu__app {
  display: flex;
  align-items: center;
  gap: 8px;
}

.open-with-submenu__app-icon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  object-fit: contain;
}

.open-with-submenu__app-icon-fallback {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  color: hsl(var(--muted-foreground));
}

.open-with-submenu__action {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
