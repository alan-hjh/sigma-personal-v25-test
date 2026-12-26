// SPDX-License-Identifier: GPL-3.0-or-later
import { isVirtualDirectoryPath } from '@/utils/virtual-path-constants';

export const DEFAULT_SIDEBAR_WIDTH = 220;
export const MIN_SIDEBAR_WIDTH = 145;
export const MAX_SIDEBAR_WIDTH = 440;
export const COLLAPSED_SIDEBAR_WIDTH = 48;

export function clampSidebarWidth(width: number, viewportWidth: number): number {
  const max = Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, viewportWidth - 280));
  const safeWidth = Number.isFinite(width) ? width : DEFAULT_SIDEBAR_WIDTH;
  return Math.min(max, Math.max(MIN_SIDEBAR_WIDTH, Math.round(safeWidth)));
}

export function orderPinnedItems<T extends { key: string }>(items: T[], order: string[]): T[] {
  const ranks = new Map(order.map((key, index) => [key, index]));
  return [...items].sort((a, b) =>
    (ranks.get(a.key) ?? Number.MAX_SAFE_INTEGER) - (ranks.get(b.key) ?? Number.MAX_SAFE_INTEGER));
}

export function reorderPinnedItems(keys: string[], source: string, target: string): string[] {
  if (source === target || !keys.includes(source) || !keys.includes(target)) return [...keys];
  const targetIndex = keys.indexOf(target);
  const result = keys.filter(key => key !== source);
  result.splice(targetIndex, 0, source);
  return result;
}

export function canPinDirectory(entry: {
  path: string;
  is_dir: boolean;
  is_file: boolean;
} | null): boolean {
  return Boolean(entry?.path && entry.is_dir && !entry.is_file && !isVirtualDirectoryPath(entry.path));
}

export function pinPathKey(path: string, isWindows: boolean): string {
  const normalized = (isWindows ? path.replace(/\\/g, '/') : path).replace(/\/+$/, '') || '/';
  return isWindows ? normalized.toLowerCase() : normalized;
}
