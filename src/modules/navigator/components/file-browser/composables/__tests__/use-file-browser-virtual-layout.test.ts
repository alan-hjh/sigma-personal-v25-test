// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import {
  afterEach, describe, expect, it, vi,
} from 'vitest';
import {
  computed, defineComponent, h, nextTick, ref, type Ref,
} from 'vue';
import { mount } from '@vue/test-utils';
import type { DirEntry } from '@/types/dir-entry';
import {
  createFileBrowserVirtualRows,
  getFileBrowserGridNavigationEntry,
  getGridColumnCount,
  resolveViewportContentWidth,
  useFileBrowserVirtualLayout,
} from '../use-file-browser-virtual-layout';

function createEntry(name: string, options: Partial<DirEntry> = {}): DirEntry {
  const isDirectory = options.is_dir ?? false;

  return {
    name,
    path: `/${name}`,
    is_dir: isDirectory,
    is_file: !isDirectory,
    is_hidden: false,
    is_symlink: false,
    size: 100,
    created_time: 0,
    modified_time: 0,
    accessed_time: 0,
    item_count: isDirectory ? 0 : null,
    ext: null,
    mime: null,
    ...options,
  };
}

describe('createFileBrowserVirtualRows', () => {
  it('creates fixed list rows with larger rows for descriptions', () => {
    const entries = [
      createEntry('first'),
      createEntry('second'),
      createEntry('third'),
    ];

    const rows = createFileBrowserVirtualRows({
      entries,
      layout: 'list',
      viewportWidth: 500,
      grouping: 'none',
      entryDescription: entry => (entry.name === 'second' ? 'Description' : undefined),
    });

    expect(rows.map(row => row.start)).toEqual([0, 28, 72]);
    expect(rows.map(row => row.size)).toEqual([28, 44, 28]);
    const comfortableRows = createFileBrowserVirtualRows({
      entries,
      layout: 'list',
      viewportWidth: 500,
      grouping: 'none',
      entryDescription: entry => (entry.name === 'second' ? 'Description' : undefined),
      increaseFileViewGaps: true,
    });
    expect(comfortableRows.map(row => row.start)).toEqual([0, 42, 98]);
    expect(comfortableRows.map(row => row.size)).toEqual([42, 56, 42]);
  });

  it('rescales actual virtual offsets for larger font without shrinking compact pointer targets', () => {
    const entries = [createEntry('long-中文-file'), createEntry('description')];
    const options = {
      entries,
      layout: 'list' as const,
      grouping: 'none' as const,
      viewportWidth: 600,
      entryDescription: (entry: DirEntry) => entry.name === 'description' ? '描述' : undefined,
    };
    const large = createFileBrowserVirtualRows({
      ...options,
      fontSize: 19,
    });
    expect(large.map(row => [row.start, row.size])).toEqual([[0, 34], [34, 53]]);
    const comfortable = createFileBrowserVirtualRows({
      ...options,
      fontSize: 19,
      increaseFileViewGaps: true,
    });
    expect(comfortable.map(row => [row.start, row.size])).toEqual([[0, 50], [50, 67]]);
    const small = createFileBrowserVirtualRows({
      ...options,
      fontSize: 14,
    });
    expect(small.map(row => [row.start, row.size])).toEqual([[0, 28], [28, 44]]);
  });

  it('keeps enlarged grid card rows, section offsets, and sticky height consistent', () => {
    const rows = createFileBrowserVirtualRows({
      entries: [createEntry('folder', { is_dir: true }), createEntry('abc.txt')],
      layout: 'grid',
      grouping: 'kind',
      viewportWidth: 500,
      fontSize: 19,
    });
    expect(rows.map(row => [row.start, row.size])).toEqual([[0, 62], [62, 74], [136, 62], [198, 155]]);
    expect(rows.filter(row => row.type === 'grid-items').map(row => row.stickyHeaderSize)).toEqual([62, 62]);
  });

  it('updates the rendered scroll extent immediately when the live font size changes', async () => {
    const fontSize = ref(16);
    const density = ref(false);
    const wrapper = mount(defineComponent({
      setup() {
        const entries = computed(() => [createEntry('long-中文'), createEntry('second')]);
        const virtual = useFileBrowserVirtualLayout({
          entries,
          layout: () => 'list',
          grouping: () => 'none',
          fontSize: () => fontSize.value,
          increaseFileViewGaps: () => density.value,
        });
        return () => h('div', { style: virtual.spacerStyle.value }, virtual.rows.value.map(row => row.start).join(','));
      },
    }));
    expect(wrapper.text()).toBe('0,28');
    fontSize.value = 19;
    await nextTick();
    expect(wrapper.text()).toBe('0,34');
    expect(wrapper.element.getAttribute('style')).toContain('68px');
    density.value = true;
    await nextTick();
    expect(wrapper.text()).toBe('0,50');
    fontSize.value = 16;
    await nextTick();
    expect(wrapper.text()).toBe('0,42');
    wrapper.unmount();
  });

  it('creates grid section and item rows from responsive columns', () => {
    const entries = [
      createEntry('dir-1', {
        is_dir: true,
        is_file: false,
      }),
      createEntry('dir-2', {
        is_dir: true,
        is_file: false,
      }),
      createEntry('dir-3', {
        is_dir: true,
        is_file: false,
      }),
      createEntry('dir-4', {
        is_dir: true,
        is_file: false,
      }),
      createEntry('image-1', {
        ext: 'jpg',
        mime: 'image/jpeg',
      }),
      createEntry('image-2', {
        ext: 'jpg',
        mime: 'image/jpeg',
      }),
      createEntry('image-3', {
        ext: 'jpg',
        mime: 'image/jpeg',
      }),
    ];

    const rows = createFileBrowserVirtualRows({
      entries,
      layout: 'grid',
      viewportWidth: 500,
      grouping: 'kind',
    });

    expect(rows.map(row => row.type)).toEqual([
      'grid-section',
      'grid-items',
      'grid-items',
      'grid-section',
      'grid-items',
      'grid-items',
    ]);
    expect(rows.map(row => row.start)).toEqual([0, 54, 118, 182, 236, 368]);
    expect(rows.map(row => row.size)).toEqual([54, 64, 64, 54, 132, 132]);
  });

  it('lays out an ungrouped grid in sort order', () => {
    const entries = [
      createEntry('notes.txt', { ext: 'txt' }),
      createEntry('clips', {
        is_dir: true,
        is_file: false,
      }),
      createEntry('photo.png', { ext: 'png' }),
    ];

    const rows = createFileBrowserVirtualRows({
      entries,
      layout: 'grid',
      viewportWidth: 500,
      grouping: 'none',
    });
    const itemRows = rows.filter(row => row.type === 'grid-items');

    expect(rows.some(row => row.type === 'grid-section')).toBe(false);
    expect(itemRows.flatMap(row => row.type === 'grid-items' ? row.entries.map(entry => entry.name) : [])).toEqual([
      'notes.txt',
      'clips',
      'photo.png',
    ]);
    expect(itemRows.map(row => row.size)).toEqual([148, 132]);
  });

  it('uses the file card height for directory rows when grouping is none', () => {
    const entries = [
      createEntry('clips', {
        is_dir: true,
        is_file: false,
      }),
      createEntry('docs', {
        is_dir: true,
        is_file: false,
      }),
    ];

    const rows = createFileBrowserVirtualRows({
      entries,
      layout: 'grid',
      viewportWidth: 500,
      grouping: 'none',
    });

    expect(rows.map(row => row.size)).toEqual([148]);
  });
});

describe('getFileBrowserGridNavigationEntry', () => {
  it('moves vertically through grid rows by column', () => {
    const entries = [
      createEntry('dir-1', {
        is_dir: true,
        is_file: false,
      }),
      createEntry('dir-2', {
        is_dir: true,
        is_file: false,
      }),
      createEntry('dir-3', {
        is_dir: true,
        is_file: false,
      }),
      createEntry('dir-4', {
        is_dir: true,
        is_file: false,
      }),
      createEntry('image-1', {
        ext: 'jpg',
        mime: 'image/jpeg',
      }),
      createEntry('image-2', {
        ext: 'jpg',
        mime: 'image/jpeg',
      }),
    ];

    const rows = createFileBrowserVirtualRows({
      entries,
      layout: 'grid',
      viewportWidth: 500,
      grouping: 'kind',
    });

    expect(getFileBrowserGridNavigationEntry(rows, '/dir-2', 'down')?.path).toBe('/dir-4');
    expect(getFileBrowserGridNavigationEntry(rows, '/dir-4', 'down')?.path).toBe('/image-2');
    expect(getFileBrowserGridNavigationEntry(rows, '/image-2', 'up')?.path).toBe('/dir-4');
  });
});

describe('getGridColumnCount', () => {
  it('derives column count from minimum card width and gap', () => {
    expect(getGridColumnCount(500)).toBe(2);
    expect(getGridColumnCount(850)).toBe(4);
    expect(getGridColumnCount(950)).toBe(5);
  });
});

describe('resolveViewportContentWidth', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('prefers entries container content-box width over viewport width', () => {
    const viewport = document.createElement('div');
    const contentInner = document.createElement('div');
    const entriesContainer = document.createElement('div');

    contentInner.className = 'file-browser__content-inner';
    entriesContainer.className = 'file-browser__entries-container';
    contentInner.appendChild(entriesContainer);
    viewport.appendChild(contentInner);

    Object.defineProperty(viewport, 'clientWidth', {
      value: 950,
      configurable: true,
    });
    Object.defineProperty(contentInner, 'clientWidth', {
      value: 900,
      configurable: true,
    });
    Object.defineProperty(entriesContainer, 'clientWidth', {
      value: 850,
      configurable: true,
    });

    expect(resolveViewportContentWidth(viewport)).toBe(850);
  });

  it('subtracts horizontal padding from the entries container width', () => {
    const viewport = document.createElement('div');
    const contentInner = document.createElement('div');
    const entriesContainer = document.createElement('div');

    contentInner.className = 'file-browser__content-inner';
    entriesContainer.className = 'file-browser__entries-container';
    contentInner.appendChild(entriesContainer);
    viewport.appendChild(contentInner);

    Object.defineProperty(entriesContainer, 'clientWidth', {
      value: 900,
      configurable: true,
    });
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      if (element === entriesContainer) {
        return {
          paddingLeft: '20px',
          paddingRight: '20px',
        } as CSSStyleDeclaration;
      }

      return {
        paddingLeft: '0px',
        paddingRight: '0px',
      } as CSSStyleDeclaration;
    });

    expect(resolveViewportContentWidth(viewport)).toBe(860);
    expect(getGridColumnCount(resolveViewportContentWidth(viewport))).toBe(4);
    expect(getGridColumnCount(entriesContainer.clientWidth)).toBe(5);
  });

  it('falls back to content inner width while entries container is absent', () => {
    const viewport = document.createElement('div');
    const contentInner = document.createElement('div');

    contentInner.className = 'file-browser__content-inner';
    viewport.appendChild(contentInner);

    Object.defineProperty(viewport, 'clientWidth', {
      value: 950,
      configurable: true,
    });
    Object.defineProperty(contentInner, 'clientWidth', {
      value: 850,
      configurable: true,
    });

    expect(resolveViewportContentWidth(viewport)).toBe(850);
    expect(getGridColumnCount(resolveViewportContentWidth(viewport))).toBe(4);
    expect(getGridColumnCount(viewport.clientWidth)).toBe(5);
  });

  it('updates content width when increased gaps change entry padding', async () => {
    const viewport = document.createElement('div');
    const contentInner = document.createElement('div');
    const entriesContainer = document.createElement('div');
    let increaseFileViewGaps!: Ref<boolean>;
    let viewportWidth!: Ref<number>;

    contentInner.className = 'file-browser__content-inner';
    entriesContainer.className = 'file-browser__entries-container';
    contentInner.appendChild(entriesContainer);
    viewport.appendChild(contentInner);

    Object.defineProperty(viewport, 'clientHeight', {
      value: 600,
      configurable: true,
    });
    Object.defineProperty(entriesContainer, 'clientWidth', {
      value: 900,
      configurable: true,
    });
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      const padding = element === entriesContainer && increaseFileViewGaps.value ? '20px' : '0px';

      return {
        paddingLeft: padding,
        paddingRight: padding,
      } as CSSStyleDeclaration;
    });
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      callback(0);
      return 1;
    });

    const wrapper = mount(defineComponent({
      setup() {
        increaseFileViewGaps = ref(false);
        const virtualLayout = useFileBrowserVirtualLayout({
          entries: computed(() => []),
          layout: () => 'list',
          increaseFileViewGaps: () => increaseFileViewGaps.value,
          grouping: () => 'none',
        });

        viewportWidth = virtualLayout.viewportWidth;
        virtualLayout.setScrollViewportRef(viewport);

        return () => h('div');
      },
    }));

    expect(viewportWidth.value).toBe(900);

    increaseFileViewGaps.value = true;
    await nextTick();
    await nextTick();

    expect(viewportWidth.value).toBe(860);
    wrapper.unmount();
  });
});
