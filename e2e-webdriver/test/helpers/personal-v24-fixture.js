// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const PREFIX = 'sigma-personal-v24-e2e-';
const normalize = value => String(value).replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();

function requireOrdinaryDirectory(target) {
  const metadata = fs.lstatSync(target);
  assert.ok(metadata.isDirectory() && !metadata.isSymbolicLink(), 'Expected an ordinary authorized fixture directory.');
}

export function createPersonalFixture(parent = os.tmpdir()) {
  assert.ok(path.isAbsolute(parent), 'Fixture parent must be absolute.');
  requireOrdinaryDirectory(parent);
  const parentReal = fs.realpathSync.native(parent);
  const root = fs.mkdtempSync(path.join(parent, PREFIX));
  const rootReal = fs.realpathSync.native(root);
  const createdNames = new Set();
  const directories = [];

  function assertOwnRoot() {
    requireOrdinaryDirectory(root);
    const resolved = fs.realpathSync.native(root);
    const relative = path.relative(parentReal, resolved);
    assert.ok(normalize(rootReal) === normalize(resolved)
      && relative.startsWith(PREFIX) && !relative.includes(path.sep)
      && !path.isAbsolute(relative), 'Refusing fixture operation outside the exact new test directory.');
  }

  function ensureInside(relative) {
    assertOwnRoot();
    assert.ok(typeof relative === 'string' && relative && !path.isAbsolute(relative), 'Invalid test relative path.');
    const target = path.resolve(root, relative);
    const actualRelative = path.relative(root, target);
    assert.ok(actualRelative && !actualRelative.startsWith('..') && !path.isAbsolute(actualRelative),
      'Refusing fixture operation outside the new test directory.');

    // Verify all existing ancestors are the fixture's own ordinary folders.
    let current = path.dirname(target);
    while (normalize(current) !== normalize(root)) {
      requireOrdinaryDirectory(current);
      current = path.dirname(current);
    }
    return target;
  }

  function createDirectory(relative) {
    const target = ensureInside(relative);
    fs.mkdirSync(target);
    directories.push(relative);
    return target;
  }

  function createFile(relative, content) {
    const target = ensureInside(relative);
    fs.writeFileSync(target, content, { flag: 'wx' });
    createdNames.add(relative);
    return target;
  }

  function overwriteFile(relative, content) {
    assert.ok(createdNames.has(relative), 'Can modify only a file created by this fixture.');
    const target = ensureInside(relative);
    const metadata = fs.lstatSync(target);
    assert.ok(metadata.isFile() && !metadata.isSymbolicLink(), 'Fixture file is no longer ordinary.');
    fs.writeFileSync(target, content);
    return target;
  }

  function cleanup() {
    assertOwnRoot();
    // Deliberately no recursive delete. Unexpected files or changed folders
    // are left in place and surfaced as a failure rather than removed.
    for (const relative of createdNames) {
      const target = ensureInside(relative);
      let metadata;
      try {
        metadata = fs.lstatSync(target);
      }
      catch (error) {
        if (error.code === 'ENOENT') continue;
        throw error;
      }
      assert.ok(metadata.isFile() && !metadata.isSymbolicLink(), 'Refusing cleanup of a replaced fixture item.');
      fs.unlinkSync(target);
    }
    for (const relative of [...directories].reverse()) {
      const target = ensureInside(relative);
      requireOrdinaryDirectory(target);
      fs.rmdirSync(target);
    }
    fs.rmdirSync(root);
  }

  try {
    const left = createDirectory('left');
    const right = createDirectory('right');
    const nested = createDirectory(path.join('left', 'nested'));
    const errorFolder = createDirectory('locked-case');
    const alpha = createFile(path.join('left', 'ABC-中文.txt'), Buffer.from('abc'));
    const beta = createFile(path.join('left', 'Beta.txt'), Buffer.from('fixture only'));
    const empty = createFile(path.join('left', 'Empty.txt'), Buffer.alloc(0));
    const nestedFile = createFile(path.join('left', 'nested', 'Nested.txt'), Buffer.from('nested only'));
    const rightFile = createFile(path.join('right', 'Right.txt'), Buffer.from('right pane'));
    const lockedFile = createFile(path.join('locked-case', 'Locked.txt'), Buffer.from('exclusive fixture'));

    return {
      root, left, right, nested, errorFolder,
      alpha, beta, empty, nestedFile, rightFile, lockedFile,
      createFile, overwriteFile, cleanup,
    };
  }
  catch (error) {
    try {
      cleanup();
    }
    catch (cleanupError) {
      console.warn('Incomplete fixture preserved:', cleanupError.message);
    }
    throw error;
  }
}

export function md5Of(value) {
  return crypto.createHash('md5').update(value).digest('hex');
}

export function authorizedNetworkParent(kind) {
  // Explicit authorization is required. No drive is mapped, no SMB share is
  // created, no credentials are read. Missing opt-in is a Mocha skip.
  const envName = kind === 'mapped'
    ? 'SFM_E2E_MAPPED_FIXTURE_ROOT'
    : 'SFM_E2E_UNC_FIXTURE_ROOT';
  const candidate = process.env[envName];
  if (!candidate || process.env.SFM_E2E_NETWORK_FIXTURE_AUTHORIZED !== '1') return null;

  assert.equal(process.platform, 'win32', 'Network fixture must run in the authorized Windows test session.');
  if (kind === 'mapped') {
    assert.match(candidate, /^[A-Za-z]:[\\/]/, 'Mapped fixture requires an existing mapped drive path.');
    const drive = candidate.slice(0, 2);
    const netExecutable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'net.exe');
    // `net use X:` without a remote path only queries that one connection.
    // Never pass a share path, username, password, /add, or /delete.
    const mapping = spawnSync(netExecutable, ['use', drive], {
      stdio: 'ignore', timeout: 15000, windowsHide: true, shell: false,
    });
    assert.equal(mapping.status, 0, 'The nominated drive is not a verified pre-existing mapping in this session.');
  }
  else {
    assert.match(candidate, /^\\\\[^\\]+\\[^\\]+(?:\\|$)/, 'UNC fixture requires an existing server/share directory.');
  }
  assert.ok(path.isAbsolute(candidate), 'Network fixture root must be an existing absolute directory.');
  requireOrdinaryDirectory(candidate);

  return candidate;
}

// A controlled read failure using a file created by the test: ordinary
// visible file, but Windows FileShare.None denies any content reader. No ACL,
// registry, mapping or permission changes.
export async function lockSyntheticWindowsFile(filePath, fixtureRoot) {
  assert.equal(process.platform, 'win32');
  assert.ok(path.isAbsolute(filePath));
  requireOrdinaryDirectory(fixtureRoot);
  const relative = path.relative(fs.realpathSync.native(fixtureRoot), fs.realpathSync.native(filePath));
  assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative), 'Refusing to lock a nonfixture file.');
  const metadata = fs.lstatSync(filePath);
  assert.ok(metadata.isFile() && !metadata.isSymbolicLink());

  const powerShell = path.join(
    process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe',
  );
  const child = spawn(powerShell, [
    '-NoProfile', '-NonInteractive', '-Command',
    '$ErrorActionPreference = "Stop"; '
      + '$stream = [IO.File]::Open($env:SFM_V23_SYNTHETIC_LOCK_TARGET, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::None); '
      + 'try { [Console]::WriteLine("LOCKED"); [Console]::Out.Flush(); [void][Console]::ReadLine() } finally { $stream.Dispose() }',
  ], {
    env: { ...process.env, SFM_V23_SYNTHETIC_LOCK_TARGET: filePath },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    shell: false,
  });

  // Prevent broken stdin pipe from becoming an uncaught exception.
  child.stdin.on('error', () => {});
  child.stderr.resume();

  try {
    await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(new Error('Timed out establishing synthetic exclusive file lock.')), 15000);
      child.stdout.on('data', chunk => {
        output += chunk.toString();
        if (output.split(/\r?\n/).includes('LOCKED')) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`Synthetic file lock process exited: ${code}`)); });
    });
  }
  catch (error) {
    if (child.exitCode === null) child.kill();
    throw error;
  }

  return async () => {
    if (child.exitCode !== null) return;
    child.stdin.end('\n');
    await new Promise(resolve => {
      const timer = setTimeout(() => {
        if (child.exitCode === null) child.kill();
        resolve();
      }, 5000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
    });
  };
}
