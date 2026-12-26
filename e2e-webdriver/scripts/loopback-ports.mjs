// SPDX-License-Identifier: GPL-3.0-or-later
import net from 'node:net';

const HOST = '127.0.0.1';

function readPort(name, value, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^[1-9][0-9]{3,4}$/.test(value)) {
    throw new Error(`${name} must be an explicitly selected integer loopback port from 1024 through 65535.`);
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`${name} must be an explicitly selected integer loopback port from 1024 through 65535.`);
  }
  return port;
}

export function resolveWebDriverPorts(env = process.env) {
  const port = readPort('SFM_WEBDRIVER_PORT', env.SFM_WEBDRIVER_PORT, 4444);
  const nativePort = readPort('SFM_WEBDRIVER_NATIVE_PORT', env.SFM_WEBDRIVER_NATIVE_PORT, 4445);
  if (port === nativePort) throw new Error('WebDriver intermediary and native loopback ports must be distinct.');
  return { host: HOST, port, nativePort };
}

function assertPortAvailable(port) {
  return new Promise((resolve, reject) => {
    // A single bind/close at the nominated loopback port, not a network scan,
    // alternate-port search, listener takeover or system policy modification.
    const server = net.createServer(socket => socket.destroy());
    server.once('error', reject);
    server.listen({ host: HOST, port, exclusive: true }, () => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  });
}

export async function assertWebDriverPortsAvailable({ port, nativePort }) {
  for (const value of [port, nativePort]) {
    try {
      await assertPortAvailable(value);
    }
    catch (error) {
      throw new Error(`BLOCKED: nominated WebDriver loopback ${HOST}:${value} is not available (${error.code || error.message}). No automatic alternative port or termination of other processes.`, { cause: error });
    }
  }
}

export async function waitForWebDriverPortsReleased(ports, timeoutMs = 5000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    try {
      await assertWebDriverPortsAvailable(ports);
      return;
    }
    catch (error) {
      // Only wait for ordinary in-use teardown. Do not retry or evade an
      // access-policy denial, and do not choose a different port.
      if (error.cause?.code !== 'EADDRINUSE' || Date.now() >= end) throw error;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
  }
}
