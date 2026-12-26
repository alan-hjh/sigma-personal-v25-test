// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { resolveTauriDriverPath } from './resolve-tauri-driver.mjs';

test('explicit driver path is a fully qualified existing ordinary file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sigma-v22-driver-test-'));
  const target = path.join(root, 'test-driver.exe');
  const linked = path.join(root, 'link.exe');

  try {
    fs.writeFileSync(target, 'not executable; resolver validation only', { flag: 'wx' });
    assert.equal(resolveTauriDriverPath(target), target);

    assert.throws(() => resolveTauriDriverPath('test-driver.exe'), /absolute path/);
    assert.throws(() => resolveTauriDriverPath(''), /absolute path/);
    assert.throws(() => resolveTauriDriverPath(path.join(root, 'missing.exe')), /accessible executable/);
    assert.throws(() => resolveTauriDriverPath(root), /ordinary executable/);

    // No symlink privilege is needed on Linux; on Windows this case is tested
    // only if the test runner is already allowed to create ordinary symlinks.
    try {
      fs.symlinkSync(target, linked, 'file');
    }
    catch (error) {
      if (process.platform !== 'win32' || !['EPERM', 'EACCES'].includes(error.code)) throw error;
    }
    if (fs.existsSync(linked)) {
      assert.throws(() => resolveTauriDriverPath(linked), /ordinary executable/);
      fs.unlinkSync(linked);
    }
  }
  finally {
    // Only remove the exact entries created by this test, not a recursive tree.
    if (fs.existsSync(target)) fs.unlinkSync(target);
    if (fs.existsSync(linked)) fs.unlinkSync(linked);
    fs.rmdirSync(root);
  }
});
