<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  LayoutListIcon, ListIcon, LayoutGridIcon, Grid3X3Icon, ImagesIcon, Columns3Icon, PanelTopIcon,
} from '@lucide/vue';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { NavigatorFolderLayoutName } from '@/types/user-settings';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { resolveNavigatorFolderSettings, type NavigatorFolderSettingsPatch } from '@/modules/navigator/utils/resolve-navigator-folder-settings';
import { persistNavigatorOptions } from '@/modules/navigator/utils/persist-navigator-folder-settings';

const props = defineProps<{
  folderPath: string;
  isSplitView: boolean;
  fileShelfOpen: boolean;
}>();
const emit = defineEmits<{
  'toggle-split-view': [];
  'toggle-file-shelf': [];
}>();
const { locale } = useI18n();
const store = useUserSettingsStore();
const isChinese = computed(() => locale.value === 'ch' || locale.value.startsWith('zh'));

function label(en: string, zh: string) {
  return isChinese.value ? zh : en;
}

const settings = computed(() => resolveNavigatorFolderSettings(store.userSettings.navigator, props.folderPath));
const open = ref(false);
const sizeDraft = ref(100);
watch(() => [settings.value.viewSizePct, props.folderPath], () => {
  sizeDraft.value = settings.value.viewSizePct ?? 100;
}, { immediate: true });

const modes: Array<{
  id: NavigatorFolderLayoutName;
  en: string;
  zh: string;
  icon: typeof ListIcon;
}> = [
  {
    id: 'list',
    en: 'Detailed',
    zh: '详细信息',
    icon: LayoutListIcon,
  },
  {
    id: 'compact-list',
    en: 'List',
    zh: '列表',
    icon: ListIcon,
  },
  {
    id: 'cards',
    en: 'Cards',
    zh: '卡片',
    icon: LayoutGridIcon,
  },
  {
    id: 'grid',
    en: 'Grid',
    zh: '网格',
    icon: Grid3X3Icon,
  },
  {
    id: 'photos',
    en: 'Photos',
    zh: '照片',
    icon: ImagesIcon,
  },
  {
    id: 'columns',
    en: 'Columns',
    zh: '分栏',
    icon: Columns3Icon,
  },
];

const activeMode = computed(() => modes.find(mode => mode.id === settings.value.layout) ?? modes[0]!);

function persist(patch: NavigatorFolderSettingsPatch) {
  const target = props.folderPath ? { folder: props.folderPath } : 'global';
  void persistNavigatorOptions(target, patch);
}

function updateSize(event: Event) {
  const value = Number((event.target as HTMLInputElement).value);
  if (Number.isFinite(value)) sizeDraft.value = value;
}

function commitSize() {
  persist({ viewSizePct: sizeDraft.value });
}

const toggles = computed(() => [
  {
    field: 'showHiddenFiles',
    label: label('Hidden files', '隐藏文件'),
    value: settings.value.showHiddenFiles,
  },
  {
    field: 'showFileExtensions',
    label: label('File extensions', '文件扩展名'),
    value: settings.value.showFileExtensions ?? true,
  },
  {
    field: 'showThumbnails',
    label: label('Thumbnails', '缩略图'),
    value: settings.value.showThumbnails ?? true,
  },
  {
    field: 'adaptiveLayout',
    label: label('Adaptive tile fill', '自适应排列'),
    value: settings.value.adaptiveLayout ?? true,
  },
] as const);
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <button
        class="personal-layout-trigger"
        type="button"
        data-e2e-action="view-layout-panel"
        :aria-label="label('Layout', '布局')"
        :title="label('Layout', '布局')"
      >
        <component
          :is="activeMode.icon || PanelTopIcon"
          :size="17"
        />
        <span>{{ label(activeMode.en, activeMode.zh) }}</span>
      </button>
    </PopoverTrigger>
    <PopoverContent
      class="personal-layout-panel"
      align="end"
    >
      <div class="personal-layout-panel__heading">
        {{ label('Folder view', '文件夹视图') }}
      </div>
      <div class="personal-layout-panel__tiles">
        <button
          v-for="mode in modes"
          :key="mode.id"
          type="button"
          class="personal-layout-panel__tile"
          :aria-pressed="settings.layout === mode.id"
          :data-layout-choice="mode.id"
          @click="persist({ layout: mode.id })"
        >
          <component
            :is="mode.icon"
            :size="25"
          />
          <span>{{ label(mode.en, mode.zh) }}</span>
        </button>
      </div>
      <label class="personal-layout-panel__size">
        <span>{{ label('View size', '视图大小') }} <strong>{{ sizeDraft }}%</strong></span>
        <input
          type="range"
          min="70"
          max="150"
          step="5"
          :value="sizeDraft"
          data-e2e-action="view-size"
          @input="updateSize"
          @change="commitSize"
        >
      </label>
      <div class="personal-layout-panel__options">
        <label
          v-for="option in toggles"
          :key="option.field"
        >
          <span>{{ option.label }}</span>
          <input
            type="checkbox"
            :checked="option.value"
            @change="persist({ [option.field]: ($event.target as HTMLInputElement).checked })"
          >
        </label>
        <label>
          <span>{{ label('Dual panes', '双栏') }}</span>
          <input
            type="checkbox"
            :checked="props.isSplitView"
            @change="emit('toggle-split-view')"
          >
        </label>
        <label>
          <span>{{ label('File basket', '文件篮') }}</span>
          <input
            type="checkbox"
            :checked="props.fileShelfOpen"
            @change="emit('toggle-file-shelf')"
          >
        </label>
      </div>
      <small>{{ props.folderPath ? label('Remembered for this folder', '记住此文件夹视图') : label('Default for folders', '文件夹默认视图') }}</small>
    </PopoverContent>
  </Popover>
</template>

<style scoped>
.personal-layout-trigger {
  display: flex;
  height: 28px;
  align-items: center;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: .75rem;
  gap: 5px;
  padding-inline: 5px;
}

.personal-layout-trigger:hover {
  background: hsl(var(--foreground) / 8%);
}

.personal-layout-panel {
  display: flex;
  width: min(290px, calc(100vw - 24px));
  flex-direction: column;
  gap: 12px;
}

.personal-layout-panel__heading {
  font-weight: 600;
}

.personal-layout-panel__tiles {
  display: grid;
  gap: 5px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.personal-layout-panel__tile {
  display: flex;
  min-height: 62px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border: 1px solid hsl(var(--border));
  border-radius: 7px;
  font-size: .75rem;
  gap: 5px;
}

.personal-layout-panel__tile:hover,
.personal-layout-panel__tile[aria-pressed='true'] {
  border-color: hsl(var(--primary));
  background: hsl(var(--primary) / 12%);
}

.personal-layout-panel__size {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.personal-layout-panel__size span,
.personal-layout-panel__options label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.personal-layout-panel__options {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
</style>
