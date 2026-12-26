// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { once } from 'node:events';
import {
  assertWebDriverPortsAvailable, resolveWebDriverPorts, waitForWebDriverPortsReleased,
} from './loopback-ports.mjs';

test('defaults preserve the two ports and accept only distinct explicit nonprivileged integers', () => {
  assert.deepEqual(resolveWebDriverPorts({}), { host: '127.0.0.1', port: 4444, nativePort: 4445 });
  assert.deepEqual(resolveWebDriverPorts({ SFM_WEBDRIVER_PORT: '14444', SFM_WEBDRIVER_NATIVE_PORT: '14445' }), {
    host: '127.0.0.1', port: 14444, nativePort: 14445,
  });
  for (const value of ['0', '80', '1023', ' 4444', '4444 ', '0x115c', '65536', 'NaN', '', '1.2', '4444;cmd']) {
    assert.throws(() => resolveWebDriverPorts({ SFM_WEBDRIVER_PORT: value }));
  }
  assert.throws(() => resolveWebDriverPorts({ SFM_WEBDRIVER_PORT: '4445' }), /distinct/);
});

test('loopback probe blocks on a test-owned occupied port and succeeds once it is released', async () => {
  const owned = net.createServer();
  const other = net.createServer();
  try {
    owned.listen({ host: '127.0.0.1', port: 0 });
    await once(owned, 'listening');
    other.listen({ host: '127.0.0.1', port: 0 });
    await once(other, 'listening');
    const ports = { port: owned.address().port, nativePort: other.address().port };
    await new Promise(resolve => other.close(resolve));
    await assert.rejects(assertWebDriverPortsAvailable(ports), /BLOCKED: nominated WebDriver loopback/);
    const released = once(owned, 'close');
    setTimeout(() => owned.close(), 100);
    await waitForWebDriverPortsReleased(ports);
    await released;
    await assertWebDriverPortsAvailable(ports);
  }
  finally {
    if (owned.listening) await new Promise(resolve => owned.close(resolve));
    if (other.listening) await new Promise(resolve => other.close(resolve));
  }
});
