// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRIVE_PROGRESS_COLOR, LOW_SPACE_PROGRESS_COLOR, driveColorKey, resolveDriveProgressColor } from '../drive-progress-color';

describe('personal drive progress colors', () => {
  it('uses default, global and per-drive override in order', () => {
    expect(resolveDriveProgressColor('C:/', 40)).toBe(DEFAULT_DRIVE_PROGRESS_COLOR);
    expect(resolveDriveProgressColor('C:/', 40, '#aabbcc')).toBe('#aabbcc');
    expect(resolveDriveProgressColor('C:/', 40, '#aabbcc', { 'c:': '#c0ffee' })).toBe('#c0ffee');
  });
  it('gives low-space warning precedence including exactly fifteen percent free', () => {
    expect(resolveDriveProgressColor('C:/', 84.99, '#aabbcc')).toBe('#aabbcc');
    expect(resolveDriveProgressColor('C:/', 85, '#aabbcc', { 'c:': '#c0ffee' })).toBe(LOW_SPACE_PROGRESS_COLOR);
    expect(resolveDriveProgressColor('C:/', 100)).toBe(LOW_SPACE_PROGRESS_COLOR);
    // The native percent is rounded, so actual byte counts decide warnings.
    expect(resolveDriveProgressColor('C:/', 85, '#aabbcc', undefined, 151, 1000)).toBe('#aabbcc');
    expect(resolveDriveProgressColor('C:/', 85, '#aabbcc', undefined, 150, 1000)).toBe(LOW_SPACE_PROGRESS_COLOR);
  });
  it('normalizes drive roots and rejects invalid color strings', () => {
    expect(driveColorKey('C:\\')).toBe(driveColorKey('c:/'));
    expect(driveColorKey('/')).toBe('/');
    expect(resolveDriveProgressColor('C:/', 40, 'red', { 'c:': 'url(example)' })).toBe(DEFAULT_DRIVE_PROGRESS_COLOR);
  });
});
