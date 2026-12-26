// SPDX-License-Identifier: GPL-3.0-or-later
// Actual WebView entry points; observe DOM only, never mutate its state.
import assert from 'node:assert/strict';
import path from 'node:path';
import zlib from 'node:zlib';
import { $, browser } from '@wdio/globals';
import {
  focusWindowThatContainsMainSidebar, getNavigatorCurrentPath,
  openNavigatorFromSidebar, waitForNavigatorDirectoryListing, waitForPathname,
} from '../helpers/main-window.js';
import { createPersonalFixture } from '../helpers/personal-v24-fixture.js';

const PANEL = '[data-e2e-action="view-layout-panel"]';
const ACTIVE_NAV = '[data-e2e-root="personal-v22-navigation"] .file-browser-toolbar[data-active-path]';
const normalize = value => String(value ?? '').replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();
let fixture;

// A synthetic landscape PNG, no network or user images.
function pngLandscape() {
  const crc32 = bytes => {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  const chunk = (name, data) => {
    const type = Buffer.from(name);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([type, data])));
    return Buffer.concat([length, type, data, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(120, 0);
  header.writeUInt32BE(60, 4);
  header[8] = 8; header[9] = 2;
  const pixels = Buffer.alloc(60 * (120 * 3 + 1), 100);
  for (let i = 0; i < 60; i++) pixels[i * (120 * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}

async function navigate(folder) {
  const editor = $(ACTIVE_NAV + ' .address-bar__edit-button');
  await editor.waitForDisplayed({ timeout: 15000 });
  await editor.click();
  const input = $('[role="dialog"] input');
  await input.waitForDisplayed({ timeout: 15000 });
  await input.setValue(folder);
  await browser.keys('Enter');
  await browser.waitUntil(async () => normalize(await getNavigatorCurrentPath()) === normalize(folder), { timeout: 30000 });
  await waitForNavigatorDirectoryListing();
}

async function showLayoutPanel() {
  const trigger = $(PANEL);
  await trigger.waitForDisplayed({ timeout: 15000 });
  if (!await $('[data-layout-choice="list"]').isDisplayed()) await trigger.click();
  await $('[data-layout-choice="list"]').waitForDisplayed({ timeout: 15000 });
}

function readView(folder) {
  return browser.execute((target) => {
    const norm = value => String(value ?? '').replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();
    const pane = [...document.querySelectorAll('.file-browser[data-pane-path]')].find(node => norm(node.getAttribute('data-pane-path')) === target);
    const contents = pane?.querySelector('[data-view-mode]');
    if (!contents) return null;
    const list = contents.querySelector('[data-list-presentation]');
    const grid = contents.querySelector('[data-grid-presentation]');
    const entries = [...contents.querySelectorAll('[data-entry-path]')];
    const file = entries.find(e => e.getAttribute('data-entry-path')?.endsWith('Beta.txt')) ?? entries[0];
    const thumbnail = contents.querySelector('img.file-browser-grid-card__image--final');
    return {
      mode: contents.dataset.viewMode,
      list: list?.dataset.listPresentation ?? null,
      grid: grid?.dataset.gridPresentation ?? null,
      header: Boolean(contents.querySelector('.file-browser__list-header-shell')),
      columns: Boolean(pane.querySelector('.directory-columns--standalone')),
      count: entries.length,
      height: file?.getBoundingClientRect().height ?? 0,
      cardPresentation: grid?.querySelector('[data-card-presentation]')?.getAttribute('data-card-presentation') ?? null,
      thumbnail: thumbnail ? { naturalWidth: thumbnail.naturalWidth, fit: getComputedStyle(thumbnail).objectFit } : null,
    };
  }, normalize(folder));
}

async function choose(mode, folder) {
  await showLayoutPanel();
  const tile = $(`[data-layout-choice="${mode}"]`);
  await tile.click();
  await browser.waitUntil(async () => {
    const view = await readView(folder);
    return view?.mode === mode && view.count > 0;
  }, { timeout: 15000, timeoutMsg: 'Actual rendered view did not change: ' + mode });
  await browser.keys('Escape');
  return readView(folder);
}

describe('Personal V2.5 six actual folder views', () => {
  before(async () => {
    fixture = createPersonalFixture();
    fixture.createFile(path.join('left', 'Landscape.png'), pngLandscape());
    await focusWindowThatContainsMainSidebar();
    await openNavigatorFromSidebar();
    await navigate(fixture.left);
  });
  after(async () => {
    if (fixture) {
      // Leave the created folder before deleting only its known fixture files.
      try {
        await $('button.nav-sidebar-item[value="home"]').click();
        await waitForPathname('/');
      }
      finally {
        fixture.cleanup();
      }
    }
  });

  it('renders six genuinely distinct presentations, actual photo thumbnail and ancestor columns', async () => {
    const detailed = await choose('list', fixture.left);
    assert.equal(detailed.list, 'list');
    assert.equal(detailed.header, true);
    const beta = $('.file-browser-list-view__entry[data-entry-path$="Beta.txt"]');
    const before = await beta.getSize();
    await beta.$('.file-browser-list-view__entry-text').click();
    await browser.waitUntil(async () => await beta.getAttribute('data-selected') !== null, { timeout: 10000 });
    const selectedStyle = await browser.execute(() => {
      const row = document.querySelector('.file-browser-list-view__entry[data-selected]');
      const style = row && getComputedStyle(row, '::before');
      return style ? { bar: style.borderInlineStartWidth, color: style.borderInlineStartColor, background: style.backgroundColor, pointerEvents: style.pointerEvents } : null;
    });
    assert.equal(selectedStyle?.bar, '3px');
    assert.equal(selectedStyle?.color, 'rgb(130, 201, 246)');
    assert.notEqual(selectedStyle?.background, 'rgba(0, 0, 0, 0)');
    assert.equal(selectedStyle?.pointerEvents, 'none');
    assert.deepEqual(await beta.getSize(), before, 'Selection accent must not change row geometry.');

    const compact = await choose('compact-list', fixture.left);
    assert.equal(compact.list, 'compact-list');
    assert.equal(compact.header, false);
    assert.ok(compact.height < detailed.height);
    const cards = await choose('cards', fixture.left);
    const grid = await choose('grid', fixture.left);
    const photos = await choose('photos', fixture.left);
    assert.equal(cards.cardPresentation, 'cards');
    assert.equal(grid.cardPresentation, 'grid');
    assert.equal(photos.cardPresentation, 'photos');
    assert.ok(cards.height < grid.height && photos.height > grid.height);
    const photoCard = $('.file-browser-grid-card[data-entry-path$="Landscape.png"]');
    await photoCard.waitForExist({ timeout: 15000 });
    await photoCard.scrollIntoView();
    await browser.waitUntil(async () => {
      const view = await readView(fixture.left);
      return view?.thumbnail?.naturalWidth > 0 && view.thumbnail.fit === 'contain';
    }, { timeout: 30000, timeoutMsg: 'Synthetic PNG did not render as an uncropped photo.' });
    const columns = await choose('columns', fixture.left);
    assert.equal(columns.columns, true);
    assert.equal(columns.list, 'columns');
    const ancestor = $('.directory-columns--standalone .directory-columns__heading');
    await ancestor.waitForDisplayed({ timeout: 15000 });
    // Only observe ancestor UI, no external filesystem action.
  });

  it('persists a different view size and mode for this folder, not its neighbor', async () => {
    const initial = await choose('list', fixture.left);
    await showLayoutPanel();
    const slider = $('[data-e2e-action="view-size"]');
    await slider.waitForDisplayed({ timeout: 15000 });
    await slider.click();
    await browser.keys('End');
    await browser.keys('Escape');
    await browser.waitUntil(async () => (await readView(fixture.left))?.height > initial.height, { timeout: 15000 });
    const bigger = (await readView(fixture.left)).height;
    await choose('cards', fixture.left);
    await navigate(fixture.right);
    const right = await readView(fixture.right);
    assert.equal(right.mode, 'list');
    assert.ok(right.height < bigger);
    await navigate(fixture.left);
    assert.equal((await readView(fixture.left)).mode, 'cards');
    assert.equal((await choose('list', fixture.left)).height, bigger);
  });
});
