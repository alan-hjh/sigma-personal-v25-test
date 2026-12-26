import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { $, $$, browser } from '@wdio/globals';
import {
  focusWindowThatContainsMainSidebar,
  getNavigatorCurrentPath,
  openNavigatorFromSidebar,
  waitForNavigatorDirectoryListing,
} from '../helpers/main-window.js';

const normalizePath = value => value.replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();

async function waitForPath(target) {
  await browser.waitUntil(async () => normalizePath(await getNavigatorCurrentPath() || '') === normalizePath(target), {
    timeout: 30000,
    timeoutMsg: 'Navigator did not open the exact requested fixture path.',
  });
  await waitForNavigatorDirectoryListing();
}

async function editPath(target) {
  await $('.address-bar__edit-button').click();
  const input = $('[role="dialog"] input');
  await input.waitForDisplayed({ timeout: 15000 });
  await input.setValue(target);
  await browser.keys('Enter');
}

async function listEntryPaths() {
  const entries = Array.from(await $$('[data-e2e-root="file-browser-entries"] [data-entry-path]'));
  const paths = [];
  for (const entry of entries) paths.push(await entry.getAttribute('data-entry-path'));
  return paths;
}

describe('Personal V2.1 isolated navigation smoke', () => {
  let fixture;
  let left;
  let right;
  let alpha;
  let beta;

  before(() => {
    // Only files created by this test in a fresh OS temp directory are touched.
    fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'sigma-personal-navigation-'));
    left = path.join(fixture, 'left');
    right = path.join(fixture, 'right');
    fs.mkdirSync(left);
    fs.mkdirSync(right);
    alpha = path.join(left, 'alpha-中文.txt');
    beta = path.join(left, 'beta.txt');
    fs.writeFileSync(alpha, 'abc');
    fs.writeFileSync(beta, 'fixture only');
  });

  after(() => {
    if (!fixture || !fs.existsSync(fixture)) return;
    const tempRoot = fs.realpathSync(os.tmpdir());
    const target = fs.realpathSync(fixture);
    const relative = path.relative(tempRoot, target);
    assert.ok(relative.startsWith('sigma-personal-navigation-') && !relative.includes(path.sep)
      && !path.isAbsolute(relative), 'Refusing fixture cleanup outside the unique temp directory.');
    fs.rmSync(target, { recursive: true, force: true });
  });

  it('uses the real address editor, directory columns, and name filter', async () => {
    await focusWindowThatContainsMainSidebar();
    await openNavigatorFromSidebar();
    await waitForNavigatorDirectoryListing();
    await editPath(left);
    await waitForPath(left);

    // The ancestor column contains the sibling directory. Click it through UI,
    // not by setting private navigator state; then return via the same editor.
    const toggle = $('.directory-columns__toggle');
    await toggle.waitForDisplayed({ timeout: 10000 });
    // This isolated smoke begins with a fresh app profile and new tab.
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'Top directory columns should start collapsed');
    await toggle.click();
    let sibling;
    await browser.waitUntil(async () => {
      for (const entry of await $$('.directory-columns__entry')) {
        const title = await entry.getAttribute('data-entry-path') || (await entry.getAttribute('title'))?.split('\n').at(-1);
        if (title && normalizePath(title) === normalizePath(right)) {
          sibling = entry;
          return true;
        }
      }
      return false;
    }, { timeout: 30000, timeoutMsg: 'Sibling directory did not appear in the columns.' });
    await sibling.scrollIntoView();
    await sibling.click();
    await waitForPath(right);

    await editPath(left);
    await waitForPath(left);
    const rows = await $$('[data-e2e-root="file-browser-entries"] [data-entry-path]');
    assert.ok(rows.length >= 2, 'Expected both fixture files before filtering.');
    await rows[0].click();
    await browser.keys(['中', '文']);
    await browser.waitUntil(async () => {
      const paths = (await listEntryPaths()).map(normalizePath);
      return paths.includes(normalizePath(alpha)) && !paths.includes(normalizePath(beta));
    }, { timeout: 15000, timeoutMsg: 'Typed Chinese substring did not filter the current folder.' });

    await browser.keys('Escape');
    await browser.waitUntil(async () => {
      const paths = (await listEntryPaths()).map(normalizePath);
      return paths.includes(normalizePath(alpha)) && paths.includes(normalizePath(beta));
    }, { timeout: 15000, timeoutMsg: 'Escape did not restore both fixture rows.' });

    // Unavailable path is a visible error, not a previous suggestion being opened.
    const missing = path.join(fixture, 'not-created');
    await editPath(missing);
    await $('.address-bar-editor__submit-error').waitForDisplayed({ timeout: 30000 });
    assert.equal(normalizePath(await getNavigatorCurrentPath()), normalizePath(left));
    assert.equal(normalizePath(await $('[role="dialog"] input').getValue()), normalizePath(missing));
    await browser.keys('Escape');
  });

  it('uses actual V2.1 side and directory resize controls without moving files', async () => {
    await focusWindowThatContainsMainSidebar();
    await editPath(left);
    await waitForPath(left);
    const sidebar = $('.nav-sidebar');
    const sidebarToggle = $('.nav-sidebar-collapse');
    await sidebarToggle.waitForDisplayed();
    assert.equal(await sidebarToggle.getAttribute('aria-expanded'), 'true');
    const expandedWidth = await sidebar.getSize('width');
    await sidebarToggle.click();
    assert.equal(await sidebarToggle.getAttribute('aria-expanded'), 'false');
    assert.ok(await sidebar.getSize('width') < expandedWidth);
    await sidebarToggle.click();
    assert.equal(await sidebarToggle.getAttribute('aria-expanded'), 'true');

    const dragBy = async (selector, deltaX) => {
      const handle = $(selector);
      await handle.scrollIntoView();
      const center = await browser.execute((sel) => {
        const rect = document.querySelector(sel).getBoundingClientRect();
        return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + Math.min(rect.height / 2, 12)) };
      }, selector);
      await browser.performActions([{
        type: 'pointer',
        id: 'personalResizeMouse',
        parameters: { pointerType: 'mouse' },
        actions: [
          { type: 'pointerMove', duration: 0, origin: 'viewport', x: center.x, y: center.y },
          { type: 'pointerDown', button: 0 },
          { type: 'pointerMove', duration: 350, origin: 'viewport', x: center.x + deltaX, y: center.y },
          { type: 'pointerUp', button: 0 },
        ],
      }]);
      await browser.releaseActions();
    };

    const start = await sidebar.getSize('width');
    await dragBy('.nav-sidebar-resize', 42);
    assert.ok(await sidebar.getSize('width') > start + 20, 'Actual pointer drag did not widen sidebar.');
    await $('.nav-sidebar-resize').doubleClick();
    assert.ok(Math.abs(await sidebar.getSize('width') - expandedWidth) < 8, 'Double click should restore default sidebar width.');

    const toggle = $('.directory-columns__toggle');
    if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
    const columns = await $$('.directory-columns__column');
    assert.ok(columns.length > 1);
    const first = await columns[0].getSize('width');
    const second = await columns[1].getSize('width');
    await dragBy('.directory-columns__column:first-child .directory-columns__resize', 44);
    assert.ok(await columns[0].getSize('width') > first + 20);
    assert.equal(await columns[1].getSize('width'), second);
    await toggle.click();

    assert.ok(fs.existsSync(alpha) && fs.existsSync(beta), 'Reference-only layout actions must not move test files.');
  });

  it('calculates only the explicitly selected synthetic file through the real MD5 toolbar', async () => {
    await focusWindowThatContainsMainSidebar();
    await editPath(left);
    await waitForPath(left);
    const entrySelector = '[data-e2e-root="file-browser-entries"] [data-entry-path]';
    const findEntry = async target => {
      for (const entry of await $$(entrySelector)) {
        if (normalizePath(await entry.getAttribute('data-entry-path')) === normalizePath(target)) return entry;
      }
      throw new Error('Expected synthetic file row not found.');
    };
    const initialMd5Cells = await (await findEntry(alpha)).$$('[data-list-column-id="md5"]');
    assert.equal(initialMd5Cells.length, 0, 'Fresh Personal profile has MD5 column disabled.');
    await (await findEntry(alpha)).click();
    const calculateButton = $('[data-e2e-root="personal-file-actions"] [data-e2e-action="md5-selected"]');
    await calculateButton.waitForEnabled({ timeout: 10000 });
    await calculateButton.click();
    await browser.waitUntil(async () => {
      const row = await findEntry(alpha);
      const copy = row.$('.file-browser-md5-copy');
      if (!await copy.isExisting()) return false;
      return (await copy.getAttribute('title')).includes('900150983cd24fb0d6963f7d28e17f72');
    }, { timeout: 20000, timeoutMsg: 'Native MD5 of synthetic abc did not match RFC 1321 value.' });
    const unselectedRow = await findEntry(beta);
    assert.equal(await unselectedRow.$('.file-browser-md5-copy').isExisting(), false, 'Unselected file must not be hashed.');
    assert.equal(fs.readFileSync(alpha, 'utf8'), 'abc');
    assert.equal(fs.readFileSync(beta, 'utf8'), 'fixture only');
  });
});
