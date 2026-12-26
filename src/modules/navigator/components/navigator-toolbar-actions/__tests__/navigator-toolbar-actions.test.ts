// SPDX-License-Identifier: GPL-3.0-or-later
import {
  afterEach, describe, expect, it, vi,
} from 'vitest';
import { defineComponent, nextTick, reactive, ref } from 'vue';
import { mount, type VueWrapper } from '@vue/test-utils';
import type { DirEntry } from '@/types/dir-entry';
import NavigatorToolbarActions from '../navigator-toolbar-actions.vue';

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string) => key,
    locale: ref('en'),
  }),
}));
vi.mock('@/stores/storage/user-settings', () => ({
  useUserSettingsStore: () => ({
    userSettings: {
      navigator: {
        infoPanel: { dynamicSize: false },
        splitViewMode: 'split',
      },
    },
    set: vi.fn(),
  }),
}));
vi.mock('@/stores/runtime/platform', () => ({
  usePlatformStore: () => ({
    currentPlatform: 'windows',
    isWindows: true,
  }),
}));
vi.mock('@/stores/runtime/shortcuts', () => ({
  useShortcutsStore: () => ({ getShortcutLabel: () => '' }),
}));
vi.mock('@/modules/navigator/components/navigation-panel/composables/use-navigation-panel-layout', () => ({
  useNavigationPanelLayoutContext: () => ({
    showNavigationPanel: ref(false),
    toggleNavigationPanel: vi.fn(),
  }),
}));
vi.mock('@/modules/navigator/components/file-shelf/file-shelf', () => ({
  useFileShelfStore: () => ({ items: [] }),
}));
const dirSizes = reactive({
  manualBatch: null as import('@/stores/runtime/dir-sizes').ManualFolderSizeBatch | null,
  manualBatchRunning: false,
  manualBusy: false,
  startDirectorySizeBatch: vi.fn().mockResolvedValue(true),
  cancelDirectorySizeBatch: vi.fn().mockResolvedValue(undefined),
});
vi.mock('@/stores/runtime/dir-sizes', async () => ({
  ...await import('@/utils/folder-size-eligibility'),
  useDirSizesStore: () => dirSizes,
}));
vi.mock('../../file-browser/file-browser-layout-panel.vue', () => ({
  default: defineComponent({
    props: {
      folderPath: {
        type: String,
        default: '',
      },
      isSplitView: Boolean,
      fileShelfOpen: Boolean,
    },
    emits: ['toggle-split-view', 'toggle-file-shelf'],
    template: '<div data-test-layout>{{ folderPath }}<button data-test-panel-split @click="$emit(\'toggle-split-view\')">Toggle</button></div>',
  }),
}));
vi.mock('@/modules/global-search', () => ({ GlobalSearchToolbarButton: defineComponent({ template: '<span />' }) }));
vi.mock('@/modules/lan-share', () => ({ LanShareToolbarButton: defineComponent({ template: '<span />' }) }));
vi.mock('@/modules/status-center', () => ({ StatusCenterToolbarButton: defineComponent({ template: '<span />' }) }));
vi.mock('@/modules/extensions/components/command-palette-toolbar-button.vue', () => ({
  default: defineComponent({ template: '<span />' }),
}));
vi.mock('../../file-browser/file-browser-md5-actions.vue', () => ({
  default: defineComponent({
    props: {
      selectedEntries: {
        type: Array,
        default: () => [],
      },
      directoryEntries: {
        type: Array,
        default: () => [],
      },
      directoryPath: {
        type: String,
        default: '',
      },
    },
    template: '<div data-test-md5>{{ selectedEntries.map(x => x.path).join(",") }}|{{ directoryPath }}</div>',
  }),
}));
vi.mock('../../file-browser/file-browser-pane-options-menu.vue', () => ({
  default: defineComponent({
    props: {
      path: {
        type: String,
        default: '',
      },
    },
    template: '<div data-test-sort>{{ path }}</div>',
  }),
}));

const Slot = defineComponent({ template: '<div><slot /></div>' });
const NativeButton = defineComponent({
  props: { disabled: Boolean },
  template: '<button :disabled="disabled"><slot /></button>',
});
const MenuItem = defineComponent({
  props: { disabled: Boolean },
  emits: ['select'],
  template: '<button :disabled="disabled" @click="$emit(\'select\', $event)"><slot /></button>',
});
const Create = defineComponent({
  props: { disabled: Boolean },
  emits: ['createNewFile', 'createNewDirectory'],
  template: '<button data-test-create :disabled="disabled" @click="$emit(\'createNewFile\')">New</button>',
});

function entry(path: string): DirEntry {
  return {
    path,
    name: path.split('/').at(-1) || path,
    ext: 'txt',
    size: 1,
    item_count: null,
    modified_time: 0,
    accessed_time: 0,
    created_time: 0,
    mime: null,
    is_file: true,
    is_dir: false,
    is_symlink: false,
    is_hidden: false,
  };
}

let wrapper: VueWrapper | undefined;
let toolbarWidth = 1200;
let resize: (() => void) | undefined;

function mountToolbar() {
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) {
      resize = callback;
    }

    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
    x: 0,
    y: 0,
    left: 0,
    right: toolbarWidth,
    top: 0,
    bottom: 40,
    width: toolbarWidth,
    height: 40,
    toJSON: () => ({}),
  }));
  wrapper = mount(NavigatorToolbarActions, {
    props: {
      isSplitView: true,
      showInfoPanel: false,
      isGlobalSearchOpen: false,
      selection: [entry('D:/left/a.txt')],
      directoryEntries: [entry('D:/left/a.txt')],
      directoryPath: 'D:/left',
      fileShelfOpen: false,
      comparisonOpen: false,
      canPaste: true,
    },
    global: {
      stubs: {
        Button: NativeButton,
        DropdownMenu: Slot,
        DropdownMenuTrigger: Slot,
        DropdownMenuContent: Slot,
        DropdownMenuItem: MenuItem,
        DropdownMenuSeparator: Slot,
        Tooltip: Slot,
        TooltipTrigger: Slot,
        TooltipContent: Slot,
        Switch: Slot,
        ScrollArea: Slot,
        Tabs: Slot,
        TabsList: Slot,
        TabsTrigger: Slot,
        ContextMenuShortcut: Slot,
        FileBrowserToolbarCreateButton: Create,
      },
    },
  });
  return wrapper;
}

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  resize = undefined;
  toolbarWidth = 1200;
  dirSizes.manualBatch = null;
  dirSizes.manualBatchRunning = false;
  dirSizes.manualBusy = false;
  dirSizes.startDirectorySizeBatch.mockClear();
  dirSizes.cancelDirectorySizeBatch.mockClear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('real third-row file toolbar', () => {
  it('updates MD5/sort and action enablement when focus changes, never retains the old pane selection', async () => {
    const toolbar = mountToolbar();
    await nextTick();
    expect(toolbar.get('[data-test-md5]').text()).toBe('D:/left/a.txt|D:/left');
    await toolbar.setProps({
      selection: [entry('E:/right/b.txt')],
      directoryEntries: [entry('E:/right/b.txt')],
      directoryPath: 'E:/right',
    });
    expect(toolbar.get('[data-test-md5]').text()).toBe('E:/right/b.txt|E:/right');
    expect(toolbar.get('[data-test-sort]').text()).toBe('E:/right');
    expect(toolbar.get('[data-test-layout]').text()).toContain('E:/right');
    await toolbar.get('[data-personal-file-action="copy"]').trigger('click');
    expect(toolbar.emitted('file-action')).toEqual([['copy']]);
    await toolbar.setProps({ selection: [] });
    expect(toolbar.get('[data-personal-file-action="copy"]').attributes('disabled')).toBeDefined();
    await toolbar.setProps({
      directoryPath: '',
      isGlobalSearchOpen: true,
    });
    expect(toolbar.get('[data-test-create]').attributes('disabled')).toBeDefined();
    expect(toolbar.get('[data-personal-file-action="paste"]').attributes('disabled')).toBeDefined();
    expect(toolbar.find('[data-test-sort]').exists()).toBe(false);
  });

  it('uses RustyFiles left order and existing selected share; comparison is only in Tools and shelf stays direct', async () => {
    const toolbar = mountToolbar();
    await nextTick();
    const left = toolbar.get('.navigator-toolbar-actions__primary');
    expect(left.findAll('[data-personal-file-action]').map(control => control.attributes('data-personal-file-action')))
      .toEqual(['cut', 'copy', 'paste', 'rename', 'share', 'delete', 'overflow']);
    expect(left.find('[data-personal-overflow-action="comparison"]').exists()).toBe(true);
    expect(toolbar.find('[data-personal-file-action="comparison"]').exists()).toBe(false);
    await left.get('[data-personal-file-action="share"]').trigger('click');
    expect(toolbar.emitted('file-action')).toEqual([['share']]);
    const right = toolbar.get('.navigator-toolbar-actions__right');
    expect(right.find('[data-test-layout]').exists()).toBe(true);
    expect(right.find('[data-e2e-root="toolbar-filter-target"]').exists()).toBe(true);
    expect(right.find('[data-personal-file-action="shelf"]').exists()).toBe(true);
    await right.get('[data-test-panel-split]').trigger('click');
    expect(toolbar.emitted('toggle-split-view')).toHaveLength(1);
    toolbarWidth = 200;
    resize?.();
    await nextTick();
    expect(right.find('[data-personal-file-action="shelf"]').exists()).toBe(true);
    expect(left.find('[data-personal-overflow-action="share"]').exists()).toBe(true);
  });

  it('starts the actual folder-size batch only from a loaded current snapshot, displays progress and cancels across navigation', async () => {
    const toolbar = mountToolbar();
    const child = {
      ...entry('D:/left/sub'),
      is_file: false,
      is_dir: true,
    };
    await toolbar.setProps({ directoryEntries: [entry('D:/left/a.txt'), child] });
    const action = toolbar.get('[data-e2e-action="folder-size-all"]');
    expect(action.attributes('disabled')).toBeUndefined();
    await action.trigger('click');
    expect(dirSizes.startDirectorySizeBatch).toHaveBeenCalledExactlyOnceWith('D:/left', [entry('D:/left/a.txt'), child]);
    dirSizes.manualBatchRunning = true;
    dirSizes.manualBusy = true;
    dirSizes.manualBatch = {
      total: 3,
      completed: 1,
      succeeded: 1,
      partial: 0,
      failed: 0,
      skipped: 1,
      running: true,
      cancelling: false,
      cancelled: false,
      currentPath: 'D:/left/sub',
    };
    await toolbar.setProps({
      directoryPath: '',
      directoryEntries: [],
      isGlobalSearchOpen: true,
    });
    expect(action.attributes('disabled')).toBeDefined();
    expect(toolbar.get('[data-e2e-action="folder-size-cancel"]').text()).toContain('1/3');
    await toolbar.get('[data-e2e-action="folder-size-cancel"]').trigger('click');
    expect(dirSizes.cancelDirectorySizeBatch).toHaveBeenCalledOnce();
    dirSizes.manualBatch.running = false;
    dirSizes.manualBatch.cancelled = true;
    dirSizes.manualBatchRunning = false;
    dirSizes.manualBusy = false;
    await nextTick();
    expect(toolbar.get('[data-e2e-root="folder-size-batch-status"]').text()).toContain('Cancelled');
    expect(toolbar.get('[data-e2e-root="folder-size-batch-status"]').attributes('data-completed')).toBe('1');
    await action.trigger('click');
  });

  it('offers the same real actions in overflow when the main file column becomes narrow', async () => {
    const toolbar = mountToolbar();
    await nextTick();
    expect(toolbar.find('[data-personal-file-action="split"]').exists()).toBe(true);
    await toolbar.get('[data-personal-file-action="info-panel"]').trigger('click');
    expect(toolbar.emitted('toggle-info-panel')).toHaveLength(1);
    toolbarWidth = 200;
    resize?.();
    await nextTick();
    expect(toolbar.find('[data-personal-file-action="copy"]').exists()).toBe(false);
    await toolbar.get('[data-personal-overflow-action="copy"]').trigger('click');
    await toolbar.get('[data-personal-overflow-action="rename"]').trigger('click');
    await toolbar.get('[data-personal-overflow-action="delete"]').trigger('click');
    await toolbar.get('[data-personal-overflow-action="paste"]').trigger('click');
    await toolbar.get('[data-personal-overflow-action="split"]').trigger('click');
    expect(toolbar.find('[data-personal-file-action="info-panel"]').exists()).toBe(false);
    await toolbar.get('[data-personal-overflow-action="info-panel"]').trigger('click');
    expect(toolbar.emitted('toggle-info-panel')).toHaveLength(2);
    expect(toolbar.emitted('file-action')).toEqual([['copy'], ['rename'], ['delete']]);
    expect(toolbar.emitted('paste')).toHaveLength(1);
    expect(toolbar.emitted('toggle-split-view')).toHaveLength(1);
    expect(toolbar.find('[data-test-md5]').exists()).toBe(true);
    expect(toolbar.find('[data-test-create]').exists()).toBe(true);
  });
});
