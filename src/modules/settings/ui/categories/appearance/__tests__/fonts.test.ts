// SPDX-License-Identifier: GPL-3.0-or-later
import {
  beforeEach, describe, expect, it, vi,
} from 'vitest';
import { defineComponent, h, reactive } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import Fonts from '../fonts.vue';

const { getSystemFontsMock, setMock, setManyMock } = vi.hoisted(() => ({
  getSystemFontsMock: vi.fn(),
  setMock: vi.fn(),
  setManyMock: vi.fn(),
}));

const state = reactive({
  text: {
    font: 'system-ui',
    fontSize: 16,
  },
});
vi.mock('tauri-plugin-system-fonts-api', () => ({ getSystemFonts: getSystemFontsMock }));
vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, args?: { size: number }) => args ? `${args.size} px` : key,
  }),
}));
vi.mock('@/stores/storage/user-settings', () => ({
  useUserSettingsStore: () => ({
    userSettings: state,
    set: setMock,
    setMany: setManyMock,
  }),
}));
vi.mock('@/modules/settings', () => ({
  SettingsItem: defineComponent({
    setup(_, { slots }) {
      return () => h('div', slots.default?.());
    },
  }),
}));

const Passthrough = defineComponent({
  setup(_, { slots }) {
    return () => h('div', slots.default?.());
  },
});

const SelectStub = defineComponent({
  name: 'FontSelectStub',
  props: {
    modelValue: {
      type: Object,
      default: undefined,
    },
  },
  emits: ['update:modelValue'],
  setup(_, { slots }) {
    return () => h('div', slots.default?.());
  },
});

function render() {
  return mount(Fonts, {
    global: {
      stubs: {
        Select: SelectStub,
        SelectContent: Passthrough,
        SelectItem: Passthrough,
        SelectTrigger: Passthrough,
        SelectValue: Passthrough,
        Tooltip: Passthrough,
        TooltipTrigger: Passthrough,
        TooltipContent: Passthrough,
      },
    },
  });
}

describe('UI appearance font controls', () => {
  beforeEach(() => {
    state.text = {
      font: 'system-ui',
      fontSize: 16,
    };
    getSystemFontsMock.mockReset().mockResolvedValue([
      {
        name: 'Segoe UI',
        style: 'Regular',
      },
      {
        name: 'Segoe UI',
        style: 'Bold',
      },
      {
        name: 'Microsoft YaHei',
        style: 'Regular',
      },
      {
        name: '',
        style: '',
      },
    ]);
    setMock.mockReset().mockImplementation((key, value) => {
      if (key === 'text.font') state.text.font = value;
      if (key === 'text.fontSize') state.text.fontSize = value;
      return Promise.resolve();
    });
    setManyMock.mockReset().mockImplementation((entries) => {
      for (const { key, value } of entries) setMock(key, value);
      return Promise.resolve();
    });
  });

  it('updates size from the accessible slider, chooses only detected fonts and resets both text settings', async () => {
    const wrapper = render();

    try {
      await flushPromises();
      const range = wrapper.get<HTMLInputElement>('[data-e2e-action="global-font-size"]');
      expect(range.attributes('min')).toBe('14');
      expect(range.attributes('max')).toBe('19');
      await range.setValue('19');
      expect(setMock).toHaveBeenCalledWith('text.fontSize', 19);
      expect(wrapper.get('output').text()).toBe('19 px');
      expect(wrapper.findAll('[data-e2e-font-family="Segoe UI"]')).toHaveLength(1);
      const select = wrapper.getComponent(SelectStub);
      select.vm.$emit('update:modelValue', {
        name: 'Missing font',
        type: '',
      });
      expect(state.text.font).toBe('system-ui');
      select.vm.$emit('update:modelValue', {
        name: 'Microsoft YaHei',
        type: 'Regular',
      });
      await wrapper.vm.$nextTick();
      expect(state.text.font).toBe('Microsoft YaHei');
      expect(wrapper.get('[data-e2e-root="global-font-preview"]').attributes('style')).toContain('Microsoft YaHei');
      await wrapper.get('[data-e2e-action="global-font-reset"]').trigger('click');
      expect(state.text).toEqual({
        font: 'system-ui',
        fontSize: 16,
      });
      expect(range.element.value).toBe('16');
    }
    finally {
      wrapper.unmount();
    }
  });

  it('displays a status on local font enumeration failure and keeps reset available', async () => {
    getSystemFontsMock.mockRejectedValue(new Error('not available'));
    state.text.font = 'Missing font';
    const wrapper = render();

    try {
      await flushPromises();
      expect(wrapper.get('[role="status"]').text()).toBe('settings.fonts.fontsUnavailable');
      await wrapper.get('[data-e2e-action="global-font-reset"]').trigger('click');
      expect(state.text.font).toBe('system-ui');
    }
    finally {
      wrapper.unmount();
    }
  });
});
