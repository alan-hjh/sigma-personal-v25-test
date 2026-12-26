// SPDX-License-Identifier: GPL-3.0-or-later
export const TAB_UNIT_PREFERRED_WIDTH = 208;
export const TAB_UNIT_MIN_WIDTH = 104;
export const TAB_RAIL_RESERVE_WIDTH = 40;

export function adaptiveTabUnitWidth(availableWidth: number, segments: number): number {
  const fit = Math.floor((availableWidth - TAB_RAIL_RESERVE_WIDTH) / Math.max(1, segments));
  return Math.max(TAB_UNIT_MIN_WIDTH, Math.min(TAB_UNIT_PREFERRED_WIDTH, fit));
}
