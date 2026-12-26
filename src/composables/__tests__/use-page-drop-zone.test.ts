// SPDX-License-Identifier: GPL-3.0-or-later
import { mount } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';
import {
  afterEach, describe, expect, it, vi,
} from 'vitest';
import { usePageDropZone } from '../use-page-drop-zone';

type Payload = {
  type: 'enter' | 'over' | 'drop' | 'leave';
  paths?: string[];
  position?: {
    x: number;
    y: number;
  };
};
let handler: ((event: { payload: Payload }) => void) | null = null;

vi.mock('pinia', () => ({
  storeToRefs: () => ({ isBackgroundManagerOpen: { value: false } }),
}));
vi.mock('@/stores/runtime/drop-overlay', () => ({ useDropOverlayStore: () => ({}) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ setFocus: vi.fn() }) }));
vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: (callback: (event: { payload: Payload }) => void) => {
      handler = callback;
      return Promise.resolve(() => {
        handler = null;
      });
    },
  }),
}));

function rect(element: Element, left: number, top: number, right: number, bottom: number) {
  Object.defineProperty(element, 'getBoundingClientRect', {
    value: () => ({
      left,
      top,
      right,
      bottom,
      width: right - left,
      height: bottom - top,
      x: left,
      y: top,
    }),
  });
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('page drop target safety', () => {
  it('rejects a stale home card when the native drop ends in the sidebar', async () => {
    const containerRef = ref<Element | null>(null);
    const onDrop = vi.fn();
    const wrapper = mount(defineComponent({
      setup() {
        usePageDropZone({
          containerRef,
          onDrop,
        });
        return { containerRef };
      },
      template: '<div ref="containerRef"><div data-drop-target data-entry-path="D:/Docs" /></div>',
    }), { attachTo: document.body });
    await nextTick();
    expect(handler).toBeTruthy();
    const container = containerRef.value!;
    rect(container, 160, 0, 400, 400);
    rect(container.firstElementChild!, 180, 20, 240, 100);
    handler?.({
      payload: {
        type: 'enter',
        paths: ['D:/Folder'],
        position: {
          x: 190,
          y: 30,
        },
      },
    });
    handler?.({
      payload: {
        type: 'over',
        position: {
          x: 190,
          y: 30,
        },
      },
    });
    handler?.({
      payload: {
        type: 'drop',
        paths: ['D:/Folder'],
        position: {
          x: 100,
          y: 30,
        },
      },
    });
    expect(onDrop).not.toHaveBeenCalled();
    handler?.({
      payload: {
        type: 'enter',
        paths: ['D:/Folder'],
        position: {
          x: 190,
          y: 30,
        },
      },
    });
    handler?.({
      payload: {
        type: 'drop',
        paths: ['D:/Folder'],
        position: {
          x: 190,
          y: 30,
        },
      },
    });
    expect(onDrop).toHaveBeenCalledExactlyOnceWith(['D:/Folder'], 'D:/Docs', 'move');
    wrapper.unmount();
  });
});
