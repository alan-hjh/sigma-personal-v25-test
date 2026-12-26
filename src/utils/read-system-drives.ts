// SPDX-License-Identifier: GPL-3.0-or-later
import { invoke } from '@tauri-apps/api/core';
import type { DriveInfo } from '@/types/drive-info';

// Sidebar, Locations pane and directory tree can request the same native
// drive enumeration simultaneously. Share only in-flight results, never
// persist them or return stale results to subsequent refresh requests.
let inFlight: Promise<DriveInfo[]> | null = null;

export function readSystemDrives(): Promise<DriveInfo[]> {
  if (!inFlight) {
    const request = invoke<DriveInfo[]>('get_system_drives');
    inFlight = request.finally(() => {
      inFlight = null;
    });
  }

  return inFlight;
}
