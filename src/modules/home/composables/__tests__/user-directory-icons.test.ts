// SPDX-License-Identifier: GPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mount, flushPromises } from '@vue/test-utils';
import { defineComponent, h, type Component } from 'vue';
import { describe, expect, it, vi } from 'vitest';
// The full namespace is deliberately TEST ONLY to compare legacy behavior.
import * as lucideExports from '@lucide/vue';
import { createLucideIconResolver, resolveLucideIconExportName } from '@/utils/lucide-icons';
import { getIconComponent, userDirectoryIconNames } from '../use-user-directories';

const originalChoices = [
  'HomeIcon',
  'MonitorIcon',
  'DownloadIcon',
  'FileTextIcon',
  'ImageIcon',
  'VideoIcon',
  'MusicIcon',
  'FolderIcon',
  'FolderOpenIcon',
  'FileIcon',
  'ArchiveIcon',
  'BookIcon',
  'BookmarkIcon',
  'BoxIcon',
  'BriefcaseIcon',
  'CameraIcon',
  'CloudIcon',
  'CodeIcon',
  'CoffeeIcon',
  'CompassIcon',
  'CpuIcon',
  'DatabaseIcon',
  'FilmIcon',
  'GamepadIcon',
  'GiftIcon',
  'GlobeIcon',
  'HeartIcon',
  'InboxIcon',
  'LayersIcon',
  'LibraryIcon',
  'MailIcon',
  'MapIcon',
  'MicIcon',
  'PackageIcon',
  'PaletteIcon',
  'PenToolIcon',
  'PhoneIcon',
  'PieChartIcon',
  'PrinterIcon',
  'RadioIcon',
  'RocketIcon',
  'SaveIcon',
  'ScissorsIcon',
  'ServerIcon',
  'SettingsIcon',
  'ShieldIcon',
  'ShoppingBagIcon',
  'StarIcon',
  'SunIcon',
  'TerminalIcon',
  'TruckIcon',
  'TvIcon',
  'UmbrellaIcon',
  'UserIcon',
  'WalletIcon',
  'WifiIcon',
  'ZapIcon',
] as const;

function mountIcon(icon: Component) {
  return mount(defineComponent({
    setup: () => () => h(icon, {
      'size': 18,
      'aria-label': 'Directory icon',
    }),
  }));
}

async function waitForRenderedIcon(wrapper: ReturnType<typeof mountIcon>, className: string) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await flushPromises();

    if (wrapper.html().includes(className)) return;

    await new Promise(resolve => setTimeout(resolve, 10));
  }

  expect(wrapper.html()).toContain(className);
}

describe('folder customization icon startup fast path', () => {
  it('preserves the 57 original choices, order and exact immediate components', () => {
    expect(userDirectoryIconNames).toEqual(originalChoices);
    const oldExports = lucideExports as unknown as Record<string, Component>;

    for (const name of originalChoices) {
      expect(getIconComponent(name), name).toBe(oldExports[name]);
    }

    const home = mountIcon(getIconComponent('HomeIcon'));
    expect(home.get('svg').classes()).toContain('lucide-house');
    expect(home.get('svg').attributes('width')).toBe('18');
    expect(home.get('svg').attributes('style') ?? '').not.toContain('visibility: hidden');
    home.unmount();
  });

  it('maps every actual icon export from the pinned package, including all historical aliases', () => {
    const entrySource = readFileSync(
      resolve(process.cwd(), 'node_modules/@lucide/vue/dist/esm/lucide-vue.mjs'),
      'utf8',
    );
    const entries = new Map<string, string>();

    for (const [, exports, fileName] of entrySource.matchAll(
      /export \{([^}]+)\} from '\.\/icons\/([^/]+)\.mjs';/g,
    )) {
      for (const [, name] of exports!.matchAll(/\bdefault as (\w+)\b/g)) {
        expect(entries.has(name!)).toBe(false);
        entries.set(name!, fileName!);
      }
    }

    expect(entries.size).toBe(5970);
    const componentsByModule = new Map<string, Component>();

    for (const [name, fileName] of entries) {
      expect(resolveLucideIconExportName(name), name).toBe(fileName);
      const component = getIconComponent(name);
      const previous = componentsByModule.get(fileName) ?? component;

      expect(component, name).toBe(previous);
      componentsByModule.set(fileName, component);
      expect(component === lucideExports.FolderIcon, name).toBe(fileName === 'folder');
    }

    expect(componentsByModule.size).toBe(1745);
  });

  it('renders legacy non-picker aliases with the actual expected glyph and forwards attributes', async () => {
    const legacy = getIconComponent('AlarmCheckIcon');
    expect(legacy).toBe(getIconComponent('LucideAlarmClockCheck'));
    expect(legacy).toBe(getIconComponent('AlarmClockCheck'));
    expect(getIconComponent('LucideHouse')).toBe(lucideExports.HomeIcon);
    expect(getIconComponent('PieChart')).toBe(lucideExports.PieChartIcon);

    const wrapper = mountIcon(legacy);
    await waitForRenderedIcon(wrapper, 'lucide-alarm-clock-check');
    const svg = wrapper.get('svg');
    expect(svg.classes()).toContain('lucide-alarm-clock-check');
    expect(svg.attributes('aria-label')).toBe('Directory icon');
    expect(svg.attributes('width')).toBe('18');
    wrapper.unmount();
  });

  it('does not convert malformed or unknown saved names into unintended icons', () => {
    for (const invalid of [
      '', 'NoSuchIcon', 'home', 'folder-icon', ' HomeIcon ', 'LucideHouseIcon', 'constructor', '__proto__',
    ]) {
      expect(resolveLucideIconExportName(invalid)).toBeUndefined();
      expect(getIconComponent(invalid)).toBe(lucideExports.FolderIcon);
    }
  });

  it('keeps the ordinary Folder fallback when a lazy directory icon cannot load', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const resolve = createLucideIconResolver(new Map([
      ['missing', async () => { throw new Error('Synthetic loading failure'); }],
    ]), lucideExports.FolderIcon);

    try {
      const wrapper = mountIcon(resolve('Missing')!);
      await waitForRenderedIcon(wrapper, 'lucide-folder');
      expect(wrapper.get('svg').classes()).toContain('lucide-folder');
      wrapper.unmount();
    }
    finally {
      consoleSpy.mockRestore();
    }
  });
});
