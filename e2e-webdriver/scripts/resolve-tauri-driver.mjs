// SPDX-License-Identifier: GPL-3.0-or-later

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function resolveTauriDriverPath(explicitPath = process.env.SFM_TAURI_DRIVER_PATH) {
  const defaultName = process.platform === 'win32' ? 'tauri-driver.exe' : 'tauri-driver';
  if (explicitPath === undefined) return path.join(os.homedir(), '.cargo', 'bin', defaultName);

  if (typeof explicitPath !== 'string' || !path.isAbsolute(explicitPath)
    || (process.platform === 'win32' && /^[\\/](?![\\/])/.test(explicitPath))) {
    throw new Error('SFM_TAURI_DRIVER_PATH must be a fully qualified absolute path to a trusted tauri-driver executable.');
  }

  let metadata;
  try {
    metadata = fs.lstatSync(explicitPath);
  }
  catch {
    throw new Error('SFM_TAURI_DRIVER_PATH does not identify an accessible executable file.');
  }

  if (!metadata.isFile() || metadata.isSymbolicLink()
    || (process.platform === 'win32' && path.extname(explicitPath).toLowerCase() !== '.exe')) {
    throw new Error('SFM_TAURI_DRIVER_PATH must identify an ordinary executable file, not a link or directory.');
  }

  return path.resolve(explicitPath);
}
