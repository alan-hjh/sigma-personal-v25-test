// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { adaptiveTabUnitWidth, TAB_UNIT_MIN_WIDTH, TAB_UNIT_PREFERRED_WIDTH } from './tab-sizing';
describe('adaptive tabs', () => {
  it('keeps a roomy single tab and fits several within capacity', () => {
    expect(adaptiveTabUnitWidth(800, 1)).toBe(TAB_UNIT_PREFERRED_WIDTH);
    expect(adaptiveTabUnitWidth(640, 4)).toBe(150);
  });
  it('bounds minimum width for overflow scrolling', () => {
    expect(adaptiveTabUnitWidth(320, 20)).toBe(TAB_UNIT_MIN_WIDTH);
    expect(adaptiveTabUnitWidth(40, 1)).toBe(TAB_UNIT_MIN_WIDTH);
  });
});
