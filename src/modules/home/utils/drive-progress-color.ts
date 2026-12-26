// SPDX-License-Identifier: GPL-3.0-or-later

export const DEFAULT_DRIVE_PROGRESS_COLOR = '#82c9f6';
export const LOW_SPACE_PROGRESS_COLOR = '#ec8187';

export function normalizeProgressColor(value: unknown): string | undefined {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined;
}

export function driveColorKey(path: string): string {
  // Windows drive letters and UNC share paths are case insensitive.
  const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '') || '/';
  return /^(?:[a-z]:|\/\/)/i.test(normalized) ? normalized.toLowerCase() : normalized;
}

export function isDriveLowSpace(percentUsed: number, availableSpace?: number, totalSpace?: number): boolean {
  if (typeof totalSpace === 'number' && Number.isFinite(totalSpace) && totalSpace > 0
    && typeof availableSpace === 'number' && Number.isFinite(availableSpace) && availableSpace >= 0) {
    return availableSpace / totalSpace <= 0.15;
  }

  return percentUsed >= 85;
}

export function resolveDriveProgressColor(
  path: string,
  percentUsed: number,
  globalColor?: string,
  overrides?: Record<string, string>,
  availableSpace?: number,
  totalSpace?: number,
): string {
  if (isDriveLowSpace(percentUsed, availableSpace, totalSpace)) return LOW_SPACE_PROGRESS_COLOR;
  return normalizeProgressColor(overrides?.[driveColorKey(path)])
    ?? normalizeProgressColor(globalColor)
    ?? DEFAULT_DRIVE_PROGRESS_COLOR;
}
