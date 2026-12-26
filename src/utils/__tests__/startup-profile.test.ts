// SPDX-License-Identifier: GPL-3.0-or-later
import {
  beforeEach, afterEach, describe, expect, it, vi,
} from 'vitest';

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));

describe('startup first real pane timing', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    invokeMock.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('avoids reporting cached/inactive/stale pane callbacks and records only the first current painted pane', async () => {
    const { markFirstPaneSettled } = await import('../startup-profile');
    let current = true;
    markFirstPaneSettled(true, () => false);
    markFirstPaneSettled(true, () => current);
    current = false;
    await vi.runAllTimersAsync();
    expect(invokeMock).not.toHaveBeenCalled();
    markFirstPaneSettled(true, () => true);
    await vi.runAllTimersAsync();
    expect(invokeMock.mock.calls).toEqual([
      ['mark_startup_phase', { phase: 'first-pane-content' }],
      ['mark_startup_phase', { phase: 'first-pane-interactive' }],
    ]);
    markFirstPaneSettled(true, () => true);
    await vi.runAllTimersAsync();
    expect(invokeMock).toHaveBeenCalledTimes(2);
  });

  it('records a current startup error, never claiming its subsequent fallback was successful startup content', async () => {
    const { markFirstPaneSettled } = await import('../startup-profile');
    markFirstPaneSettled(false, () => true);
    markFirstPaneSettled(true, () => true);
    await vi.runAllTimersAsync();
    expect(invokeMock).toHaveBeenCalledExactlyOnceWith('mark_startup_phase', { phase: 'first-pane-error' });
  });
});
