// SPDX-License-Identifier: GPL-3.0-or-later

import { invoke } from '@tauri-apps/api/core';

export type PersonalShellIntegrationFeature = 'folderDefault' | 'contextMenu';
export type PersonalShellIntegrationState
  = 'notRegistered' | 'registered' | 'recoveryRequired' | 'conflict' | 'unsupported';

export interface PersonalShellFeatureStatus {
  available: boolean;
  enabled: boolean;
  recoveryAvailable: boolean;
  state: PersonalShellIntegrationState;
  detail: string;
  registeredTarget?: string | null;
}

export type PersonalShellIntegrationStatus = Record<PersonalShellIntegrationFeature, PersonalShellFeatureStatus>;

const states: readonly PersonalShellIntegrationState[] = [
  'notRegistered', 'registered', 'recoveryRequired', 'conflict', 'unsupported',
];

function isFeatureStatus(value: unknown): value is PersonalShellFeatureStatus {
  if (!value || typeof value !== 'object') return false;
  const status = value as Record<string, unknown>;
  return typeof status.available === 'boolean'
    && typeof status.enabled === 'boolean'
    && typeof status.recoveryAvailable === 'boolean'
    && typeof status.state === 'string'
    && states.includes(status.state as PersonalShellIntegrationState)
    && typeof status.detail === 'string' && status.detail.trim().length > 0
    && (status.registeredTarget == null || typeof status.registeredTarget === 'string')
    && (status.state !== 'notRegistered' || !status.enabled)
    && (status.state !== 'registered' || status.enabled);
}

/** Unknown/malformed native states are never treated as available to write. */
function verifiedStatus(value: unknown): PersonalShellIntegrationStatus {
  if (!value || typeof value !== 'object') throw new Error('Invalid shell integration status');
  const candidate = value as Record<string, unknown>;

  if (!isFeatureStatus(candidate.folderDefault) || !isFeatureStatus(candidate.contextMenu)) {
    throw new Error('Invalid shell integration status');
  }

  return {
    folderDefault: candidate.folderDefault,
    contextMenu: candidate.contextMenu,
  };
}

export async function getPersonalShellIntegrationStatus(): Promise<PersonalShellIntegrationStatus> {
  return verifiedStatus(await invoke<unknown>('personal_shell_integration_status'));
}

export async function setPersonalShellIntegration(
  feature: PersonalShellIntegrationFeature,
  enabled: boolean,
): Promise<PersonalShellIntegrationStatus> {
  if ((feature !== 'folderDefault' && feature !== 'contextMenu') || typeof enabled !== 'boolean') {
    throw new Error('Invalid shell integration request');
  }

  return verifiedStatus(await invoke<unknown>('personal_shell_integration_set', {
    feature,
    enabled,
  }));
}

export async function restoreAllPersonalShellIntegration(): Promise<PersonalShellIntegrationStatus> {
  return verifiedStatus(await invoke<unknown>('personal_shell_integration_restore_all'));
}

/** Opens Windows Explorer directly; does not register or restore associations. */
export async function openPersonalWindowsExplorer(): Promise<void> {
  await invoke<void>('open_personal_windows_explorer');
}
