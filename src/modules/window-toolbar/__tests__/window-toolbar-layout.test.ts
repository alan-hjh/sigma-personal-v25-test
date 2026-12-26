// SPDX-License-Identifier: GPL-3.0-or-later
import { mount, flushPromises } from '@vue/test-utils';
import { defineComponent, nextTick } from 'vue';
import { useRoute } from 'vue-router';
import {
  beforeEach, describe, expect, it, vi,
} from 'vitest';
import WindowToolbar from '../window-toolbar.vue';
import NavSidebarCollapseButton from '@/modules/nav-sidebar/components/nav-sidebar-collapse-button.vue';
import { useUserSettingsStore } from '@/stores/storage/user-settings';

const { route, startDragging, toggleMaximize, setSidebar } = vi.hoisted(() => ({
  route: { name: 'navigator' },
  startDragging: vi.fn().mockResolvedValue(undefined),
  toggleMaximize: vi.fn().mockResolvedValue(undefined),
  setSidebar: vi.fn(),
}));
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue');
  const liveRoute = reactive(route);
  return { useRoute: () => liveRoute };
});
vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { value: 'ch' } }) }));
vi.mock('@/stores/storage/user-settings', async () => {
  const { reactive } = await import('vue');
  const userSettings = reactive({ personalAppearance: { sidebarCollapsed: false } });
  setSidebar.mockImplementation(async (_key: string, value: boolean) => {
    userSettings.personalAppearance.sidebarCollapsed = value;
  });
  return {
    useUserSettingsStore: () => ({
      userSettings,
      set: setSidebar,
    }),
  };
});
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ startDragging }) }));
vi.mock('@/stores/runtime/app-window', () => ({ useAppWindowStore: () => ({ isMainWindowFullscreen: false }) }));
vi.mock('@/utils/window-fullscreen', () => ({ toggleMainWindowMaximized: toggleMaximize }));
vi.mock('@/modules/global-search', () => ({ GlobalSearchToolbarButton: { template: '<button class="global-search-stub">Search</button>' } }));
vi.mock('@/modules/lan-share', () => ({ LanShareReplaceDialog: { template: '<span />' } }));
vi.mock('@/modules/extensions/components/command-palette-toolbar-button.vue', () => ({ default: { template: '<button class="command-palette-stub">Command</button>' } }));
vi.mock('@/modules/tab-bar/tab-bar.vue', () => ({ default: { template: '<div class="tab-bar"><div class="tab">Fixture tab</div><button class="tab-bar__add-tab-button">+</button></div>' } }));
vi.mock('../window-actions.vue', () => ({ default: { template: '<div class="window-actions"><button>Window action</button></div>' } }));

function mountToolbar() {
  return mount(WindowToolbar, {
    global: {
      stubs: {
        ProgressiveBlur: defineComponent({ template: '<span />' }),
      },
    },
    attachTo: document.body,
  });
}

function pointer(target: EventTarget, event: string, clientX: number) {
  target.dispatchEvent(new PointerEvent(event, {
    button: 0,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    bubbles: true,
    clientX,
  }));
}

describe('V2.3 actual titlebar and sidebar controls', () => {
  beforeEach(() => {
    route.name = 'navigator';
    startDragging.mockClear();
    toggleMaximize.mockClear();
    setSidebar.mockClear();
    useUserSettingsStore().userSettings.personalAppearance.sidebarCollapsed = false;
  });

  it('navigator keeps the main titlebar free of sidebar, search and command controls', () => {
    const wrapper = mountToolbar();
    expect(wrapper.classes()).toContain('personal-v22-titlebar');
    expect(wrapper.find('.nav-sidebar-collapse').exists()).toBe(false);
    expect(wrapper.find('.window-toolbar-leading-teleport-target').isVisible()).toBe(false);
    expect(wrapper.find('.window-toolbar-secondary-teleport-target').isVisible()).toBe(false);
    expect(wrapper.find('.window-toolbar-primary-teleport-target').exists()).toBe(true);
    expect(wrapper.get('.window-toolbar-primary-teleport-target > .tab-bar .tab').text()).toBe('Fixture tab');
    expect(wrapper.find('.window-toolbar-primary-teleport-target > .tab-bar .tab-bar__add-tab-button').exists()).toBe(true);
    expect(wrapper.find('.global-search-stub').exists()).toBe(false);
    expect(wrapper.find('.command-palette-stub').exists()).toBe(false);
    expect(wrapper.find('.window-actions').exists()).toBe(true);
    wrapper.unmount();
  });

  it('keeps home search and command palette / ordinary page targets', () => {
    route.name = 'home';
    const wrapper = mountToolbar();
    expect(wrapper.classes()).not.toContain('personal-v22-titlebar');
    expect(wrapper.find('.nav-sidebar-collapse').exists()).toBe(false);
    expect(wrapper.find('.global-search-stub').exists()).toBe(true);
    expect(wrapper.find('.command-palette-stub').exists()).toBe(true);
    expect(wrapper.find('.tab-bar').exists()).toBe(false);
    expect(wrapper.find('.window-toolbar-secondary-teleport-target').isVisible()).toBe(true);
    wrapper.unmount();
  });

  it('owns exactly one tab rail across repeated route replacement, including settings and extension pages', async () => {
    const liveRoute = useRoute() as unknown as { name: string };
    const wrapper = mountToolbar();

    try {
      for (const name of ['home', 'navigator', 'settings', 'navigator', 'extensions', 'navigator']) {
        liveRoute.name = name;
        await nextTick();
        const rails = wrapper.findAll('.window-toolbar-primary-teleport-target > .tab-bar');
        expect(rails).toHaveLength(name === 'navigator' ? 1 : 0);
        expect(rails.flatMap(rail => rail.findAll('.tab-bar__add-tab-button'))).toHaveLength(name === 'navigator' ? 1 : 0);
      }
    }
    finally {
      wrapper.unmount();
    }
  });

  it('click toggles the persisted sidebar setting, icon labels and expanded state at narrow width', async () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 740,
    });
    const wrapper = mount(NavSidebarCollapseButton, { attachTo: document.body });

    try {
      const button = wrapper.get('.nav-sidebar-collapse');
      expect(button.attributes('aria-expanded')).toBe('true');
      expect(button.attributes('aria-label')).toBe('折叠侧栏');
      await button.trigger('click');
      expect(setSidebar).toHaveBeenCalledWith('personalAppearance.sidebarCollapsed', true);
      expect(button.attributes('aria-expanded')).toBe('false');
      expect(button.attributes('aria-label')).toBe('展开侧栏');
      await button.trigger('click');
      expect(setSidebar).toHaveBeenLastCalledWith('personalAppearance.sidebarCollapsed', false);
      expect(button.attributes('aria-expanded')).toBe('true');
      expect(startDragging).not.toHaveBeenCalled();
    }
    finally {
      wrapper.unmount();
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        value: previousWidth,
      });
    }
  });

  it('double click / drag in spacer invokes native action but a button is never treated as blank', async () => {
    const wrapper = mountToolbar();
    await wrapper.get('.window-actions button').trigger('dblclick');
    pointer(wrapper.get('.window-actions button').element, 'pointerdown', 10);
    pointer(window, 'pointermove', 70);
    pointer(window, 'pointerup', 70);
    expect(startDragging).not.toHaveBeenCalled();
    expect(toggleMaximize).not.toHaveBeenCalled();
    await wrapper.get('.window-toolbar-spacer').trigger('dblclick');
    await flushPromises();
    expect(toggleMaximize).toHaveBeenCalledOnce();
    pointer(wrapper.get('.window-toolbar-spacer').element, 'pointerdown', 10);
    pointer(window, 'pointermove', 70);
    await flushPromises();
    expect(startDragging).toHaveBeenCalledOnce();
    wrapper.unmount();
  });
});
