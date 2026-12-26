<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { TypeIcon, RotateCcwIcon, RefreshCwIcon } from '@lucide/vue';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { SettingsItem } from '@/modules/settings';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { getSystemFonts } from 'tauri-plugin-system-fonts-api';

import {
  DEFAULT_UI_FONT, DEFAULT_UI_FONT_SIZE, MIN_UI_FONT_SIZE, MAX_UI_FONT_SIZE,
  normalizeUiFontName, normalizeUiFontSize, uiFontFamily,
} from '@/utils/ui-typography';

interface FontOption {
  name: string;
  type: string;
}

const userSettingsStore = useUserSettingsStore();
const { t } = useI18n();

const fonts = ref<FontOption[]>([]);
const isFetchingFonts = ref(false);

const fontsFetchFailed = ref(false);
const fontsLoaded = ref(false);
const defaultFont = DEFAULT_UI_FONT;
const fontSize = computed(() => normalizeUiFontSize(userSettingsStore.userSettings.text?.fontSize));

const fontOptions = computed(() => {
  const current = normalizeUiFontName(userSettingsStore.userSettings.text?.font);
  const entries = [
    {
      name: defaultFont,
      type: '',
    },
    ...fonts.value,
  ];

  if (!entries.some(font => font.name === current)) {
    entries.push({
      name: current,
      type: '',
    });
  }

  return [...new Map(entries.map(font => [font.name, font])).values()];
});

const selectedFont = computed({
  get: () => {
    const name = normalizeUiFontName(userSettingsStore.userSettings.text?.font);
    return fontOptions.value.find(font => font.name === name) ?? {
      name,
      type: '',
    };
  },
  set: (font: FontOption) => {
    if (font.name === defaultFont || fonts.value.some(item => item.name === font.name)) {
      void userSettingsStore.set('text.font', font.name);
    }
  },
});

const selectedFontUnavailable = computed(() =>
  fontsLoaded.value
  && selectedFont.value.name !== defaultFont
  && !fonts.value.some(font => font.name === selectedFont.value.name),
);

function isDefaultFont(fontName: string): boolean {
  return fontName === defaultFont;
}

async function fetchSystemFonts(): Promise<void> {
  isFetchingFonts.value = true;
  fontsFetchFailed.value = false;

  try {
    const list = await getSystemFonts();
    const mapped = list.flatMap((font) => {
      const name = normalizeUiFontName(font.name);
      if (name === defaultFont) return [];
      return [{
        name,
        type: font.style ?? '',
      }];
    });
    fonts.value = [...new Map(mapped.map(font => [font.name, font])).values()]
      .sort((a, b) => a.name.localeCompare(b.name));
    fontsLoaded.value = true;
  }
  catch {
    fontsFetchFailed.value = true;
    // Keep previously detected choices if a refresh fails.
  }
  finally {
    isFetchingFonts.value = false;
  }
}

function setFontSize(event: Event): void {
  const size = normalizeUiFontSize((event.target as HTMLInputElement).valueAsNumber);
  void userSettingsStore.set('text.fontSize', size);
}

function resetTypography(): void {
  // Only text settings are reset; density, zoom and glass are independent.
  void userSettingsStore.setMany([
    {
      key: 'text.font',
      value: defaultFont,
    },
    {
      key: 'text.fontSize',
      value: DEFAULT_UI_FONT_SIZE,
    },
  ]);
}

onMounted(() => {
  fetchSystemFonts();
});
</script>

<template>
  <SettingsItem
    :title="t('settings.fonts.fonts')"
    :description="t('settings.fonts.description')"
    data-e2e-root="global-font-settings"
    :icon="TypeIcon"
  >
    <div
      class="fonts-settings"
      :aria-busy="!!userSettingsStore.isTypographySaving"
    >
      <div class="fonts-row">
        <div class="fonts-select-wrap">
          <Select
            v-model="selectedFont"
            by="name"
            :disabled="isFetchingFonts"
          >
            <SelectTrigger
              class="fonts-select-trigger"
              data-e2e-action="global-font-family"
              data-settings-search-key="settings.fonts.selectedFont"
              :aria-label="t('settings.fonts.selectedFont')"
              :title="selectedFont.name"
            >
              <SelectValue>
                <template v-if="isFetchingFonts">
                  <span class="fonts-loading">
                    {{ t('loadingDots') }}
                  </span>
                </template>
                <span
                  v-else
                  class="fonts-selected-name__wrapper"
                  :style="{ fontFamily: uiFontFamily(selectedFont.name) }"
                >
                  <span
                    class="fonts-selected-name"
                    :style="{ fontFamily: uiFontFamily(selectedFont.name) }"
                  >
                    {{ selectedFont?.name ?? defaultFont }}
                  </span>
                  <span class="fonts-selected-name--default">
                    <template v-if="isDefaultFont(selectedFont?.name)">
                      ({{ t('settings.fonts.defaultFont') }})
                    </template>
                  </span>
                </span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent class="fonts-select-content">
              <SelectItem
                v-for="font in fontOptions"
                :key="font.name"
                :value="font"
                :data-e2e-font-family="font.name"
                :disabled="font.name !== defaultFont && !fonts.some(item => item.name === font.name)"
              >
                <span
                  class="font-option-name"
                  :style="{ fontFamily: uiFontFamily(font.name) }"
                >
                  {{ font.name }}
                </span>
                <span
                  class="font-option-meta"
                  :style="{ fontFamily: uiFontFamily(font.name) }"
                >
                  {{ font.type }}
                  <template v-if="isDefaultFont(font.name)">
                    ({{ t('settings.fonts.defaultFont') }})
                  </template>
                </span>
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Tooltip>
          <TooltipTrigger as-child>
            <Button
              variant="outline"
              size="icon"
              :disabled="isFetchingFonts"
              :aria-label="t('settings.fonts.reFetchSystemFonts')"
              @click="fetchSystemFonts()"
            >
              <RefreshCwIcon class="fonts-action-icon" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {{ t('settings.fonts.reFetchSystemFonts') }}
          </TooltipContent>
        </Tooltip>
      </div>
      <p
        v-if="fontsFetchFailed || selectedFontUnavailable"
        class="fonts-status"
        role="status"
      >
        {{ t(fontsFetchFailed ? 'settings.fonts.fontsUnavailable' : 'settings.fonts.selectedUnavailable') }}
      </p>
      <p
        v-if="userSettingsStore.typographySaveFailed"
        class="fonts-status"
        role="alert"
      >
        {{ t('settings.fonts.saveFailed') }}
      </p>
      <label
        class="fonts-size-control"
        for="global-font-size"
      >
        <span>{{ t('settings.fonts.size') }}</span>
        <output for="global-font-size">{{ t('settings.fonts.sizeWithUnit', { size: fontSize }) }}</output>
        <input
          id="global-font-size"
          data-e2e-action="global-font-size"
          data-settings-search-key="settings.fonts.size"
          type="range"
          :min="MIN_UI_FONT_SIZE"
          :max="MAX_UI_FONT_SIZE"
          step="1"
          :value="fontSize"
          :aria-label="t('settings.fonts.size')"
          :aria-valuetext="t('settings.fonts.sizeWithUnit', { size: fontSize })"
          @input="setFontSize"
        >
      </label>
      <div
        class="fonts-preview"
        data-e2e-root="global-font-preview"
        :style="{ fontFamily: uiFontFamily(selectedFont.name) }"
      >
        <span class="fonts-preview__title">{{ t('settings.fonts.preview') }}</span>
        <span>{{ t('settings.fonts.previewText') }}</span>
        <span class="fonts-preview__sample">{{ t('settings.fonts.previewPath') }}</span>
      </div>
      <Button
        variant="outline"
        data-e2e-action="global-font-reset"
        @click="resetTypography"
      >
        <RotateCcwIcon class="fonts-action-icon" />
        {{ t('settings.fonts.resetTypography') }}
      </Button>
    </div>
  </SettingsItem>
</template>

<style scoped>
.fonts-settings {
  display: grid;
  width: 100%;
  min-width: 0;
  gap: 0.75rem;
}

.fonts-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.fonts-select-wrap {
  min-width: min(200px, 100%);
  max-width: 400px;
  flex: 1 1 200px;
}

.fonts-select-trigger {
  min-height: 2.5rem;
}

.fonts-select-content {
  max-height: 320px;
}

.fonts-loading {
  opacity: 0.8;
}

.fonts-selected-name {
  font-size: 0.875rem;

}

.fonts-selected-name--default {
  color: hsl(var(--muted-foreground) / 70%);
}

.fonts-action-icon {
  width: 1rem;
  height: 1rem;
}

.font-option-name {
  display: block;
  font-size: 0.875rem;

}

.font-option-meta {
  display: block;
  font-size: 0.75rem;
  opacity: 0.8;
}

.fonts-size-control {
  display: grid;
  align-items: center;
  font-size: 0.875rem;
  gap: 0.375rem;
  grid-template-columns: 1fr auto;
}

.fonts-size-control output {
  font-variant-numeric: tabular-nums;
}

.fonts-size-control input {
  width: 100%;
  accent-color: hsl(var(--primary));
  cursor: pointer;
  grid-column: 1 / -1;
}

.fonts-size-control input:focus-visible {
  outline: 2px solid hsl(var(--ring));
  outline-offset: 2px;
}

.fonts-preview {
  display: grid;
  padding: 0.75rem;
  border: 1px solid hsl(var(--border));
  border-radius: var(--radius-md);
  background-color: hsl(var(--background));
  font-size: 0.875rem;
  gap: 0.25rem;
  overflow-wrap: anywhere;
}

.fonts-preview__title,
.fonts-preview__sample,
.fonts-status {
  color: hsl(var(--muted-foreground));
  font-size: 0.75rem;
}
</style>
