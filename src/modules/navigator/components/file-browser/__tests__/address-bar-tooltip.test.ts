// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';
import AddressBar from '../address-bar.vue';
import { TooltipProvider } from '@/components/ui/tooltip';

vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock('@/stores/runtime/shortcuts', () => ({
  useShortcutsStore: () => ({ getShortcutLabel: () => 'Ctrl+L' }),
}));
vi.mock('@/stores/runtime/platform', () => ({
  usePlatformStore: () => ({ currentPlatform: 'windows' }),
}));
vi.mock('@/modules/home/composables/use-drives', () => ({
  useDrives: () => ({ drives: ref([]) }),
}));
vi.mock('@/utils/virtual-locations', async importOriginal => ({
  ...await importOriginal<typeof import('@/utils/virtual-locations')>(),
  buildLocationsDirectoryFromDrives: () => ({ entries: [] }),
  resolveDirectoryContents: vi.fn(),
}));
vi.mock('@/components/dir-entry-interactive', () => ({
  DirEntryInteractive: defineComponent({
    setup(_, { slots }) {
      return () => h('div', slots.default?.());
    },
  }),
}));
vi.mock('@/components/ui/toaster', () => ({
  toast: { custom: vi.fn() },
  ToastStatic: {},
}));
vi.mock('@/composables/use-drop-target-registry', () => ({
  registerDropContainer: vi.fn(() => 1),
  unregisterDropContainer: vi.fn(),
}));
vi.mock('../composables/use-open-copied-path', () => ({
  useOpenCopiedPath: () => ({ openCopiedPath: vi.fn() }),
}));

describe('address editor tooltip', () => {
  it('retains its accessible text and shortcut without creating a blocking popper', async () => {
    const edit = vi.fn();
    const wrapper = mount(TooltipProvider, {
      props: {
        delayDuration: 0,
        ignoreNonKeyboardFocus: false,
      },
      slots: {
        default: () => h(AddressBar, {
          currentPath: 'C:/Temp',
          onEdit: edit,
        }),
      },
      attachTo: document.body,
      global: {
        stubs: {
          DropdownMenu: { template: '<div><slot /></div>' },
          DropdownMenuTrigger: { template: '<span><slot /></span>' },
          DropdownMenuContent: true,
        },
      },
    });

    try {
      const button = wrapper.get('button.address-bar__edit-button');
      expect(button.attributes('aria-label')).toBe('settings.addressBar.editAddress');
      expect(button.attributes('title')).toBe('settings.addressBar.editAddress · Ctrl+L');
      await button.trigger('pointerenter', { pointerType: 'mouse' });
      await button.trigger('pointermove', { pointerType: 'mouse' });
      await button.trigger('focus');
      await flushPromises();
      expect(document.body.querySelector('.sigma-ui-tooltip-content')).toBeNull();
      expect(document.body.querySelector('[data-reka-popper-content-wrapper]')).toBeNull();
      expect(button.attributes('aria-describedby')).toBeUndefined();
      await button.trigger('click');
      expect(edit).toHaveBeenCalledTimes(1);
    }
    finally {
      wrapper.unmount();
    }
  });
});
