// SPDX-License-Identifier: GPL-3.0-or-later
// Opt-in actual interactive Windows WebView2 timings, not a cross-app benchmark.
// Driver executes only read-only geometry queries and genuine W3C user input.
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { $, browser } from '@wdio/globals';
import {
  focusWindowThatContainsMainSidebar, openNavigatorFromSidebar,
  getNavigatorCurrentPath, waitForPathname,
} from '../helpers/main-window.js';
import { createPersonalFixture } from '../helpers/personal-v24-fixture.js';
import { renderedIntersections } from '../helpers/personal-v25-box-geometry.js';
import { summarizeDurations } from '../helpers/personal-v25-performance.js';

const ACTIVE_NAV = '[data-e2e-root="personal-v22-navigation"] .file-browser-toolbar[data-active-path]';
const normalize = value => String(value ?? '').replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();
const move = point => ({ type: 'pointerMove', origin: 'viewport', x: point.x, y: point.y, duration: 0 });
const down = button => ({ type: 'pointerDown', button });
const up = button => ({ type: 'pointerUp', button });
async function pointer(actions) {
  return browser.performActions([{ type: 'pointer', id: 'personV25PerfMouse', parameters: { pointerType: 'mouse' }, actions }]);
}

async function state(targetPath) {
  return browser.execute(target => {
    const norm = value => String(value ?? '').replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();
    const pane = [...document.querySelectorAll('.file-browser[data-pane-path]')]
      .find(node => norm(node.getAttribute('data-pane-path')) === target);
    const viewport = pane?.querySelector('.file-browser__scroll-area-viewport');
    const entries = viewport?.querySelector('[data-e2e-root="file-browser-entries"]');
    const status = pane?.querySelector('[data-e2e-total-count]');
    if (!pane || !viewport || !entries || !status) return null;
    const rect = element => {
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const view = rect(viewport);
    const left = Math.max(3, Math.ceil(view.left + 4));
    const right = Math.min(innerWidth - 4, Math.floor(view.right - 15));
    const top = Math.max(3, Math.ceil(view.top + 5));
    const bottom = Math.min(innerHeight - 4, Math.floor(view.bottom - 5));
    const isHittable = (point, node) => !!point && point.x >= left && point.x <= right && point.y >= top
      && point.y <= bottom && node.contains(document.elementFromPoint(point.x, point.y));
    const rows = [...entries.querySelectorAll('.file-browser-list-view__entry[data-entry-path]')]
      .map(node => {
        const box = rect(node);
        const y = Math.floor((box.top + box.bottom) / 2);
        const text = node.querySelector('.file-browser-list-view__entry-text');
        const textBox = text && rect(text);
        const textPoint = textBox ? { x: Math.floor((Math.max(textBox.left, left) + Math.min(textBox.right, right)) / 2), y } : null;
        let blank = null;
        for (let x = Math.min(right, Math.floor(box.right - 3)); x >= Math.max(left, Math.ceil((box.left + Math.min(box.right, view.right)) / 2)); x -= 4) {
          const target = { x, y };
          const hit = document.elementFromPoint(x, y);
          if (isHittable(target, node) && !hit.closest('[data-file-drag-content],button,input,a,[role="checkbox"]')) {
            blank = target;
            break;
          }
        }
        return {
          rect: box, path: norm(node.dataset.entryPath), blank,
          textPoint: isHittable(textPoint, node) ? textPoint : null,
          selected: node.hasAttribute('data-selected'), directory: node.hasAttribute('data-drop-target'),
        };
      }).filter(row => row.rect.top >= top && row.rect.bottom <= bottom)
      .sort((a, b) => a.rect.top - b.rect.top);
    const visible = selector => [...document.querySelectorAll(selector)].some(node => {
      const box = node.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && getComputedStyle(node).visibility !== 'hidden';
    });
    return {
      count: Number(status.getAttribute('data-e2e-total-count')),
      selectedCount: Number(status.getAttribute('data-e2e-selected-count')),
      rows, scrollTop: viewport.scrollTop, scrollHeight: viewport.scrollHeight,
      clientHeight: viewport.clientHeight, view, right, left,
      loading: !!pane.querySelector('[data-e2e-root="file-browser-loading"]'),
      context: visible('[role="menu"][data-state="open"]'),
      marquee: visible('.file-browser-box-selection-overlay'),
      fileDrag: visible('.file-browser-drag-overlay'),
    };
  }, normalize(targetPath));
}

async function waitFor(poll, message) {
  let value;
  await browser.waitUntil(async () => !!(value = await poll()), {
    timeout: 30000, interval: 50, timeoutMsg: message,
  });
  return value;
}

async function navigate(directory, count) {
  const edit = $(`${ACTIVE_NAV} .address-bar__edit-button`);
  await edit.waitForClickable({ timeout: 15000 });
  await edit.click();
  const input = $('[role="dialog"] input');
  await input.waitForDisplayed({ timeout: 15000 });
  await input.setValue(directory);
  const begin = performance.now();
  await browser.keys('Enter');
  await waitFor(async () => {
    if (normalize(await getNavigatorCurrentPath()) !== normalize(directory)) return false;
    const g = await state(directory);
    return g && !g.loading && g.count === count && g.rows.length >= Math.min(3, count)
      && g.rows.some(row => row.textPoint) && g;
  }, 'Actual destination did not render its full synthetic entry count and hittable rows.');
  return performance.now() - begin;
}

async function contextTiming(directory) {
  const g = await state(directory);
  const point = g.rows.find(row => row.textPoint && !row.directory)?.textPoint;
  assert.ok(point, 'No actual file row for context menu.');
  await pointer([move(point)]);
  const begin = performance.now();
  try {
    await pointer([down(2), up(2)]);
    await waitFor(async () => (await state(directory))?.context, 'Actual context menu did not become visible.');
    return performance.now() - begin;
  }
  finally {
    await browser.keys('Escape');
    await browser.releaseActions();
    await waitFor(async () => !(await state(directory))?.context, 'Real context-menu Escape did not close it.');
  }
}

async function marqueeTiming(directory) {
  const g = await state(directory);
  const firstIndex = g.rows.findIndex((row, index) => !!row.blank && !row.selected && index + 2 < g.rows.length);
  assert.ok(firstIndex >= 0, 'No actual unselected right-half hit for marquee.');
  const row = g.rows[firstIndex];
  const start = row.blank;
  const target = g.rows[firstIndex + 2];
  const end = { x: Math.max(g.left + 4, start.x - 45), y: Math.floor((target.rect.top + target.rect.bottom) / 2) };
  const expected = renderedIntersections(g.rows, start, end);
  assert.ok(expected.length >= 2 && start.x - end.x > 8, 'Expected a visible multi-row rectangle.');
  await pointer([move(start)]);
  const begin = performance.now();
  try {
    await pointer([down(0), { ...move(end), duration: 125 }]);
    await waitFor(async () => {
      const actual = await state(directory);
      return actual?.marquee && !actual.fileDrag
        && JSON.stringify(actual.rows.filter(r => r.selected).map(r => r.path).sort()) === JSON.stringify(expected)
        && actual.selectedCount === expected.length;
    }, 'Actual marquee did not select the expected rendered rows.');
    await pointer([up(0)]);
    await waitFor(async () => {
      const actual = await state(directory);
      return actual && !actual.marquee && !actual.fileDrag && actual.selectedCount === expected.length;
    }, 'Marquee release did not preserve selection.');
    return performance.now() - begin;
  }
  finally {
    await browser.releaseActions();
  }
}

async function scrollTiming(directory) {
  const g = await state(directory);
  assert.ok(g.scrollHeight - g.clientHeight > 300, 'Synthetic listing cannot exercise real scrolling.');
  const x = Math.floor((g.left + g.right) / 2);
  const y = Math.floor((g.view.top + g.view.bottom) / 2);
  const first = g.rows[0].path;
  const begin = performance.now();
  await browser.performActions([{
    type: 'wheel', id: 'personV25PerfWheel',
    actions: [{ type: 'scroll', origin: 'viewport', x, y, deltaX: 0, deltaY: 360, duration: 125 }],
  }]);
  await browser.releaseActions();
  await waitFor(async () => {
    const actual = await state(directory);
    return actual && actual.scrollTop > g.scrollTop + 10
      && actual.rows.some(row => row.textPoint) && actual.rows[0]?.path !== first;
  }, 'Actual wheel did not advance rendered virtual rows.');
  return performance.now() - begin;
}

async function folderSizeTiming(fixture, count, expectedBytes) {
  await navigate(fixture.root, 3);
  const findSize = () => browser.execute((target) => {
    const norm = value => String(value ?? '').replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();
    const control = [...document.querySelectorAll('[data-folder-size-path]')]
      .find(node => norm(node.getAttribute('data-folder-size-path')) === target);
    if (!control) return null;
    const rect = control.getBoundingClientRect();
    const point = { x: Math.floor(rect.left + rect.width / 2), y: Math.floor(rect.top + rect.height / 2) };
    return {
      state: control.getAttribute('data-folder-size-state'),
      bytes: control.getAttribute('data-folder-size-bytes'),
      point, hittable: control.contains(document.elementFromPoint(point.x, point.y)),
    };
  }, normalize(fixture.right));
  const size = await waitFor(async () => {
    const value = await findSize();
    return value?.state === 'unknown' && value.hittable && value;
  }, 'Manual folder size must show a real clickable unknown value; no automatic scan.');
  await pointer([move(size.point)]);
  const begin = performance.now();
  try {
    await pointer([down(0), up(0)]);
    await waitFor(async () => {
      const value = await findSize();
      return value?.state === 'complete' && Number(value.bytes) === expectedBytes;
    }, `Actual explicit folder-size scan did not return exact bytes for ${count} synthetic files.`);
    return performance.now() - begin;
  }
  finally {
    await browser.releaseActions();
  }
}

describe('Personal V2.5 opt-in actual input performance (Debug, synthetic only)', function () {
  this.timeout(420000);
  before(async function () {
    if (process.env.SFM_E2E_PERFORMANCE !== '1') this.skip();
    assert.equal(process.platform, 'win32', 'Actual Windows WebView2 session required.');
    await focusWindowThatContainsMainSidebar();
    await openNavigatorFromSidebar();
  });

  for (const count of [100, 1000, 10000]) {
    it(`records verified P50/P95 across ${count} regular files`, async function () {
      const fixture = createPersonalFixture();
      const raw = { driverRoundtrip: [], directorySwitch: [], contextMenu: [], marquee125ms: [], wheel125ms: [], folderSizeFirstCalculation: [] };
      try {
        let expectedBytes = Buffer.byteLength('right pane');
        for (let n = 1; n < count; n++) {
          const content = `synthetic ${n}`;
          fixture.createFile(path.join('right', `benchmark-${String(n).padStart(5, '0')}.txt`), content);
          expectedBytes += Buffer.byteLength(content);
        }
        for (let sample = 0; sample < 5; sample++) {
          await navigate(fixture.left, 4);
          const started = performance.now();
          await browser.execute(() => performance.now());
          raw.driverRoundtrip.push(performance.now() - started);
          raw.directorySwitch.push(await navigate(fixture.right, count));
          raw.contextMenu.push(await contextTiming(fixture.right));
          raw.marquee125ms.push(await marqueeTiming(fixture.right));
          raw.wheel125ms.push(await scrollTiming(fixture.right));
        }
        raw.folderSizeFirstCalculation.push(await folderSizeTiming(fixture, count, expectedBytes));
        // Verify the exact fixture still exists unchanged, outside the timing
        // samples. Never treat an accidental move or modified file as fast.
        assert.equal(fs.readdirSync(fixture.right).length, count);
        assert.equal(fs.readFileSync(fixture.rightFile, 'utf8'), 'right pane');
        for (let n = 1; n < count; n++) {
          const name = `benchmark-${String(n).padStart(5, '0')}.txt`;
          const file = path.join(fixture.right, name);
          const stat = fs.lstatSync(file);
          assert.ok(stat.isFile() && !stat.isSymbolicLink(), 'Unexpected fixture substitution.');
          assert.equal(fs.readFileSync(file, 'utf8'), `synthetic ${n}`);
        }
        console.log('V25_INPUT_PERF ' + JSON.stringify({ regularFiles: count, timings: Object.fromEntries(
          Object.entries(raw).map(([key, values]) => [key, summarizeDurations(values)]),
        ), note: 'Debug actual input-to-observed UI; includes driver/poll/gesture overhead, not a native cross-app comparison; folder size n=1 first explicit calculation only.' }));
      }
      finally {
        // Remove only the exclusively created known synthetic files, never a real directory.
        await $('button.nav-sidebar-item[value="home"]').click();
        await waitForPathname('/');
        fixture.cleanup();
        await openNavigatorFromSidebar();
      }
    });
  }
});
