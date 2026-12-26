// SPDX-License-Identifier: GPL-3.0-or-later
//
// Real isolated Windows WebView2 regression. W3C pointer input to existing
// controls; execute reads geometry/visible DOM only. Never share real or test
// files over LAN, change shell integration, or invoke hidden app commands.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { $, browser } from '@wdio/globals';
import {
  focusWindowThatContainsMainSidebar, getNavigatorCurrentPath, openNavigatorFromSidebar,
  waitForNavigatorDirectoryListing, waitForPathname,
} from '../helpers/main-window.js';
import { createPersonalFixture } from '../helpers/personal-v24-fixture.js';

const ACTIONS = '[data-e2e-root="personal-file-actions"]';
const PRIMARY = ACTIONS + ' .navigator-toolbar-actions__primary';
const RIGHT = ACTIONS + ' .navigator-toolbar-actions__right';
const NAV = '[data-e2e-root="personal-v22-navigation"]';
const TOOLS = PRIMARY + ' [data-personal-file-action="overflow"]';
const FILTER = RIGHT + ' [data-e2e-action="toolbar-filter"]';
const SUMMARY = '[data-e2e-root="folder-size-batch-status"]';
const TOOLS_MENU = '.personal-toolbar-overflow-menu';
const LAYOUT_MENU = '.personal-layout-panel';
const FILTER_MENU = '[data-file-browser-toolbar-filter-popover]';
const ENTRIES = '[data-e2e-root="file-browser-entries"] [data-entry-path]';
const FILE_ORDER = ['cut', 'copy', 'paste', 'rename', 'share', 'delete'];
const normalize = value => String(value ?? '').replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();

async function observedControl(selector, point = null) {
  return browser.execute((selector, point) => {
    const node = document.querySelector(selector);
    const rect = node?.getBoundingClientRect();
    if (!node || !rect || rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.floor(rect.left + rect.width / 2);
    const y = Math.floor(rect.top + rect.height / 2);
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null;
    const hit = document.elementFromPoint(x, y);
    return {
      x, y,
      enabled: !node.matches(':disabled,[data-disabled],[aria-disabled="true"]'),
      hittable: !!hit && node.contains(hit),
      tooltipBlocking: !!hit && !node.contains(hit) && !!hit.closest('.sigma-ui-tooltip-content'),
      pointerHittable: !!point && node.contains(document.elementFromPoint(point.x, point.y)),
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
    };
  }, selector, point);
}

const pointer = actions => browser.performActions([{
  type: 'pointer', id: 'v25ToolbarMouse', parameters: { pointerType: 'mouse' }, actions,
}]);

async function clickControl(selector) {
  const control = $(selector);
  await control.waitForDisplayed({ timeout: 20000 });
  await control.scrollIntoView();
  try {
    await browser.waitUntil(async () => {
      const before = await observedControl(selector);
      if (!before?.enabled || (!before.hittable && !before.tooltipBlocking)) return false;
      await pointer([{ type: 'pointerMove', duration: 100, origin: 'viewport', x: before.x, y: before.y }]);
      const after = await observedControl(selector, before);
      return after?.enabled && after.hittable && after.pointerHittable
        && Math.abs(after.x - before.x) <= 1 && Math.abs(after.y - before.y) <= 1;
    }, { timeout: 15000, interval: 150, timeoutMsg: 'Visible actual control did not settle: ' + selector });
    await pointer([{ type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }]);
  }
  catch (error) {
    console.error('Toolbar native hit test failure', selector,
      JSON.stringify(await observedControl(selector).catch(() => null)));
    throw error;
  }
  finally {
    await browser.releaseActions();
  }
}

async function entryPaths() {
  return browser.execute(selector => [...document.querySelectorAll(selector)].map(node =>
    String(node.getAttribute('data-entry-path') ?? '').replaceAll('\\', '/').toLowerCase(),
  ).sort(), ENTRIES);
}

async function waitEntries(paths) {
  const expected = paths.map(normalize).sort();
  await browser.waitUntil(async () => (await entryPaths()).join('\n') === expected.join('\n'), {
    timeout: 20000, interval: 150, timeoutMsg: 'Real file listing did not contain the expected synthetic entries.',
  });
}

async function closePopup(selector) {
  const popup = $(selector);
  if (await popup.isExisting() && await popup.getAttribute('data-state') === 'open') await browser.keys('Escape');
  // Wait through the actual exit animation and portal removal before another
  // pointer action, rather than leave an overlay to contaminate later tests.
  await popup.waitForExist({ reverse: true, timeout: 15000 });
}

async function enabledAction(key) {
  const direct = PRIMARY + ` [data-personal-file-action="${key}"]`;
  if (await $(direct).isExisting()) return $(direct).isEnabled();
  await clickControl(TOOLS);
  try {
    const overflow = $(dataOverflow(key));
    // WebDriver selector must use the real element and normal disabled state.
    await overflow.waitForDisplayed({ timeout: 15000 });
    return await overflow.isEnabled() && (await overflow.getAttribute('data-disabled')) === null;
  }
  finally {
    await closePopup(TOOLS_MENU);
  }
}

function dataOverflow(key) {
  return `[data-personal-overflow-action="${key}"]`;
}

describe('Personal V2.5 RustyFiles-inspired real command toolbar', () => {
  let fixture;

  before(async () => {
    fixture = createPersonalFixture();
    await focusWindowThatContainsMainSidebar();
    await openNavigatorFromSidebar();
    await clickControl(`${NAV} .address-bar__edit-button`);
    const input = $('[role="dialog"] input');
    await input.waitForDisplayed({ timeout: 15000 });
    await input.setValue(fixture.left);
    await browser.keys('Enter');
    await browser.waitUntil(async () => normalize(await getNavigatorCurrentPath()) === normalize(fixture.left), {
      timeout: 30000, interval: 150, timeoutMsg: 'Actual address navigation did not reach owned fixture.',
    });
    await waitForNavigatorDirectoryListing();
    await waitEntries([fixture.alpha, fixture.beta, fixture.empty, fixture.nested]);
  });

  afterEach(async () => {
    await browser.releaseActions();
    for (const selector of [TOOLS_MENU, LAYOUT_MENU, FILTER_MENU]) await closePopup(selector);
  });

  after(async () => {
    if (!fixture) return;
    try {
      await clickControl('button.nav-sidebar-item[value="home"]');
      await waitForPathname('/');
    }
    finally {
      fixture.cleanup();
    }
  });

  it('keeps left commands and tools in order, with all actual right-side actions reachable', async () => {
    const visible = await browser.execute(({ primary, order }) =>
      [...document.querySelectorAll(primary + ' [data-personal-file-action]')]
        .map(node => node.getAttribute('data-personal-file-action')).filter(key => order.includes(key)),
    { primary: PRIMARY, order: FILE_ORDER });
    assert.deepEqual(visible, FILE_ORDER.slice(0, visible.length));
    // All remaining primary actions must be present in the actual Tools menu.
    await clickControl(TOOLS);
    try {
      const overflow = await browser.execute(order => [...document.querySelectorAll('[data-personal-overflow-action]')]
        .map(node => node.getAttribute('data-personal-overflow-action')).filter(key => order.includes(key)), FILE_ORDER);
      assert.deepEqual(overflow, FILE_ORDER.slice(visible.length));
      await $(dataOverflow('comparison')).waitForDisplayed({ timeout: 15000 });
      assert.ok(!(await $(RIGHT + ' [data-personal-file-action="comparison"]').isExisting()));
    }
    finally { await closePopup(TOOLS_MENU); }
    for (const selector of [
      FILTER,
      RIGHT + ' [data-personal-file-action="sort-view"]',
      RIGHT + ' [data-e2e-action="view-layout-panel"]',
      RIGHT + ' [data-e2e-action="md5-selected"]',
      RIGHT + ' [data-personal-file-action="shelf"]',
    ]) await $(selector).waitForDisplayed({ timeout: 15000 });
    assert.ok(!(await $(NAV + ' [data-e2e-action="toolbar-filter"]').isExisting()), 'Filter must not be duplicated in address row.');
    await clickControl(RIGHT + ' [data-e2e-action="view-layout-panel"]');
    try {
      await $('[data-layout-choice="list"]').waitForDisplayed({ timeout: 15000 });
      const layouts = await browser.execute(() => [...document.querySelectorAll('[data-layout-choice]')]
        .map(node => node.getAttribute('data-layout-choice')));
      assert.deepEqual(layouts, ['list', 'compact-list', 'cards', 'grid', 'photos', 'columns']);
    }
    finally { await closePopup(LAYOUT_MENU); }
  });

  it('keeps the actual hover hint and its floating wrapper nonblocking for the real toolbar', async () => {
    const tool = $(TOOLS);
    await tool.waitForDisplayed({ timeout: 15000 });
    const center = await observedControl(TOOLS);
    assert.ok(center?.enabled && center.hittable, 'Tools must start pointer-hittable.');
    const label = await tool.getAttribute('aria-label');
    await pointer([{ type: 'pointerMove', duration: 100, origin: 'viewport', x: center.x, y: center.y }]);
    await browser.waitUntil(async () => browser.execute(expectedLabel => {
      const hints = [...document.querySelectorAll('.sigma-ui-tooltip-content')];
      const hint = hints.find(node => expectedLabel && node.textContent.includes(expectedLabel) && node.getBoundingClientRect().width > 0);
      if (!hint) return false;
      const wrapper = hint.closest('[data-reka-popper-content-wrapper]');
      return wrapper && getComputedStyle(hint).pointerEvents === 'none'
        && getComputedStyle(wrapper).pointerEvents === 'none';
    }, label), { timeout: 15000, interval: 100, timeoutMsg: 'Actual visible tooltip wrapper can block controls.' });
    await clickControl(TOOLS);
    try {
      const comparison = $(dataOverflow('comparison'));
      await comparison.waitForDisplayed({ timeout: 15000 });
      // Comparison is present but intentionally disabled without a second pane.
      assert.ok(await browser.execute(selector => document.querySelector(selector)?.matches(':disabled,[data-disabled],[aria-disabled="true"]') === true, dataOverflow('comparison')));
      // An enabled actual menu item must still accept the pointer; don't try
      // to hit-test a deliberately disabled item or start a calculation here.
      const eligible = '[data-e2e-action="folder-size-all"]';
      await $(eligible).waitForDisplayed({ timeout: 15000 });
      await $(eligible).scrollIntoView();
      await browser.waitUntil(async () => {
        const before = await observedControl(eligible);
        if (!before?.enabled || !before.hittable) return false;
        await pointer([{ type: 'pointerMove', duration: 100, origin: 'viewport', x: before.x, y: before.y }]);
        const after = await observedControl(eligible, before);
        return after?.enabled && after.hittable && after.pointerHittable
          && Math.abs(after.x - before.x) <= 1 && Math.abs(after.y - before.y) <= 1;
      }, { timeout: 15000, interval: 150, timeoutMsg: 'Actual enabled Tools item must remain pointer-hittable.' });
    }
    finally { await closePopup(TOOLS_MENU); }
  });

  it('enables the existing selected LAN-share action only with a file selection, without exposing any data', async () => {
    // Verify real eligibility without starting a LAN listener or transferring a file.
    assert.equal(await enabledAction('share'), false);
    const target = normalize(fixture.alpha);
    const rowPath = await browser.execute(({ selector, target }) => {
      const row = [...document.querySelectorAll(selector)].find(node =>
        String(node.getAttribute('data-entry-path')).replaceAll('\\', '/').toLowerCase() === target);
      return row?.getAttribute('data-entry-path') ?? null;
    }, { selector: ENTRIES, target });
    assert.ok(rowPath, 'Synthetic file row not found.');
    const rowSelector = `${ENTRIES}[data-entry-path=${JSON.stringify(rowPath)}]`;
    await clickControl(rowSelector + ' .file-browser-list-view__entry-text');
    await browser.waitUntil(async () => (await $(rowSelector).getAttribute('data-selected')) !== null, {
      timeout: 5000, interval: 100, timeoutMsg: 'Actual selected row state not applied.',
    });
    assert.equal(await enabledAction('share'), true);
  });

  it('filters the current folder from the real right-side filter and restores the listing', async () => {
    await clickControl(FILTER);
    const selector = FILTER_MENU + ' input';
    const input = $(selector);
    await clickControl(selector);
    assert.ok(await browser.execute(sel => document.activeElement === document.querySelector(sel), selector), 'Actual filter input must have keyboard focus.');
    const press = value => [{ type: 'keyDown', value }, { type: 'keyUp', value }];
    const keys = actions => browser.performActions([{ type: 'key', id: 'v25ToolbarFilterKeyboard', actions }]);
    try {
      await keys([...press('A'), ...press('B'), ...press('C')]);
      assert.equal(await input.getValue(), 'ABC');
      await waitEntries([fixture.alpha]);
      // WebDriver Element Clear/setValue('') may reset the raw DOM input
      // without the input event Vue needs. Exercise the real user's edit
      // instead: Ctrl+A, release the modifier, and press Backspace.
      await keys([{ type: 'keyDown', value: '\uE009' }, ...press('a'), { type: 'keyUp', value: '\uE009' }, ...press('\uE003')]);
      await browser.waitUntil(async () => (await input.getValue()) === ''
        && !(await $(FILTER).getAttribute('class')).includes('file-browser-toolbar-filter__button--active'), {
        timeout: 10000, interval: 100, timeoutMsg: 'Actual keyboard deletion must clear both the input and active filter state.',
      });
      await waitEntries([fixture.alpha, fixture.beta, fixture.empty, fixture.nested]);
    }
    finally {
      await browser.releaseActions();
      await closePopup(FILTER_MENU);
    }
  });

  it('calculates all eligible direct child folder sizes through the real Tools action', async () => {
    const expectedBytes = fs.statSync(fixture.nestedFile).size;
    assert.ok(await browser.execute(target => [...document.querySelectorAll('[data-folder-size-path][data-folder-size-state="unknown"]')]
      .some(node => String(node.getAttribute('data-folder-size-path')).replaceAll('\\', '/').toLowerCase() === target),
    normalize(fixture.nested)), 'Fresh untouched folder must not be silently scanned before an explicit action.');
    await clickControl(TOOLS);
    await clickControl('[data-e2e-action="folder-size-all"]');
    await closePopup(TOOLS_MENU);
    // Read only the native result actually displayed by the list's folder size
    // cell. The fixture has exactly one ordinary direct child folder.
    await browser.waitUntil(async () => browser.execute(({ target, expectedBytes }) => {
      const node = [...document.querySelectorAll('[data-folder-size-path][data-folder-size-state="complete"]')]
        .find(node => String(node.getAttribute('data-folder-size-path')).replaceAll('\\', '/').toLowerCase() === target);
      return !!node && Number(node.getAttribute('data-folder-size-bytes')) === expectedBytes;
    }, { target: normalize(fixture.nested), expectedBytes }), {
      timeout: 70000, interval: 250, timeoutMsg: 'Actual native folder size did not report the exact synthetic child bytes.',
    });
    await clickControl(TOOLS);
    await $(SUMMARY).waitForDisplayed({ timeout: 15000 });
    await browser.waitUntil(async () => {
      const summary = $(SUMMARY);
      return (await summary.getAttribute('data-running')) === 'false'
        && (await summary.getAttribute('data-total')) === '1'
        && (await summary.getAttribute('data-completed')) === '1'
        && (await summary.getAttribute('data-succeeded')) === '1'
        && (await summary.getAttribute('data-partial')) === '0'
        && (await summary.getAttribute('data-failed')) === '0';
    }, { timeout: 10000, interval: 150, timeoutMsg: 'Folder-size batch did not report actual complete result.' });
    await closePopup(TOOLS_MENU);
    assert.equal(fs.readFileSync(fixture.nestedFile, 'utf8'), 'nested only');
    assert.equal(fs.readFileSync(fixture.alpha, 'utf8'), 'abc');
  });
});
