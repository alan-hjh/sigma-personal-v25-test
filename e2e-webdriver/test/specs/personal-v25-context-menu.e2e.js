// SPDX-License-Identifier: GPL-3.0-or-later
// User-input regression; no native extension invocation or real-file edits.
import assert from 'node:assert/strict';
import { $, browser } from '@wdio/globals';
import { createPersonalFixture } from '../helpers/personal-v24-fixture.js';
import {
  focusWindowThatContainsMainSidebar, getNavigatorCurrentPath,
  openNavigatorFromSidebar, waitForNavigatorDirectoryListing, waitForPathname,
} from '../helpers/main-window.js';

const norm = value => String(value ?? '').replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();
const MENU = '.file-browser-context-menu[data-state="open"]';
const ACTION = action => MENU + ' [data-e2e-context-action="' + action + '"]';
let fixture;

async function pointFor(selector, path, point = null) {
  return browser.execute((sel, target, point) => {
    const normalize = value => String(value ?? '').replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();
    const element = [...document.querySelectorAll(sel)].find(node =>
      (!target || normalize(node.getAttribute('data-entry-path')) === target)
      && node.getBoundingClientRect().width > 0 && node.getBoundingClientRect().height > 0);
    if (!element) return null;
    const child = element.querySelector('.file-browser-list-view__entry-text,.file-browser-grid-card__name,.tab__title') ?? element;
    const rect = child.getBoundingClientRect();
    const hits = ({ x, y }) => x >= 0 && x < innerWidth && y >= 0 && y < innerHeight
      && rect.left <= x && x < rect.right && rect.top <= y && y < rect.bottom
      && child.contains(document.elementFromPoint(x, y));
    if (point) return hits(point) ? point : null;
    for (let y = Math.floor(rect.top + 2); y < rect.bottom; y += 3) {
      for (let x = Math.floor(rect.left + 3); x < Math.min(rect.right, innerWidth); x += 3) {
        if (hits({ x, y })) return { x, y };
      }
    }
    return null;
  }, selector, path && norm(path), point);
}

async function click(selector, { path, right = false, control = false } = {}) {
  let point;
  const id = 'personalV25ContextMouse';
  await browser.waitUntil(async () => {
    point = await pointFor(selector, path);
    if (!point) return false;
    await browser.performActions([{ type: 'pointer', id, parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', origin: 'viewport', ...point, duration: 100 }] }]);
    return !!await pointFor(selector, path, point);
  }, { timeout: 12000, interval: 150, timeoutMsg: 'No real pointer hit for ' + selector });
  try {
    if (control) await browser.performActions([{ type: 'key', id: 'personalV25ContextKey', actions: [{ type: 'keyDown', value: '\uE009' }] }]);
    await browser.performActions([{ type: 'pointer', id, parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerDown', button: right ? 2 : 0 }, { type: 'pointerUp', button: right ? 2 : 0 }] }]);
  }
  finally {
    await browser.releaseActions();
  }
}

async function navigate(destination) {
  await click('[data-e2e-root="personal-v22-navigation"] .address-bar__edit-button');
  const input = $('[role="dialog"] input');
  await input.waitForDisplayed({ timeout: 15000 });
  await input.setValue(destination);
  await browser.keys('Enter');
  await browser.waitUntil(async () => norm(await getNavigatorCurrentPath()) === norm(destination), {timeout: 30000});
  await waitForNavigatorDirectoryListing();
}

async function closeMenus() {
  // Menu and submenu may be independent Reka portal nodes. Real Escape may
  // first close the submenu; only proceed once open menus actually disappear.
  const open = () => browser.execute(() => document.querySelectorAll('[role="menu"][data-state="open"]').length);
  for (let i = 0; i < 3 && await open(); i++) {
    const count = await open();
    await browser.keys('Escape');
    await browser.waitUntil(async () => await open() < count, { timeout: 8000, interval: 100, timeoutMsg: 'Real menu failed to close on Escape' });
  }
  await browser.waitUntil(async () => browser.execute(() => !document.querySelector('[role="menu"][data-state]')), {
    timeout: 12000, interval: 100, timeoutMsg: 'Context menu portal did not finish closing.',
  });
}

async function menuKind(kind) {
  await browser.waitUntil(async () => await $(MENU).getAttribute('data-e2e-context-kind').catch(() => '') === kind,
    { timeout: 12000, timeoutMsg: 'Context type was not ' + kind });
}

async function hasAction(action) { assert.ok(await $(ACTION(action)).isDisplayed(), 'Expected ' + action); }
async function noAction(action) { assert.equal(await $(ACTION(action)).isExisting(), false, 'Unexpected ' + action); }

async function selection(paths) {
  await browser.waitUntil(async () => {
    const actual = await browser.execute(() => [...document.querySelectorAll('[data-e2e-root="file-browser-entries"] [data-entry-path][data-selected]')].map(node => node.getAttribute('data-entry-path')));
    return actual.map(norm).sort().join('\n') === paths.map(norm).sort().join('\n');
  }, { timeout: 7000, timeoutMsg: 'Rendered selection did not match exact fixture paths' });
}

const ROW = '[data-e2e-root="file-browser-entries"] [data-entry-path]';

describe('Personal V2.5 compact context menus', () => {
  before(async () => {
    fixture = createPersonalFixture();
    await focusWindowThatContainsMainSidebar();
    await openNavigatorFromSidebar();
    await navigate(fixture.left);
  });

  afterEach(async () => { await browser.releaseActions(); await closeMenus(); });
  after(async () => {
    if (!fixture) return;
    try {
      await click('button.nav-sidebar-item[value="home"]');
      await waitForPathname('/');
    }
    finally { fixture.cleanup(); }
  });

  it('preserves selected group on right-click and replaces it for an unselected file', async () => {
    await click(ROW, { path: fixture.alpha });
    await click(ROW, { path: fixture.beta, control: true });
    await selection([fixture.alpha, fixture.beta]);
    await click(ROW, { path: fixture.alpha, right: true });
    await menuKind('multiple');
    await selection([fixture.alpha, fixture.beta]);
    await hasAction('copy');
    await hasAction('md5');
    await noAction('rename');
    await noAction('open');
    await closeMenus();
    await click(ROW, { path: fixture.empty, right: true });
    await menuKind('file');
    await selection([fixture.empty]);
    await hasAction('rename');
    await hasAction('open');
    await hasAction('windows-more');
  });

  it('shows directory actions without file-only MD5', async () => {
    await click(ROW, { path: fixture.nested, right: true });
    await menuKind('directory');
    await hasAction('new-tab');
    await hasAction('new');
    await noAction('md5');
  });

  it('blank context keeps current folder out of delete/cut/rename selection', async () => {
    const blank = await browser.execute(() => {
      const host = document.querySelector('[data-e2e-root="file-browser-entries"]');
      const rect = host?.getBoundingClientRect();
      if (!host || !rect) return null;
      for (let y = Math.min(innerHeight - 3, Math.floor(rect.bottom - 15)); y > rect.top; y -= 5) {
        for (let x = Math.max(0, Math.ceil(rect.left + 15)); x < Math.min(rect.right, innerWidth); x += 10) {
          const hit = document.elementFromPoint(x, y);
          if (hit && host.contains(hit) && !hit.closest('[data-entry-path],button,[role="button"],[role="columnheader"]')) return { x, y };
        }
      }
      return null;
    });
    assert.ok(blank, 'No genuinely blank list hit found');
    await browser.performActions([{ type: 'pointer', id: 'personalV25ContextMouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', origin: 'viewport', ...blank, duration: 100 }, { type: 'pointerDown', button: 2 }, { type: 'pointerUp', button: 2 }] }]);
    await browser.releaseActions();
    await menuKind('background');
    await selection([]);
    await hasAction('refresh');
    await hasAction('paste');
    await hasAction('new');
    for (const action of ['rename', 'delete', 'cut', 'copy', 'md5']) await noAction(action);
  });

  it('opens Windows extension submenu for selected ordinary file without silently invoking it', async () => {
    await click(ROW, { path: fixture.alpha, right: true });
    await menuKind('file');
    await hasAction('windows-more');
    const trigger = $(ACTION('windows-more'));
    await trigger.scrollIntoView();
    await click(ACTION('windows-more'));
    const result = $('[data-e2e-root="windows-shell-options"]');
    await result.waitForDisplayed({ timeout: 15000 });
    await browser.waitUntil(async () => !await result.$('.more-options-submenu__loading').isDisplayed(),
      { timeout: 90000, timeoutMsg: 'Windows extension query did not finish' });
    // An installed machine may expose none of the safely identifiable extension verbs.
    assert.ok(await result.getText(), 'Windows extension panel must report items or a clear result.');
    await selection([fixture.alpha]);
  });

  it('distinguishes the actual drive and tab context menus', async () => {
    await click('.nav-sidebar-drive-row', { right: true });
    const drive = $('[data-e2e-context-kind="sidebar-drive"]');
    await drive.waitForDisplayed({ timeout: 12000 });
    assert.ok(await drive.$('[data-e2e-context-action="newTab"]').isDisplayed());
    await closeMenus();
    await click('.window-toolbar .tab-bar .tab[is-active="true"]', { right: true });
    const tab = $('[data-e2e-context-kind="tab"]');
    await tab.waitForDisplayed({ timeout: 12000 });
    assert.ok(await tab.$('[data-e2e-context-action="close-tab"]').isDisplayed());
  });

  it('keeps the actual active tab and new-tab control on repeated route return', async () => {
    for (const page of [
      { selector: 'button.nav-sidebar-item[value="home"]', path: '/' },
      { selector: 'button.nav-sidebar-item[data-e2e-page="settings"]', path: '/settings' },
      { selector: 'button.nav-sidebar-item[value="home"]', path: '/' },
    ]) {
      await click(page.selector);
      await waitForPathname(page.path);
      await browser.waitUntil(async () => !await $('.window-toolbar .tab-bar').isExisting(), { timeout: 10000 });
      await openNavigatorFromSidebar();
      await waitForNavigatorDirectoryListing();
      await browser.waitUntil(async () => norm(await getNavigatorCurrentPath()) === norm(fixture.left), { timeout: 30000 });
      await browser.waitUntil(async () => {
        const active = await pointFor('.window-toolbar .tab-bar .tab[is-active="true"]');
        const plus = await pointFor('.window-toolbar .tab-bar .tab-bar__add-tab-button');
        return !!active && !!plus;
      }, { timeout: 15000, interval: 100, timeoutMsg: 'Actual tab rail or new-tab button disappeared on navigator return.' });
      assert.equal(await browser.execute(() => document.querySelectorAll('.window-toolbar .tab-bar').length), 1);
    }
  });
});
