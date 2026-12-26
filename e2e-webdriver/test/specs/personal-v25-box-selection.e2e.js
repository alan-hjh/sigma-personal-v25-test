// SPDX-License-Identifier: GPL-3.0-or-later
//
// Actual WebView2 end-to-end regression. W3C mouse/keyboard/wheel inputs only;
// browser.execute observes real rendered DOM and hit points, never writes DOM,
// dispatches events, invokes commands or reaches hidden stores.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { $, browser } from '@wdio/globals';
import {
  focusWindowThatContainsMainSidebar,
  getNavigatorCurrentPath,
  openNavigatorFromSidebar,
  waitForNavigatorDirectoryListing,
  waitForPathname,
} from '../helpers/main-window.js';
import { createPersonalFixture } from '../helpers/personal-v24-fixture.js';
import { renderedIntersections, selectionAfter } from '../helpers/personal-v25-box-geometry.js';

const ACTIVE_NAV = '[data-e2e-root="personal-v22-navigation"] .file-browser-toolbar[data-active-path]';
const SORT = '[data-personal-file-action="sort-view"]';
const OVERLAY = '.file-browser-box-selection-overlay';
const FILE_DRAG = '.file-browser-drag-overlay';
const POINTER = 'personalV25Mouse';
const KEYBOARD = 'personalV25Keyboard';
const keys = { Control: '\uE009', Shift: '\uE008', Escape: '\uE00C' };
const normalize = value => String(value ?? '').replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();

let fixture;
let expectedPaths = [];
let originalManifest = [];
let lastGeometry;

function fixtureManifest() {
  // The directory is made by createPersonalFixture, all four entries are
  // known regular files. A surprise directory, reparse point or new file is
  // reported, not removed by this test.
  return fs.readdirSync(fixture.right).sort().map(name => {
    const item = path.join(fixture.right, name);
    const info = fs.lstatSync(item);
    assert.ok(info.isFile() && !info.isSymbolicLink(), 'Unexpected non-regular item in synthetic drag fixture.');
    return [name, fs.readFileSync(item, 'base64')];
  });
}

function assertFixtureUnchanged() {
  assert.deepEqual(fixtureManifest(), originalManifest, 'Mouse gesture modified the synthetic directory.');
}

function pointer(actions) {
  return browser.performActions([{
    type: 'pointer', id: POINTER, parameters: { pointerType: 'mouse' }, actions,
  }]);
}

function keyboard(actions) {
  return browser.performActions([{ type: 'key', id: KEYBOARD, actions }]);
}

const move = (point, duration = 100) => ({ type: 'pointerMove', duration, origin: 'viewport', x: point.x, y: point.y });

async function observe() {
  const observed = await browser.execute(({ target, overlaySelector, dragSelector }) => {
    const norm = value => String(value ?? '').replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();
    const pane = [...document.querySelectorAll('.file-browser[data-pane-path]')]
      .find(node => norm(node.getAttribute('data-pane-path')) === target);
    const viewport = pane?.querySelector('.file-browser__scroll-area-viewport');
    const entries = viewport?.querySelector('[data-e2e-root="file-browser-entries"]');
    if (!pane || !viewport || !entries) return null;
    const rect = element => {
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const visibleBounds = rect(viewport);
    const minX = Math.max(30, Math.ceil(visibleBounds.left + 30));
    const maxX = Math.min(innerWidth - 30, Math.floor(visibleBounds.right - 30));
    const minY = Math.max(8, Math.ceil(visibleBounds.top + 9));
    const maxY = Math.min(innerHeight - 9, Math.floor(visibleBounds.bottom - 12));
    const within = ({ x, y }) => x >= minX && x <= maxX && y >= minY && y <= maxY;
    const protectedArea = '[data-file-drag-content],button,input,textarea,select,a,[contenteditable],[role="checkbox"],.file-browser-list-view__entry-tags';
    const inside = (point, node) => {
      if (!within(point)) return false;
      const hit = document.elementFromPoint(point.x, point.y);
      return !!hit && node.contains(hit);
    };
    const blank = point => {
      if (!within(point)) return false;
      const hit = document.elementFromPoint(point.x, point.y);
      if (!hit || !viewport.contains(hit)) return false;
      // Resizable panel groups above the viewport also have data-orientation.
      // Only controls, entries and scrollbar blockers INSIDE this viewport
      // can disqualify a genuine empty point in its rendered file list.
      const blocker = hit.closest('[data-entry-path],button,input,textarea,select,a,[contenteditable],[role="checkbox"],[role="scrollbar"],[data-orientation],.sigma-ui-scroll-area-scrollbar');
      return !blocker || blocker === viewport || !viewport.contains(blocker);
    };
    const rowNodes = [...entries.querySelectorAll('[data-entry-path]')];
    const rows = rowNodes.map(node => {
      const box = rect(node);
      const centerY = Math.floor((box.top + box.bottom) / 2);
      const centerX = Math.floor((Math.max(box.left, minX) + Math.min(box.right, maxX)) / 2);
      const visibleMidX = (Math.max(box.left, visibleBounds.left) + Math.min(box.right, visibleBounds.right)) / 2;
      const rightHalfStart = Math.max(minX, Math.ceil(visibleMidX));
      const candidates = [];
      for (let x = Math.min(maxX, Math.floor(box.right - 3)); x >= rightHalfStart; x -= 3) {
        const point = { x, y: centerY };
        const hit = document.elementFromPoint(point.x, point.y);
        if (inside(point, node) && hit?.closest('[data-entry-path]') === node && !hit.closest(protectedArea)) {
          candidates.push(point);
          break;
        }
      }
      const text = node.querySelector('.file-browser-list-view__entry-text, .file-browser-grid-card__name');
      const textRect = text ? rect(text) : null;
      const textPoint = textRect ? {
        x: Math.floor((Math.max(textRect.left, minX) + Math.min(textRect.right, maxX)) / 2),
        y: Math.floor((textRect.top + textRect.bottom) / 2),
      } : null;
      return {
        path: norm(node.dataset.entryPath),
        rect: box,
        center: { x: centerX, y: centerY },
        centerHit: inside({ x: centerX, y: centerY }, node),
        rightBlank: candidates[0] ?? null,
        visibleMidX,
        textPoint: textPoint && inside(textPoint, text) ? textPoint : null,
        selected: node.hasAttribute('data-selected'),
        directory: node.hasAttribute('data-drop-target'),
      };
    }).sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
    const bottom = Math.max(...rows.map(row => row.rect.bottom));
    const blanks = [];
    for (let y = Math.max(minY, Math.ceil(bottom + 12)); y <= maxY && blanks.length !== 3; y += 5) {
      for (const x of [maxX - 8, Math.floor((minX + maxX) / 2), minX + 12]) {
        if (blank({ x, y })) blanks.push({ x, y });
        if (blanks.length === 3) break;
      }
    }
    let gridGap = null;
    for (let i = 0; i < rows.length - 1; i++) {
      const first = rows[i];
      const second = rows[i + 1];
      if (Math.abs(first.rect.top - second.rect.top) > 2 || second.rect.left <= first.rect.right) continue;
      const point = {
        x: Math.floor((first.rect.right + second.rect.left) / 2),
        y: Math.floor((first.rect.top + first.rect.bottom) / 2),
      };
      if (blank(point) && second.centerHit) {
        gridGap = { point, target: second.center };
        break;
      }
    }
    const visible = selector => [...document.querySelectorAll(selector)].some(node => {
      const box = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    });
    return {
      mode: entries.querySelector('.file-browser-grid-view') ? 'grid' : 'list',
      screen: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio, visualWidth: visualViewport?.width, visualHeight: visualViewport?.height },
      viewport: visibleBounds,
      scrollLeft: viewport.scrollLeft,
      scrollWidth: viewport.scrollWidth,
      clientWidth: viewport.clientWidth,
      rows, blanks, gridGap,
      selected: rows.filter(row => row.selected).map(row => row.path).sort(),
      overlay: visible(overlaySelector),
      fileDrag: visible(dragSelector),
      dragCount: document.querySelector(dragSelector)?.getAttribute('data-e2e-drag-entry-count') ?? null,
    };
  }, { target: normalize(fixture.right), overlaySelector: OVERLAY, dragSelector: FILE_DRAG });
  if (observed) lastGeometry = observed;
  return observed;
}

async function listing(mode) {
  let observed;
  let previous = '';
  await browser.waitUntil(async () => {
    observed = await observe();
    if (observed?.mode !== mode
      || observed.rows.length !== expectedPaths.length
      || !observed.rows.every(row => row.centerHit && !row.directory)
      || observed.rows.map(row => row.path).sort().join('\n') !== expectedPaths.join('\n')) {
      previous = '';
      return false;
    }
    // Require two successive CSS geometry samples to settle. DPI, viewport
    // coordinates and virtual positions must be stable before a gesture.
    const signature = JSON.stringify([observed.screen, observed.viewport, observed.scrollLeft, observed.rows.map(row => row.rect)]);
    const stable = previous === signature;
    previous = signature;
    return stable;
  }, { timeout: 20000, interval: 150, timeoutMsg: 'All four plain synthetic rows/cards must be rendered stably in the active fixture pane.' });
  return observed;
}

async function controlPoint(selector, pointerPoint = null) {
  return browser.execute((sel, point) => {
    const node = document.querySelector(sel);
    if (!node || node.matches(':disabled,[aria-disabled="true"],[data-disabled]')) return null;
    const rect = node.getBoundingClientRect();
    const x = Math.floor(rect.left + rect.width / 2);
    const y = Math.floor(rect.top + rect.height / 2);
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null;
    const hit = document.elementFromPoint(x, y);
    return {
      x, y,
      hittable: !!hit && node.contains(hit),
      tooltipBlocking: !!hit && !node.contains(hit) && !!hit.closest('.sigma-ui-tooltip-content'),
      pointerHittable: !!point && node.contains(document.elementFromPoint(point.x, point.y)),
    };
  }, selector, pointerPoint);
}

async function clickControl(selector) {
  const element = $(selector);
  await element.waitForDisplayed({ timeout: 15000 });
  await element.scrollIntoView();
  try {
    await browser.waitUntil(async () => {
      const before = await controlPoint(selector);
      if (!before || (!before.hittable && !before.tooltipBlocking)) return false;
      // Dismiss a transitory hover blocker by moving the REAL pointer to the
      // intended control, then recheck its actual hit point. Never force click.
      await pointer([move(before)]);
      const after = await controlPoint(selector, before);
      return !!after && after.hittable && after.pointerHittable
        && Math.abs(before.x - after.x) <= 1 && Math.abs(before.y - after.y) <= 1;
    }, { timeout: 15000, interval: 150, timeoutMsg: 'Visible control did not settle at a pointer-hittable center: ' + selector });
    await pointer([{ type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }]);
  }
  finally {
    await browser.releaseActions();
  }
}

async function navigateToFixture() {
  await clickControl(`${ACTIVE_NAV} .address-bar__edit-button`);
  const input = $('[role="dialog"] input');
  await input.waitForDisplayed({ timeout: 15000 });
  await input.setValue(fixture.right);
  await browser.keys('Enter');
  await browser.waitUntil(async () => normalize(await getNavigatorCurrentPath()) === normalize(fixture.right), {
    timeout: 30000, interval: 150, timeoutMsg: 'Visible breadcrumb did not match the synthetic test fixture.',
  });
  await waitForNavigatorDirectoryListing();
}

async function setLayout(mode) {
  if ((await observe())?.mode === mode) return;
  await clickControl(SORT);
  await clickControl(`[data-e2e-action="view-${mode}"]`);
  await browser.keys('Escape');
  await listing(mode);
}

/** Re-observe actual selection attributes; no store/query mutation or dispatch. */
async function assertSelection(expected) {
  const sorted = [...expected].sort();
  await browser.waitUntil(async () => {
    const value = await observe();
    return value && value.selected.join('\n') === sorted.join('\n');
  }, { timeout: 6000, interval: 100, timeoutMsg: 'Rendered selected paths did not match: ' + JSON.stringify(sorted) });
}

async function clickPoint(point) {
  assert.ok(point, 'Expected a verified pointer hit point.');
  try {
    await pointer([move(point), { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }]);
  }
  finally {
    await browser.releaseActions();
  }
  // Avoid OS double-click coalescing across cases (not a test substitute).
  await browser.pause(650);
}

async function waitOverlay(expectedType) {
  await browser.waitUntil(async () => {
    const value = await observe();
    return expectedType === 'marquee'
      ? value?.overlay && !value.fileDrag
      : value?.fileDrag && !value.overlay;
  }, { timeout: 5000, interval: 100, timeoutMsg: 'Real pointer hold did not produce the expected ' + expectedType + ' overlay.' });
}

async function waitNoOverlays() {
  await browser.waitUntil(async () => {
    const value = await observe();
    return value && !value.overlay && !value.fileDrag;
  }, { timeout: 5000, interval: 100, timeoutMsg: 'Drag overlays remained active after release or cancel.' });
}

async function marquee(start, end, modifier) {
  const before = await observe();
  assert.ok(before && start && end, 'Missing rendered gesture start/end.');
  const intersection = renderedIntersections(before.rows, start, end);
  assert.ok(intersection.length > 0, 'The planned physical rectangle intersects no rendered fixture entries.');
  const expected = selectionAfter(before.selected, intersection, modifier);
  try {
    if (modifier) await keyboard([{ type: 'keyDown', value: keys[modifier] }]);
    // Three genuine held movements, reaching the planned rectangle inside the viewport.
    await pointer([
      move(start), { type: 'pointerDown', button: 0 },
      move({ x: Math.round((start.x + end.x) / 2), y: Math.round((start.y + end.y) / 2) }, 120),
      move(end, 180), { type: 'pause', duration: 180 },
    ]);
    await waitOverlay('marquee');
    await assertSelection(expected);
    await pointer([{ type: 'pointerUp', button: 0 }]);
    if (modifier) await keyboard([{ type: 'keyUp', value: keys[modifier] }]);
    await waitNoOverlays();
    await assertSelection(expected);
  }
  finally {
    await browser.releaseActions();
  }
  assertFixtureUnchanged();
  return expected;
}

async function cancelledInternalDrag(start, end, count) {
  assert.ok(start && end, 'Missing actual drag start/end.');
  const before = await observe();
  // Both endpoints are strictly INSIDE the same plain synthetic folder's
  // viewport. No sidebar, directory target, cross-pane or OS-boundary drop.
  for (const point of [start, end]) {
    assert.ok(point.x > before.viewport.left + 8 && point.x < before.viewport.right - 8
      && point.y > before.viewport.top + 8 && point.y < before.viewport.bottom - 8,
    'Unsafe internal drag endpoint.');
  }
  try {
    await pointer([move(start), { type: 'pointerDown', button: 0 }, move(end, 240), { type: 'pause', duration: 200 }]);
    await waitOverlay('file drag');
    assert.equal(Number((await observe()).dragCount), count, 'Actual drag overlay payload count mismatch.');
    // Real Escape goes through the existing dismissal layer and cancels before
    // pointer release; neither an internal nor native external drop is made.
    await keyboard([{ type: 'keyDown', value: keys.Escape }, { type: 'keyUp', value: keys.Escape }]);
    await waitNoOverlays();
    await pointer([{ type: 'pointerUp', button: 0 }]);
  }
  finally {
    await browser.releaseActions();
  }
  await waitNoOverlays();
  assertFixtureUnchanged();
}

function pickBottomBox(geometry, fromIndex) {
  const start = geometry.blanks[0];
  const row = geometry.rows[fromIndex];
  const end = row?.center;
  assert.ok(start && end && row.centerHit, 'No bottom blank area or real file row available.');
  assert.ok(Math.abs(start.x - end.x) > 8 && Math.abs(start.y - end.y) > 8, 'Physical box too small.');
  return [start, end];
}

describe('Personal V2.5 actual left-button box-selection regression', () => {
  before(async () => {
    fixture = createPersonalFixture();
    // Four short plain files, no directories in the exercised listing.
    expectedPaths = [
      fixture.rightFile,
      fixture.createFile(path.join('right', 'A.txt'), 'A synthetic'),
      fixture.createFile(path.join('right', 'B.txt'), 'B synthetic'),
      fixture.createFile(path.join('right', 'C.txt'), 'C synthetic'),
    ].map(normalize).sort();
    originalManifest = fixtureManifest();
    await focusWindowThatContainsMainSidebar();
    await clickControl('button.nav-sidebar-item[data-e2e-page="settings"]');
    await waitForPathname('/settings');
    await clickControl('[data-e2e-settings-category="files"]');
    const boxSetting = $('[data-e2e-action="box-selection-setting"]');
    await boxSetting.waitForExist({ timeout: 30000 });
    await boxSetting.scrollIntoView();
    assert.equal(await boxSetting.getAttribute('aria-checked'), 'true', 'Fresh isolated profile must enable box selection without a manual repair.');
    await openNavigatorFromSidebar();
    await navigateToFixture();
    await setLayout('list');
    await listing('list');
  });

  afterEach(async function () {
    if (this.currentTest?.state === 'failed') {
      const nativeRect = await browser.getWindowRect().catch(() => null);
      console.error('Actual box-selection failure geometry', JSON.stringify({ nativeRect, geometry: lastGeometry }));
      // WDIO config captures screenshot + page failure artifacts. Never invoke
      // hidden app state for diagnosis.
    }
    await browser.releaseActions();
    if (fixture) assertFixtureUnchanged();
  });

  after(async () => {
    if (!fixture) return;
    try {
      await browser.releaseActions();
      await clickControl('button.nav-sidebar-item[value="home"]');
      await waitForPathname('/');
    }
    finally {
      fixture.cleanup(); // exact created ordinary files only; no recursion
    }
  });

  it('marquees from blank detail-list space, with exact selected paths', async () => {
    const g = await listing('list');
    const [start, end] = pickBottomBox(g, 2);
    const selected = await marquee(start, end);
    assert.deepEqual(selected, g.rows.slice(2).map(row => row.path).sort());
  });

  it('starts a marquee from the unused RIGHT HALF of an unselected detail row', async () => {
    const initial = await listing('list');
    await clickPoint(initial.blanks[0]);
    await assertSelection([]);
    const g = await listing('list');
    const start = g.rows[0].rightBlank;
    const end = g.rows[2].center;
    assert.ok(start, 'No actual unused right-half point in the unselected detail row.');
    assert.ok(!g.rows[0].selected && start.x >= g.rows[0].visibleMidX);
    const selected = await marquee(start, end);
    assert.deepEqual(selected, g.rows.slice(0, 3).map(row => row.path).sort());
  });

  it('applies Ctrl toggle and Shift append without disturbing paths outside the rectangle', async () => {
    let g = await listing('list');
    await clickPoint(g.blanks[0]);
    await assertSelection([]);
    g = await listing('list');
    assert.ok(g.rows[0].rightBlank);
    const base = await marquee(g.rows[0].rightBlank, g.rows[2].center);
    assert.equal(base.length, 3);
    g = await listing('list');
    const [start, end] = pickBottomBox(g, 2);
    const toggled = await marquee(start, end, 'Control');
    assert.deepEqual(toggled, g.rows.filter((_, index) => index !== 2).map(row => row.path).sort());
    g = await listing('list');
    const [appendStart, appendEnd] = pickBottomBox(g, 2);
    const appended = await marquee(appendStart, appendEnd, 'Shift');
    assert.deepEqual(appended, expectedPaths);
  });

  it('keeps ordinary unselected right-cell, filename and empty-space clicks unchanged', async () => {
    let g = await listing('list');
    await clickPoint(g.blanks[0]);
    await assertSelection([]);
    g = await listing('list');
    await clickPoint(g.rows[1].rightBlank);
    await assertSelection([g.rows[1].path]);
    g = await listing('list');
    await clickPoint(g.rows[0].textPoint);
    await assertSelection([g.rows[0].path]);
    g = await listing('list');
    await clickPoint(g.blanks[0]);
    await assertSelection([]);
  });

  it('preserves selected-row group drag and a filename drag; Escape cancels them in the fixture', async () => {
    let g = await listing('list');
    const selected = await marquee(...pickBottomBox(g, 2));
    assert.equal(selected.length, 2);
    g = await listing('list');
    const selectedRow = g.rows[2];
    assert.ok(selectedRow.selected && selectedRow.rightBlank, 'Selected-row unused-cell real hit point unavailable.');
    await cancelledInternalDrag(selectedRow.rightBlank, g.rows[1].center, 2);
    await assertSelection(selected);
    g = await listing('list');
    await clickPoint(g.blanks[0]);
    await assertSelection([]);
    g = await listing('list');
    // Start on actual filename, not empty-cell area. No outside-app drag.
    await cancelledInternalDrag(g.rows[0].textPoint, g.rows[1].center, 1);
  });

  it('keeps the physical right-half detail-row marquee accurate after a real horizontal scroll', async () => {
    let g = await listing('list');
    await clickPoint(g.blanks[0]);
    await assertSelection([]);
    g = await listing('list');
    // The isolated profile may start with enough width to display every
    // column. Widen the real Name header using its accessible resize handle
    // if needed; never set scrollLeft or a width in the DOM/store.
    if (g.scrollWidth - g.clientWidth < 50) {
      const handle = await browser.execute(() => {
        const node = document.querySelector('.file-browser-list-view__header-cell[data-list-column-id="name"] .file-browser-list-view__header-resize-handle');
        const rect = node?.getBoundingClientRect();
        if (!rect || !node) return null;
        const x = Math.floor(rect.left + rect.width / 2);
        const y = Math.floor(rect.top + rect.height / 2);
        return node.contains(document.elementFromPoint(x, y)) ? { x, y, maxX: innerWidth - 35 } : null;
      });
      assert.ok(handle && handle.maxX - handle.x > 65, 'Cannot safely widen actual Name column.');
      try {
        await pointer([move(handle), { type: 'pointerDown', button: 0 }, move({
          x: Math.min(handle.maxX, handle.x + 480), y: handle.y,
        }, 300), { type: 'pointerUp', button: 0 }]);
      }
      finally {
        await browser.releaseActions();
      }
      await browser.waitUntil(async () => {
        const now = await observe();
        return now && now.scrollWidth - now.clientWidth >= 50;
      }, { timeout: 6000, interval: 100, timeoutMsg: 'Real Name-column resize did not create horizontal overflow.' });
    }
    g = await listing('list');
    const wheel = {
      x: Math.floor((g.viewport.left + g.viewport.right) / 2),
      y: Math.floor((g.viewport.top + g.viewport.bottom) / 2),
    };
    await browser.performActions([{
      type: 'wheel', id: 'personalV25Wheel',
      actions: [{ type: 'scroll', origin: 'viewport', ...wheel, deltaX: 220, deltaY: 0, duration: 250 }],
    }]);
    await browser.releaseActions();
    await browser.waitUntil(async () => (await observe())?.scrollLeft > 25, {
      timeout: 5000, interval: 100, timeoutMsg: 'Actual W3C horizontal wheel did not scroll the listing.',
    });
    g = await listing('list');
    const beforeScroll = g.scrollLeft;
    assert.ok(g.rows[0].rightBlank, 'No usable right-half hit after horizontal scrolling.');
    const box = await marquee(g.rows[0].rightBlank, g.rows[2].center);
    assert.deepEqual(box, g.rows.slice(0, 3).map(row => row.path).sort());
    assert.ok(Math.abs((await observe()).scrollLeft - beforeScroll) <= 1,
      'Non-edge box gesture unexpectedly changed horizontal scroll position.');
  });

  it('marquees from a real grid inter-card gap and from blank grid space', async () => {
    await setLayout('grid');
    let g = await listing('grid');
    await clickPoint(g.blanks[0]);
    await assertSelection([]);
    g = await listing('grid');
    assert.ok(g.gridGap, 'No two visible adjacent grid cards with a real pointer-hittable gap.');
    const fromGap = await marquee(g.gridGap.point, {
      x: g.gridGap.target.x,
      y: g.gridGap.target.y + 12,
    });
    assert.ok(fromGap.length >= 1);
    g = await listing('grid');
    const start = g.blanks[0];
    const end = g.rows[0].center;
    const fromBlank = await marquee(start, end);
    assert.ok(fromBlank.length >= 2, 'Blank-space grid rectangle must cover more than one actual card.');
    await setLayout('list');
  });

  // External OS drag is deliberately excluded: DoDragDrop can block the
  // WebDriver action channel and unrelated desktop windows are not test-owned.
});
