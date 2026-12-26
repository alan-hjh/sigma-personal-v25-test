// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { defineComponent, nextTick, provide, ref } from 'vue';
import { mount } from '@vue/test-utils';
import FileBrowserNavigationDestination from '../file-browser-navigation-destination.vue';
import { navigatorNavigationTargetKey } from '@/modules/navigator/utils/personal-v22-toolbar-target';

const Host = defineComponent({
  components: { FileBrowserNavigationDestination },
  setup() {
    const navigationTarget = ref<HTMLElement | null>(null);
    provide(navigatorNavigationTargetKey, navigationTarget);
    const activePane = ref('left');
    return {
      navigationTarget,
      activePane,
    };
  },
  template: `
    <main>
      <div ref="navigationTarget" data-e2e-root="personal-v22-navigation" />
      <div data-pane="left">
        <FileBrowserNavigationDestination top-navigation>
          <button v-if="activePane === 'left'" data-toolbar="left">Left</button>
        </FileBrowserNavigationDestination>
      </div>
      <div data-pane="right">
        <FileBrowserNavigationDestination top-navigation>
          <button v-if="activePane === 'right'" data-toolbar="right">Right</button>
        </FileBrowserNavigationDestination>
      </div>
      <button data-switch @click="activePane = 'right'">Switch</button>
      <FileBrowserNavigationDestination>
        <button data-local>Local toolbar</button>
      </FileBrowserNavigationDestination>
    </main>`,
});

describe('Navigator-scoped navigation destination', () => {
  it('renders exactly one focused pane toolbar even if mounting detached, and updates on pane switch', async () => {
    const wrapper = mount(Host);
    await nextTick();
    const target = wrapper.get('[data-e2e-root="personal-v22-navigation"]');
    expect(target.findAll('[data-toolbar]')).toHaveLength(1);
    expect(target.find('[data-toolbar="left"]').exists()).toBe(true);
    expect(wrapper.get('[data-pane="left"]').find('[data-toolbar]').exists()).toBe(false);
    expect(wrapper.find('[data-local]').exists()).toBe(true);
    await wrapper.get('[data-switch]').trigger('click');
    expect(target.findAll('[data-toolbar]')).toHaveLength(1);
    expect(target.find('[data-toolbar="right"]').exists()).toBe(true);
    wrapper.unmount();
  });

  it('does not attach controls to another mounted destination with the same selector', async () => {
    const first = mount(Host, { attachTo: document.body });
    const second = mount(Host, { attachTo: document.body });
    await nextTick();
    await second.get('[data-switch]').trigger('click');
    expect(first.get('[data-e2e-root="personal-v22-navigation"]').find('[data-toolbar="left"]').exists()).toBe(true);
    expect(second.get('[data-e2e-root="personal-v22-navigation"]').find('[data-toolbar="right"]').exists()).toBe(true);
    first.unmount();
    second.unmount();
  });
});
