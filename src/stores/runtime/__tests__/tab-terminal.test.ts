// SPDX-License-Identifier: GPL-3.0-or-later
import { createPinia, setActivePinia } from 'pinia';
import {
  beforeEach, describe, expect, it, vi,
} from 'vitest';
import type { DefaultTerminalSettings } from '@/types/user-settings';
const { invokeMock, errorMock, settings } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  errorMock: vi.fn(),
  settings: {
    mode: 'system',
    terminalId: '',
    customCommand: '',
    customArgs: '',
  } as DefaultTerminalSettings,
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));
vi.mock('@/components/ui/toaster', () => ({ toast: { error: errorMock } }));
vi.mock('@/localization', () => ({
  i18n: {
    global: {
      t: (key: string) => key,
      locale: { value: 'en' },
    },
  },
}));
vi.mock('@/stores/storage/user-settings', () => ({ useUserSettingsStore: () => ({ userSettings: { terminal: settings } }) }));
vi.mock('@/stores/storage/user-paths', () => ({ useUserPathsStore: () => ({ userPaths: { homeDir: 'C:/example' } }) }));
import { useTerminalsStore } from '../terminals';

describe('safe tab terminal entry', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    Object.assign(settings, {
      mode: 'system',
      terminalId: '',
      customCommand: '',
      customArgs: '',
    });
    invokeMock.mockReset();
    errorMock.mockReset();
  });

  it('never invokes custom commands from tab button', async () => {
    Object.assign(settings, {
      mode: 'custom',
      customCommand: 'unknown.exe',
      customArgs: 'some argument',
    });
    expect(await useTerminalsStore().openSafeTabTerminal('C:/example')).toBe(false);
    expect(invokeMock).not.toHaveBeenCalled();
    expect(errorMock).toHaveBeenCalled();
  });

  it('passes literal path, no asAdmin/command arguments, only through dedicated command', async () => {
    invokeMock.mockResolvedValue({ success: true });
    const path = 'C:/中文 & space; a\'b';
    expect(await useTerminalsStore().openSafeTabTerminal(path)).toBe(true);
    expect(invokeMock).toHaveBeenCalledExactlyOnceWith('open_tab_terminal', {
      directoryPath: path,
      terminalId: 'system',
    });
  });

  it('refuses configured detected terminal if native detection does not recognize it', async () => {
    Object.assign(settings, {
      mode: 'detected',
      terminalId: 'unknown',
    });
    invokeMock.mockImplementation(async (key: string) => key === 'get_available_terminals'
      ? {
          success: true,
          terminals: [{
            id: 'cmd',
            name: 'CMD',
            isDefault: false,
          }],
        }
      : {});
    expect(await useTerminalsStore().openSafeTabTerminal('C:/example')).toBe(false);
    expect(invokeMock.mock.calls.some(([key]) => key === 'open_tab_terminal')).toBe(false);
    expect(errorMock).toHaveBeenCalled();
  });
});
