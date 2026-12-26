// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import {
  computed,
  defineComponent,
  h,
  ref,
  type Ref,
} from 'vue';
import { mount, type VueWrapper } from '@vue/test-utils';
import {
  afterEach, describe, expect, it, vi,
} from 'vitest';
import type { DirEntry } from '@/types/dir-entry';
import type { FileBrowserVirtualRow } from '../../utils/file-browser-virtual-rows';
import { useFileBrowserBoxSelection } from '../use-file-browser-box-selection';
import { createFileBrowserVirtualRows } from '../use-file-browser-virtual-layout';

function createElementWithRect(className: string): HTMLElement {
  const element = document.createElement('div');
  element.className = className;
  Object.defineProperty(element, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(0, 0, 400, 300),
  });

  return element;
}

function createPointerDownEvent(target: Element): PointerEvent {
  return {
    altKey: false,
    button: 0,
    clientX: 10,
    clientY: 20,
    ctrlKey: false,
    metaKey: false,
    preventDefault: vi.fn(),
    shiftKey: false,
    target,
  } as unknown as PointerEvent;
}

function selectDocumentText(): Selection {
  const selectedTextElement = document.createElement('p');
  selectedTextElement.textContent = 'Selected text';
  document.body.appendChild(selectedTextElement);

  const selection = window.getSelection();

  if (!selection) {
    throw new Error('Document selection is unavailable');
  }

  const range = document.createRange();
  range.selectNodeContents(selectedTextElement);
  selection.removeAllRanges();
  selection.addRange(range);

  return selection;
}

function syntheticEntry(name: string): DirEntry {
  return {
    name,
    path: `/synthetic/${name}`,
    is_dir: false,
    is_file: true,
    is_hidden: false,
    is_symlink: false,
    size: 1,
    created_time: 0,
    modified_time: 0,
    accessed_time: 0,
    item_count: null,
    ext: null,
    mime: null,
  };
}

function createBoxSelectionHarness(entries: DirEntry[] = []): {
  entriesContainer: HTMLElement;
  viewportElement: HTMLElement;
  applySelection: ReturnType<typeof vi.fn>;
  handleEntriesContainerPointerDown: (event: PointerEvent) => void;
  paneElement: HTMLElement;
  wrapper: VueWrapper;
  onDetailRowClick: ReturnType<typeof vi.fn>;
  onBoxActivated: ReturnType<typeof vi.fn>;
} {
  const paneElement = createElementWithRect('file-browser');
  const contentElement = createElementWithRect('file-browser__content');
  const viewportElement = createElementWithRect('file-browser__scroll-area-viewport');
  const entriesContainer = createElementWithRect('file-browser__entries-container');
  let handleEntriesContainerPointerDown!: (event: PointerEvent) => void;
  const onDetailRowClick = vi.fn<(path: string, down: PointerEvent, up: PointerEvent) => void>();
  const onBoxActivated = vi.fn<() => void>();
  const applySelection = vi.fn<(entries: DirEntry[]) => void>();

  viewportElement.appendChild(entriesContainer);
  contentElement.appendChild(viewportElement);
  paneElement.appendChild(contentElement);
  document.body.appendChild(paneElement);

  const wrapper = mount(defineComponent({
    setup() {
      const paneElementRef: Ref<HTMLElement | null> = ref(paneElement);
      const viewportElementRef: Ref<HTMLElement | null> = ref(viewportElement);
      const entriesContainerRef: Ref<HTMLElement | null> = ref(entriesContainer);

      const boxSelection = useFileBrowserBoxSelection({
        enabled: computed(() => true),
        layout: () => 'list',
        paneElementRef,
        scrollViewportRef: viewportElementRef,
        entriesContainerRef,
        viewportWidth: ref(400),
        virtualContentOffset: ref(0),
        scrollTop: ref(0),
        virtualRows: computed<FileBrowserVirtualRow[]>(() => createFileBrowserVirtualRows({
          entries,
          layout: 'list',
          viewportWidth: 400,
          grouping: 'none',
        })),
        increaseFileViewGaps: computed(() => false),
        getSelectedEntries: () => [],
        applySelection,
        clearSelection: vi.fn<() => void>(),
        isFileDragActive: computed(() => false),
        onDetailRowClick,
        onBoxActivated,
      });

      handleEntriesContainerPointerDown = boxSelection.handleEntriesContainerPointerDown;

      return () => h('div');
    },
  }));

  return {
    entriesContainer,
    viewportElement,
    applySelection,
    handleEntriesContainerPointerDown,
    paneElement,
    wrapper,
    onDetailRowClick,
    onBoxActivated,
  };
}

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = '';
});

describe('useFileBrowserBoxSelection', () => {
  it('does not cancel the pointer event when the click target is a file row', () => {
    const harness = createBoxSelectionHarness();
    const entryRow = document.createElement('div');
    entryRow.dataset.entryPath = '/docs/readme.md';
    harness.entriesContainer.appendChild(entryRow);
    const pointerDownEvent = createPointerDownEvent(entryRow);

    try {
      harness.handleEntriesContainerPointerDown(pointerDownEvent);

      expect(pointerDownEvent.preventDefault).not.toHaveBeenCalled();
    }
    finally {
      harness.wrapper.unmount();
      harness.paneElement.remove();
    }
  });

  it('routes a row blank click without motion to normal row selection', () => {
    const harness = createBoxSelectionHarness();
    const row = document.createElement('div');
    row.className = 'file-browser-list-view__entry';
    row.dataset.entryPath = '/docs/readme.md';
    harness.entriesContainer.appendChild(row);
    const event = createPointerDownEvent(row);

    try {
      harness.handleEntriesContainerPointerDown(event);
      expect(event.preventDefault).toHaveBeenCalledOnce();
      row.dispatchEvent(new MouseEvent('pointerup', {
        bubbles: true,
        button: 0,
        clientX: 10,
        clientY: 20,
      }));
      expect(harness.onDetailRowClick).toHaveBeenCalledOnce();
      expect(harness.onBoxActivated).not.toHaveBeenCalled();
    }
    finally {
      harness.wrapper.unmount();
      harness.paneElement.remove();
    }
  });

  it('routes a fast row blank drag ending before the animation frame to box selection, not a click', () => {
    const harness = createBoxSelectionHarness();
    const row = document.createElement('div');
    row.className = 'file-browser-list-view__entry';
    row.dataset.entryPath = '/docs/readme.md';
    harness.entriesContainer.appendChild(row);
    const event = createPointerDownEvent(row);

    try {
      harness.handleEntriesContainerPointerDown(event);
      row.dispatchEvent(new MouseEvent('pointerup', {
        bubbles: true,
        button: 0,
        clientX: 200,
        clientY: 200,
      }));
      expect(harness.onDetailRowClick).not.toHaveBeenCalled();
      expect(harness.onBoxActivated).toHaveBeenCalledOnce();
    }
    finally {
      harness.wrapper.unmount();
      harness.paneElement.remove();
    }
  });

  it('marquee from a visible blank row cell after horizontal scroll selects actual spanned rows', () => {
    const entries = ['one', 'two', 'three'].map(syntheticEntry);
    const harness = createBoxSelectionHarness(entries);
    const row = document.createElement('div');
    row.className = 'file-browser-list-view__entry';
    row.dataset.entryPath = entries[0].path;
    harness.entriesContainer.appendChild(row);
    Object.defineProperty(harness.entriesContainer, 'clientWidth', { value: 400 });
    Object.defineProperty(harness.entriesContainer, 'getBoundingClientRect', {
      value: () => new DOMRect(-300, 0, 400, 300),
    });
    Object.defineProperty(row, 'getBoundingClientRect', {
      value: () => new DOMRect(-300, 0, 750, 28),
    });
    harness.viewportElement.scrollLeft = 300;
    harness.viewportElement.addEventListener('pointerdown', harness.handleEntriesContainerPointerDown);

    try {
      // Real bubbling events on the unselected visible row, not a direct call
      // to the policy/hit-test with an artificially widened viewport.
      const down = new MouseEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: 210,
        clientY: 10,
      });
      row.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(true);
      row.dispatchEvent(new MouseEvent('pointerup', {
        bubbles: true,
        button: 0,
        clientX: 290,
        clientY: 70,
      }));
      expect(harness.onBoxActivated).toHaveBeenCalledOnce();
      expect(harness.applySelection).toHaveBeenLastCalledWith(entries);
    }
    finally {
      harness.wrapper.unmount();
      harness.paneElement.remove();
    }
  });

  it('clears document text selection when empty-space box selection starts', () => {
    const selection = selectDocumentText();
    const harness = createBoxSelectionHarness();
    const pointerDownEvent = createPointerDownEvent(harness.entriesContainer);

    try {
      expect(selection.rangeCount).toBe(1);

      harness.handleEntriesContainerPointerDown(pointerDownEvent);

      expect(selection.rangeCount).toBe(0);
      expect(pointerDownEvent.preventDefault).toHaveBeenCalledTimes(1);
    }
    finally {
      harness.wrapper.unmount();
      harness.paneElement.remove();
    }
  });
});
