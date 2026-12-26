// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { appearsCloudDirectory, isRemoteDrive } from '../personal-sidebar-groups';

describe('personal sidebar groups', () => {
  it('separates mounted network and WSL drives from local drives', () => {
    expect(isRemoteDrive({ drive_type: 'Network' })).toBe(true);
    expect(isRemoteDrive({ drive_type: 'WSL' })).toBe(true);
    expect(isRemoteDrive({ drive_type: 'Fixed' })).toBe(false);
  });
  it('categorises known configured cloud folders without inventing paths', () => {
    expect(appearsCloudDirectory('D:/OneDrive - Work/Docs')).toBe(true);
    expect(appearsCloudDirectory('C:/Users/FixtureUser/Dropbox')).toBe(true);
    expect(appearsCloudDirectory('D:/Documents/OneDrive-not-a-provider')).toBe(false);
    expect(appearsCloudDirectory('D:/Projects')).toBe(false);
  });
});
