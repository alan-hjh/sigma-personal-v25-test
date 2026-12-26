// SPDX-License-Identifier: GPL-3.0-or-later
export const DIRECTORY_COLUMN_DEFAULT_WIDTH = 220;
export const DIRECTORY_COLUMN_MIN_WIDTH = 120;
export const DIRECTORY_COLUMN_MAX_WIDTH = 600;
const MAX_WIDTHS = 128;

export function clampDirectoryColumnWidth(width: unknown): number {
  return typeof width === 'number' && Number.isFinite(width)
    ? Math.round(Math.max(DIRECTORY_COLUMN_MIN_WIDTH, Math.min(DIRECTORY_COLUMN_MAX_WIDTH, width)))
    : DIRECTORY_COLUMN_DEFAULT_WIDTH;
}

export function withDirectoryColumnWidth(widths: Record<string, number>, path: string, width: number): Record<string, number> {
  const retained = Object.entries(widths).filter(([key]) => key !== path && key.length <= 32767).slice(-(MAX_WIDTHS - 1));
  return Object.fromEntries([...retained, [path, clampDirectoryColumnWidth(width)]]);
}

export function fitDirectoryColumnWidth(titles: readonly string[], measure: (text: string) => number): number {
  let width = DIRECTORY_COLUMN_MIN_WIDTH;

  for (const title of titles) {
    width = Math.max(width, measure(title) + 44);
    if (width >= DIRECTORY_COLUMN_MAX_WIDTH) break;
  }

  return clampDirectoryColumnWidth(width);
}
