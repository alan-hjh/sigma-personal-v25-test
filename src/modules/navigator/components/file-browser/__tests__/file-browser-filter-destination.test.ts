// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { defineComponent, nextTick, provide, ref } from 'vue';
import { mount } from '@vue/test-utils';
import FileBrowserFilterDestination from '../file-browser-filter-destination.vue';
import { navigatorFilterTargetKey } from '@/modules/navigator/utils/personal-v22-toolbar-target';

const Host = defineComponent({
  components: { FileBrowserFilterDestination },
  setup() {
    const filterTarget = ref<HTMLElement | null>(null);
    provide(navigatorFilterTargetKey, filterTarget);
    const activePane = ref('left');
    const leftQuery = ref('abc');
    const rightQuery = ref('');
    return {
      filterTarget,
      activePane,
      leftQuery,
      rightQuery,
    };
  },
  template: `
    <main>
      <div ref="filterTarget" data-e2e-root="toolbar-filter-target" />
      <div data-pane="left" v-if="activePane === 'left'">
        <FileBrowserFilterDestination top-navigation>
          <input data-filter="left" v-model="leftQuery" />
        </FileBrowserFilterDestination>
      </div>
      <div data-pane="right" v-else>
        <FileBrowserFilterDestination top-navigation>
          <input data-filter="right" v-model="rightQuery" />
        </FileBrowserFilterDestination>
      </div>
      <button data-switch @click="activePane = activePane === 'left' ? 'right' : 'left'">Switch</button>
      <FileBrowserFilterDestination><input data-local /></FileBrowserFilterDestination>
    </main>`,
});

describe('Navigator-scoped file filter destination', () => {
  it('places only the focused pane filter in the real command row and preserves each input binding', async () => {
    const view = mount(Host);

    try {
      await nextTick();
      const destination = view.get('[data-e2e-root="toolbar-filter-target"]');
      expect(destination.findAll('[data-filter]')).toHaveLength(1);
      expect(destination.get<HTMLInputElement>('[data-filter="left"]').element.value).toBe('abc');
      expect(view.get('[data-pane="left"]').find('[data-filter]').exists()).toBe(false);
      await view.get('[data-switch]').trigger('click');
      await nextTick();
      expect(destination.findAll('[data-filter]')).toHaveLength(1);
      const right = destination.get<HTMLInputElement>('[data-filter="right"]');
      expect(right.element.value).toBe('');
      await right.setValue('xyz');
      await view.get('[data-switch]').trigger('click');
      await nextTick();
      expect(destination.get<HTMLInputElement>('[data-filter="left"]').element.value).toBe('abc');
      await view.get('[data-switch]').trigger('click');
      await nextTick();
      expect(destination.get<HTMLInputElement>('[data-filter="right"]').element.value).toBe('xyz');
      expect(view.find('[data-local]').exists()).toBe(true);
    }
    finally {
      view.unmount();
    }
  });
});
