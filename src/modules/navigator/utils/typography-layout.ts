// SPDX-License-Identifier: GPL-3.0-or-later
import { uiFontScale } from '@/utils/ui-typography';

/** Preserve existing pointer targets at smaller text sizes; expand at larger ones. */
export function typographyRowHeight(baseHeight: number, fontSize: unknown): number {
  return Math.ceil(baseHeight * Math.max(1, uiFontScale(fontSize)));
}
