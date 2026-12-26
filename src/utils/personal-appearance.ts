// SPDX-License-Identifier: GPL-3.0-or-later

import type { PersonalAppearanceSettings } from '@/types/user-settings';

export const PERSONAL_DRIVE_COLOR = '#82c9f6';
export const PERSONAL_SIDEBAR_WIDTH = 220;
export const PERSONAL_DIRECTORY_COLUMN_WIDTH = 220;
const MAX_PERSONAL_ENTRIES = 512;

export function createDefaultPersonalAppearance(): PersonalAppearanceSettings {
  return {
    sidebarWidthPx: PERSONAL_SIDEBAR_WIDTH,
    sidebarCollapsed: false,
    pinnedOrder: [],
    hiddenPinnedDirectoryIds: [],
    driveColor: PERSONAL_DRIVE_COLOR,
    driveOverrides: {},
    directoryColumnWidths: {},
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function normalizedNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, Math.round(value)))
    : fallback;
}

function isSafeSettingKey(key: string) {
  return key.length > 0 && key.length <= 4096
    && key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function normalizedIds(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((id): id is string => typeof id === 'string' && isSafeSettingKey(id)))].slice(0, MAX_PERSONAL_ENTRIES)
    : [];
}

/** Accept only literal colors, never CSS expressions, URLs or arbitrary style values. */
function normalizedColor(value: unknown): string | null {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;
}

export function normalizePersonalAppearance(value: unknown): PersonalAppearanceSettings {
  const defaults = createDefaultPersonalAppearance();
  const source = asRecord(value);
  const driveOverrides = Object.fromEntries(
    Object.entries(asRecord(source.driveOverrides)).slice(0, MAX_PERSONAL_ENTRIES)
      .filter(([key, item]) => isSafeSettingKey(key) && normalizedColor(item) !== null)
      .map(([key, item]) => [key, normalizedColor(item)!]),
  );
  const directoryColumnWidths = Object.fromEntries(
    Object.entries(asRecord(source.directoryColumnWidths)).slice(0, MAX_PERSONAL_ENTRIES)
      .filter(([key, item]) => isSafeSettingKey(key) && typeof item === 'number' && Number.isFinite(item))
      .map(([key, item]) => [key, normalizedNumber(item, PERSONAL_DIRECTORY_COLUMN_WIDTH, 120, 800)]),
  );

  return {
    sidebarWidthPx: normalizedNumber(source.sidebarWidthPx, defaults.sidebarWidthPx, 145, 440),
    sidebarCollapsed: source.sidebarCollapsed === true,
    pinnedOrder: normalizedIds(source.pinnedOrder),
    hiddenPinnedDirectoryIds: normalizedIds(source.hiddenPinnedDirectoryIds),
    driveColor: normalizedColor(source.driveColor) ?? defaults.driveColor,
    driveOverrides,
    directoryColumnWidths,
  };
}
