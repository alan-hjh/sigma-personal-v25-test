<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { FolderOpenIcon, KeyboardIcon, RotateCcwIcon, RefreshCwIcon } from '@lucide/vue';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toaster';
import { SettingsItem } from '@/modules/settings';
import SettingsAvailabilityBadge from '@/modules/settings/ui/availability-badge.vue';
import { useI18n } from 'vue-i18n';
import { usePlatformStore } from '@/stores/runtime/platform';
import { useSettingsStore } from '@/stores/runtime/settings';
import {
  getPersonalShellIntegrationStatus,
  setPersonalShellIntegration,
  restoreAllPersonalShellIntegration,
  openPersonalWindowsExplorer,
  type PersonalShellFeatureStatus,
  type PersonalShellIntegrationFeature,
  type PersonalShellIntegrationStatus,
} from '@/utils/default-file-manager';

const { t } = useI18n();
const platformStore = usePlatformStore();
const settingsStore = useSettingsStore();
const status = ref<PersonalShellIntegrationStatus | null>(null);
const loading = ref(false);
const applying = ref(false);
const openingExplorer = ref(false);
const readFailed = ref(false);
const operationFailed = ref<string | null>(null);
let mounted = false;

const features = [
  {
    key: 'folderDefault',
    switchId: 'default-file-manager',
    restoreId: 'personal-restore-folder-default',
    titleKey: 'settings.experimental.personalShell.folderTitle',
    descriptionKey: 'settings.experimental.personalShell.folderDescription',
    confirmKey: 'settings.experimental.personalShell.confirmFolder',
  },
  {
    key: 'contextMenu',
    switchId: 'personal-directory-verb',
    restoreId: 'personal-restore-directory-verb',
    titleKey: 'settings.experimental.personalShell.contextTitle',
    descriptionKey: 'settings.experimental.personalShell.contextDescription',
    confirmKey: 'settings.experimental.personalShell.confirmContext',
  },
] as const;

const busy = computed(() => loading.value || applying.value);

function featureStatus(feature: PersonalShellIntegrationFeature): PersonalShellFeatureStatus | undefined {
  return status.value?.[feature];
}

function canEnable(feature: PersonalShellIntegrationFeature): boolean {
  const current = featureStatus(feature);
  return !!current && current.state === 'notRegistered' && current.available
    && !current.enabled && !current.recoveryAvailable;
}

function canRestore(feature: PersonalShellIntegrationFeature): boolean {
  const current = featureStatus(feature);
  return !!current && current.recoveryAvailable
    && (current.state === 'registered' || current.state === 'recoveryRequired');
}

const canRestoreAll = computed(() => features.some(feature => canRestore(feature.key)));

function canToggle(feature: PersonalShellIntegrationFeature): boolean {
  const current = featureStatus(feature);
  if (!current || busy.value) return false;
  // The separate recovery button is the explicit entry point for an interrupted
  // or moved-target registration. The normal switch is not optimistic.
  return canEnable(feature) || (current.state === 'registered' && canRestore(feature));
}

function stateLabel(feature: PersonalShellIntegrationFeature): string {
  if (loading.value) return t('settings.experimental.personalShell.checking');
  const state = featureStatus(feature)?.state;
  if (!state) return t('settings.experimental.personalShell.unknown');

  switch (state) {
    case 'registered':
      return t('settings.experimental.personalShell.registered');
    case 'notRegistered':
      return t('settings.experimental.personalShell.notRegistered');
    case 'recoveryRequired':
      return t('settings.experimental.personalShell.recoveryRequired');
    case 'conflict':
      return t('settings.experimental.personalShell.conflict');
    case 'unsupported':
      return t('settings.experimental.personalShell.unsupported');
  }
}

async function readStatus(): Promise<void> {
  if (!platformStore.isWindows || loading.value || applying.value) return;
  loading.value = true;
  readFailed.value = false;

  try {
    status.value = await getPersonalShellIntegrationStatus();
  }
  catch (error) {
    status.value = null;
    readFailed.value = true;
    console.error('Could not verify shell integration status:', error);
  }
  finally {
    loading.value = false;
  }
}

function onVisibilityChange() {
  if (document.visibilityState === 'visible') void readStatus();
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function runMutation(action: () => Promise<PersonalShellIntegrationStatus>, confirmation?: string) {
  if (!platformStore.isWindows || busy.value) return;
  // Hold the same lock while the confirmation is open; focus/visibility events
  // must not race a confirmed write or replace its returned native status.
  applying.value = true;
  let failed = false;

  try {
    if (confirmation && !window.confirm(confirmation)) return;
    operationFailed.value = null;
    status.value = await action();
  }
  catch (error) {
    status.value = null;
    operationFailed.value = errorText(error);
    failed = true;
    toast.error(t('settings.experimental.personalShell.changeFailed'));
  }
  finally {
    applying.value = false;
  }

  // A failed call may have left a durable pending recovery record. Reread
  // instead of displaying the old value or presuming restoration succeeded.
  if (failed && mounted) await readStatus();
}

async function onToggle(feature: typeof features[number], enabled: boolean) {
  if (busy.value || !canToggle(feature.key)) return;

  if (enabled && canEnable(feature.key)) {
    await runMutation(() => setPersonalShellIntegration(feature.key, true), t(feature.confirmKey));
  }
  else if (!enabled && featureStatus(feature.key)?.state === 'registered' && canRestore(feature.key)) {
    await runMutation(() => setPersonalShellIntegration(feature.key, false));
  }
}

async function restoreFeature(feature: PersonalShellIntegrationFeature) {
  if (busy.value || !canRestore(feature)) return;
  await runMutation(() => setPersonalShellIntegration(feature, false));
}

async function restoreAll() {
  if (busy.value || !canRestoreAll.value) return;
  await runMutation(restoreAllPersonalShellIntegration, t('settings.experimental.personalShell.confirmRestoreAll'));
}

async function onOpenExplorer() {
  if (!platformStore.isWindows || openingExplorer.value) return;
  openingExplorer.value = true;

  try {
    await openPersonalWindowsExplorer();
  }
  catch (error) {
    toast.error(errorText(error));
  }
  finally {
    openingExplorer.value = false;
  }
}

function openShortcutSettings() {
  settingsStore.clearSearch();
  settingsStore.setCurrentTab('shortcuts');
}

onMounted(() => {
  mounted = true;
  if (!platformStore.isWindows) return;
  window.addEventListener('focus', readStatus);
  document.addEventListener('visibilitychange', onVisibilityChange);
  void readStatus();
});

onUnmounted(() => {
  mounted = false;
  window.removeEventListener('focus', readStatus);
  document.removeEventListener('visibilitychange', onVisibilityChange);
});
</script>

<template>
  <div
    v-if="platformStore.isWindows"
    class="personal-system-integration"
    data-e2e-root="personal-shell-integration"
  >
    <div class="personal-system-integration__notice">
      <p>{{ t('settings.experimental.personalShell.warning') }}</p>
      <p>{{ t('settings.experimental.personalShell.scope') }}</p>
      <div class="personal-system-integration__refresh">
        <Button
          id="personal-integration-refresh"
          variant="outline"
          :disabled="busy"
          @click="readStatus()"
        >
          <RefreshCwIcon :size="16" />
          {{ t('settings.experimental.personalShell.refresh') }}
        </Button>
        <span
          v-if="readFailed"
          class="personal-system-integration__error"
          role="alert"
        >{{ t('settings.experimental.personalShell.unknown') }}</span>
        <span
          v-if="operationFailed"
          class="personal-system-integration__error"
          role="alert"
        >{{ t('settings.experimental.personalShell.changeFailed') }}: {{ operationFailed }}</span>
      </div>
    </div>
    <SettingsItem
      v-for="feature in features"
      :key="feature.key"
      :title="t(feature.titleKey)"
      :description="t(feature.descriptionKey)"
      :icon="FolderOpenIcon"
    >
      <template #title-suffix>
        <span
          :data-e2e-status="feature.key"
          :data-state="loading ? 'checking' : featureStatus(feature.key)?.state ?? 'unknown'"
          role="status"
        >
          <SettingsAvailabilityBadge>{{ stateLabel(feature.key) }}</SettingsAvailabilityBadge>
        </span>
      </template>
      <div class="personal-system-integration__controls">
        <Switch
          :id="feature.switchId"
          :aria-label="t(feature.titleKey)"
          :model-value="featureStatus(feature.key)?.enabled ?? false"
          :disabled="!canToggle(feature.key)"
          @update:model-value="onToggle(feature, $event)"
        />
        <Button
          :id="feature.restoreId"
          variant="outline"
          :disabled="busy || !canRestore(feature.key)"
          @click="restoreFeature(feature.key)"
        >
          {{ t('settings.experimental.personalShell.restoreFeature') }}
        </Button>
      </div>
      <template
        v-if="featureStatus(feature.key)"
        #nested
      >
        <div class="personal-system-integration__detail">
          <p>{{ featureStatus(feature.key)?.detail }}</p>
          <p v-if="featureStatus(feature.key)?.state === 'recoveryRequired'">
            {{ t('settings.experimental.personalShell.recoveryHint') }}
          </p>
          <div v-if="featureStatus(feature.key)?.registeredTarget">
            <span>{{ t('settings.experimental.personalShell.registeredTarget') }}</span>
            <code :title="featureStatus(feature.key)?.registeredTarget ?? undefined">{{ featureStatus(feature.key)?.registeredTarget }}</code>
          </div>
        </div>
      </template>
    </SettingsItem>
    <SettingsItem
      :title="t('settings.experimental.personalShell.restoreAllTitle')"
      :description="t('settings.experimental.personalShell.restoreAllDescription')"
      :icon="RotateCcwIcon"
    >
      <Button
        id="personal-restore-all"
        variant="secondary"
        :disabled="busy || !canRestoreAll"
        @click="restoreAll"
      >
        {{ t('settings.experimental.personalShell.restoreAllTitle') }}
      </Button>
    </SettingsItem>
    <SettingsItem
      :title="t('settings.experimental.personalShell.explorerTitle')"
      :description="t('settings.experimental.personalShell.explorerDescription')"
      :icon="FolderOpenIcon"
    >
      <Button
        id="personal-open-windows-explorer"
        variant="secondary"
        :disabled="openingExplorer"
        @click="onOpenExplorer"
      >
        {{ t('settings.experimental.personalShell.explorerButton') }}
      </Button>
    </SettingsItem>
    <SettingsItem
      :title="t('settings.experimental.personalShell.winETitle')"
      :description="t('settings.experimental.personalShell.winEDescription')"
      :icon="KeyboardIcon"
    >
      <template #title-suffix>
        <SettingsAvailabilityBadge>{{ t('settings.experimental.personalShell.unsupported') }}</SettingsAvailabilityBadge>
      </template>
      <Switch
        id="personal-win-e-integration"
        :aria-label="t('settings.experimental.personalShell.winETitle')"
        :model-value="false"
        disabled
      />
    </SettingsItem>
    <SettingsItem
      :title="t('settings.experimental.personalShell.shortcutTitle')"
      :description="t('settings.experimental.personalShell.shortcutDescription')"
      :icon="KeyboardIcon"
    >
      <Button
        id="personal-global-shortcut-settings"
        variant="outline"
        @click="openShortcutSettings"
      >
        {{ t('settings.experimental.personalShell.shortcutButton') }}
      </Button>
    </SettingsItem>
  </div>
</template>

<style scoped>
.personal-system-integration {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.personal-system-integration__notice {
  display: grid;
  padding: 1rem;
  border: 1px solid hsl(var(--border));
  border-radius: var(--radius);
  background: hsl(var(--card));
  font-size: 0.875rem;
  gap: 0.5rem;
}

.personal-system-integration__controls,
.personal-system-integration__refresh {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
}

.personal-system-integration__detail {
  display: grid;
  min-width: 0;
  padding: 0.75rem 1rem;
  border-top: 1px solid hsl(var(--border));
  color: hsl(var(--muted-foreground));
  font-size: 0.8125rem;
  gap: 0.375rem;
  overflow-wrap: anywhere;
}

.personal-system-integration__detail code {
  display: block;
  font-size: 0.8125rem;
  white-space: normal;
}

.personal-system-integration__error {
  color: hsl(var(--destructive));
  overflow-wrap: anywhere;
}
</style>
