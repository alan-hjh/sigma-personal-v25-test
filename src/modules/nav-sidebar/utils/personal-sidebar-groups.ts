// SPDX-License-Identifier: GPL-3.0-or-later
import type { DriveInfo } from '@/types/drive-info';

export function isRemoteDrive(drive: Pick<DriveInfo, 'drive_type'>): boolean {
  return ['network', 'wsl', 'cloud'].includes(drive.drive_type.toLowerCase());
}

// Only categorise existing configured directories; never fabricate paths or probe cloud providers.
export function appearsCloudDirectory(path: string): boolean {
  return path.split(/[\\/]/).some(part => /^(onedrive(?:\s+-\s+.+)?|dropbox|google drive|icloud drive|wps云盘)$/i.test(part));
}
