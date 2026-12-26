// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { getViewEngine, getViewMetrics } from '../personal-view-layout';
import { createFileBrowserVirtualRows } from '../../composables/use-file-browser-virtual-layout';
import type { DirEntry } from '@/types/dir-entry';

const entry: DirEntry = {
  path: 'C:/Synthetic/test.png',
  name: 'test.png',
  ext: 'png',
  mime: 'image/png',
  size: 20,
  item_count: null,
  modified_time: 0,
  created_time: 0,
  accessed_time: 0,
  is_file: true,
  is_dir: false,
  is_hidden: false,
  is_symlink: false,
};

describe('six distinct file view layouts', () => {
  it('keeps legacy list as Details, uses compact listing for List/Columns, and separate tile profiles', () => {
    expect(getViewEngine('list')).toBe('list');
    expect(getViewEngine('compact-list')).toBe('list');
    expect(getViewEngine('columns')).toBe('list');
    expect(getViewEngine('cards')).toBe('grid');
    expect(getViewEngine('grid')).toBe('grid');
    expect(getViewEngine('photos')).toBe('grid');
    expect(getViewMetrics('compact-list').listHeight).toBeLessThan(getViewMetrics('list').listHeight);
    expect(getViewMetrics('cards').fileHeight).toBeLessThan(getViewMetrics('grid').fileHeight);
    expect(getViewMetrics('photos').fileHeight).toBeGreaterThan(getViewMetrics('grid').fileHeight);
  });

  it('size changes actual virtual row geometry, including card columns, and fixed fill matches measured columns', () => {
    const detailed = createFileBrowserVirtualRows({
      entries: [entry],
      layout: 'list',
      viewMode: 'list',
      viewportWidth: 700,
      grouping: 'none',
    });
    const larger = createFileBrowserVirtualRows({
      entries: [entry],
      layout: 'list',
      viewMode: 'list',
      sizePct: 150,
      viewportWidth: 700,
      grouping: 'none',
    });
    const compact = createFileBrowserVirtualRows({
      entries: [entry],
      layout: 'list',
      viewMode: 'compact-list',
      viewportWidth: 700,
      grouping: 'none',
    });

    function entrySize(rows: typeof detailed) {
      return rows.find(row => row.type === 'list-entry')?.size ?? 0;
    }

    expect(entrySize(larger)).toBeGreaterThan(entrySize(detailed));
    expect(entrySize(compact)).toBeLessThan(entrySize(detailed));

    function tiles(sizePct: number, adaptiveLayout = true) {
      return createFileBrowserVirtualRows({
        entries: [entry],
        layout: 'grid',
        viewMode: 'photos',
        viewportWidth: 700,
        sizePct,
        adaptiveLayout,
        grouping: 'none',
      }).find(row => row.type === 'grid-items');
    }

    expect(tiles(150)?.columnCount).toBeLessThan(tiles(70)?.columnCount ?? 0);
    expect(tiles(150)?.size).toBeGreaterThan(tiles(70)?.size ?? 0);
    expect(tiles(100, false)?.columnWidth).toBe(getViewMetrics('photos').minWidth);
    expect(tiles(100, true)?.columnWidth).toBeGreaterThan(getViewMetrics('photos').minWidth);
  });
});
