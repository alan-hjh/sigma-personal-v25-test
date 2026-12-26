// SPDX-License-Identifier: GPL-3.0-or-later
//
// Actual WebDriver UI interactions against a debug build with the existing
// isolation/standard Windows integrity guard. All writes are exclusively to
// this spec's synthetic fixture. Do not use the release EXE with WebDriver.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { $, $$, browser } from '@wdio/globals';
import {
  focusWindowThatContainsMainSidebar,
  getNavigatorCurrentPath,
  openNavigatorFromSidebar,
  waitForNavigatorDirectoryListing,
  waitForPathname,
} from '../helpers/main-window.js';
import {
  authorizedNetworkParent,
  createPersonalFixture,
  lockSyntheticWindowsFile,
  md5Of,
} from '../helpers/personal-v24-fixture.js';

const TITLE = '.window-toolbar.personal-v22-titlebar';
const NAV = '[data-e2e-root="personal-v22-navigation"]';
const ACTIVE_NAV = `${NAV} .file-browser-toolbar[data-active-path]`;
const ACTIONS = '.personal-v22-file-actions-target [data-e2e-root="personal-file-actions"]';
const PANE = '.file-browser[data-pane-path]';
const SIDEBAR = '[data-e2e-root="nav-sidebar"]';
const COLLAPSE = `${SIDEBAR} .nav-sidebar-header > .nav-sidebar-collapse`;
const NAV_ROW = '.navigator-page__navigation-row';
const TREE_TOGGLE = '[data-e2e-action="toggle-navigation-panel"]';
const TREE = '.navigation-panel-frame__column';
const TREE_COMPACT = '.navigation-panel-frame--compact';
const TREE_HANDLE = '.navigation-panel-frame__handle';
const TABS = `${TITLE} .tab-bar .tab`;
const ADD = `${TITLE} .tab-bar__add-tab-button`;
const ENTRY = '[data-e2e-root="file-browser-entries"] [data-entry-path]';
const MD5_CELL = '[data-list-column-id="md5"]';
const MD5_COPY = '[data-e2e-action="copy-md5"]';
const RFC_ABC = '900150983cd24fb0d6963f7d28e17f72';
const RFC_EMPTY = 'd41d8cd98f00b204e9800998ecf8427e';
const normalizePath = value => String(value ?? '').replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();

// Geometry is observed only; all interactions below use actual W3C pointer
// input or supported WebDriver clicks, never DOM click/hidden store invocation.
async function controlGeometry(selector, pointerPoint = null) {
  return browser.execute((sel, point) => {
    const describe = (node) => node ? {
      tag: node.tagName, className: typeof node.className === 'string' ? node.className : '',
      action: node.getAttribute('data-e2e-action') ?? node.getAttribute('data-personal-file-action'),
      role: node.getAttribute('role'),
    } : null;
    const node = document.querySelector(sel);
    const rect = node?.getBoundingClientRect();
    const viewport = {
      width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio,
      clientWidth: document.documentElement.clientWidth,
      clientHeight: document.documentElement.clientHeight,
      visualWidth: window.visualViewport?.width, visualHeight: window.visualViewport?.height,
      visualScale: window.visualViewport?.scale,
    };
    const center = rect ? { x: Math.floor(rect.left + rect.width / 2), y: Math.floor(rect.top + rect.height / 2) } : null;
    const bounded = center && center.x >= 0 && center.y >= 0
      && center.x < viewport.width && center.y < viewport.height;
    const hit = bounded ? document.elementFromPoint(center.x, center.y) : null;
    const pointerBounded = point && point.x >= 0 && point.y >= 0
      && point.x < viewport.width && point.y < viewport.height;
    const pointerHit = pointerBounded ? document.elementFromPoint(point.x, point.y) : null;
    const disabled = node && (node.matches(':disabled, [aria-disabled="true"], [data-disabled]'));
    const style = node && getComputedStyle(node);
    return {
      viewport, center, bounded: Boolean(bounded), target: describe(node), hit: describe(hit),
      rect: rect && { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
      enabled: Boolean(node && !disabled),
      hittable: Boolean(node && rect.width > 0 && rect.height > 0 && style.visibility === 'visible'
        && style.display !== 'none' && Number(style.opacity) > 0
        && !disabled && hit && node.contains(hit)),
      pointerHittable: Boolean(node && pointerHit && node.contains(pointerHit)),
      pointerHit: describe(pointerHit),
      tooltipBlocking: Boolean(node && hit && !node.contains(hit) && hit.closest('.sigma-ui-tooltip-content')),
      tooltipCount: [...document.querySelectorAll('.sigma-ui-tooltip-content')].filter(el =>
        el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== 'hidden').length,
    };
  }, selector, pointerPoint);
}

async function logControlFailure(selector, error) {
  const details = await controlGeometry(selector).catch(() => null);
  const nativeRect = await browser.getWindowRect().catch(() => null);
  console.error('Real-control pointer failure', JSON.stringify({ selector, nativeRect, details, message: error.message }));
  // Config already records the test failure screenshot/page independently.
}

async function movePointer(point) {
  await browser.performActions([{
    type: 'pointer', id: 'personalV23Mouse', parameters: { pointerType: 'mouse' },
    actions: [{ type: 'pointerMove', duration: 100, origin: 'viewport', ...point }],
  }]);
}

async function clickRealControl(selector, timeout = 15000) {
  try {
    // Do not hunt for empty screen space when no actual tooltip intercepts
    // the intended control. A visible noninteractive hint is not a blocker.
    const initial = await controlGeometry(selector);
    if (initial.tooltipBlocking && initial.bounded && initial.enabled) {
      await movePointer(initial.center);
      if ((await controlGeometry(selector)).tooltipBlocking) await browser.keys('Escape');
    }
    // Menus enter with an animation and may settle at a new position while
    // the real pointer moves. Re-measure until both the current center and
    // the exact viewport point just reached by the pointer hit this control.
    // Never click at a stale point; one rounding pixel is acceptable only
    // while the actual point still hits the same enabled, visible control.
    await browser.waitUntil(async () => {
      const before = await controlGeometry(selector);
      if (!before.hittable) return false;
      await movePointer(before.center);
      const after = await controlGeometry(selector, before.center);
      return after.hittable && after.pointerHittable
        && Math.abs(after.center.x - before.center.x) <= 1
        && Math.abs(after.center.y - before.center.y) <= 1;
    }, { timeout, interval: 150, timeoutMsg: 'Control did not settle at a visibly enabled and pointer-hittable center: ' + selector });
    await browser.performActions([{
      type: 'pointer', id: 'personalV23Mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }],
    }]);
  }
  catch (error) {
    await logControlFailure(selector, error);
    throw error;
  }
  finally {
    await browser.releaseActions();
  }
}

async function restoreNativeWindow(original, initialViewport) {
  await browser.setWindowSize(original.width, original.height);
  let stable = 0;
  try {
    await browser.waitUntil(async () => {
      const current = await browser.getWindowRect();
      const { viewport } = await controlGeometry(TITLE);
      const same = Math.abs(current.width - original.width) <= 4
        && Math.abs(current.height - original.height) <= 4
        && Math.abs(viewport.width - initialViewport.width) <= 4
        && Math.abs(viewport.height - initialViewport.height) <= 4
        && viewport.dpr === initialViewport.dpr;
      stable = same ? stable + 1 : 0;
      return stable >= 3;
    }, { timeout: 15000, interval: 250, timeoutMsg: 'Native rect and CSS viewport did not both restore and stabilize.' });
    assertThreeRowGeometry(await geometry());
  }
  catch (error) {
    await logControlFailure(TITLE, error);
    console.error('Expected restored geometry', JSON.stringify({ original, initialViewport }));
    throw error;
  }
}

async function waitForPath(target) {
  const expected = normalizePath(target);
  await browser.waitUntil(async () => {
    try {
      const toolbarPath = await $(ACTIVE_NAV).getAttribute('data-active-path');
      const breadcrumbPath = await getNavigatorCurrentPath();
      return normalizePath(toolbarPath) === expected && normalizePath(breadcrumbPath) === expected;
    }
    catch {
      return false;
    }
  }, { timeout: 30000, interval: 150, timeoutMsg: 'Global navigation and visible breadcrumb did not match the requested fixture path.' });
  await waitForNavigatorDirectoryListing();
}

async function editPath(target) {
  await $(`${ACTIVE_NAV} .address-bar__edit-button`).click();
  const input = $('[role="dialog"] input');
  await input.waitForDisplayed({ timeout: 15000 });
  await input.setValue(target);
  await browser.keys('Enter');
  await waitForPath(target);
}

async function paneState() {
  // WDIO 9 augments ElementArray.map with an async iterator variant; its
  // result is not a native iterable accepted directly by Promise.all.
  const panes = Array.from(await $$(PANE));
  const states = [];
  for (const element of panes) {
    states.push({
      path: normalizePath(await element.getAttribute('data-pane-path')),
      active: (await element.getAttribute('data-active-pane')) === 'true',
    });
  }
  return states;
}

async function findRow(target, paneIndex) {
  let found;
  await browser.waitUntil(async () => {
    try {
      const panes = await $$(PANE);
      if (paneIndex !== undefined && !panes[paneIndex]) return false;
      const entries = paneIndex === undefined ? await $$(ENTRY) : await panes[paneIndex].$$(ENTRY);
      for (const row of entries) {
        if (normalizePath(await row.getAttribute('data-entry-path')) === normalizePath(target)) {
          found = row;
          return true;
        }
      }
    }
    catch {
      return false;
    }
    return false;
  }, { timeout: 20000, interval: 150, timeoutMsg: 'Expected visible synthetic directory entry not found.' });
  return found;
}

async function waitForMd5Status(target, allowed, paneIndex) {
  let cell;
  await browser.waitUntil(async () => {
    try {
      cell = (await findRow(target, paneIndex)).$(MD5_CELL);
      if (!await cell.isExisting()) return false;
      return allowed.includes(await cell.getAttribute('data-md5-status'));
    }
    catch {
      return false;
    }
  }, { timeout: 30000, interval: 200, timeoutMsg: `MD5 did not reach expected state ${allowed.join('/')}` });
  return cell;
}

async function assertMd5Hash(target, expected, paneIndex) {
  const cell = await waitForMd5Status(target, ['done'], paneIndex);
  const copy = cell.$(MD5_COPY);
  await copy.waitForExist({ timeout: 10000 });
  // Read the real rendered value, not a mock store, hidden state or invoke.
  const content = await copy.getText();
  const title = (await copy.getAttribute('title')) ?? '';
  assert.ok(content.trim() === expected || title.includes(expected), 'Displayed native MD5 differs from the independent known fixture hash.');
  return copy;
}

async function assertNotHashed(target, paneIndex) {
  const cell = await waitForMd5Status(target, ['not-calculated'], paneIndex);
  assert.equal(await cell.$(MD5_COPY).isExisting(), false, 'Unselected fixture file was unexpectedly hashed.');
}

async function selectAndCalculate(target, paneIndex) {
  const row = await findRow(target, paneIndex);
  await row.scrollIntoView();
  await row.click();
  await clickRealControl(`${ACTIONS} [data-e2e-action="md5-selected"]`);
}

async function refreshFromGlobalNavigation() {
  await clickRealControl(`${ACTIVE_NAV} [data-e2e-action="nav-refresh"]`);
  await waitForNavigatorDirectoryListing();
}

async function clickFileAction(action) {
  const directSelector = `${ACTIONS} [data-personal-file-action="${action}"]`;
  const direct = $(directSelector);
  if (await direct.isExisting() && await direct.isDisplayed()) {
    await clickRealControl(directSelector);
    return;
  }

  await clickRealControl(`${ACTIONS} [data-personal-file-action="overflow"]`);
  await clickRealControl(`[data-personal-overflow-action="${action}"]`);
}

async function geometry() {
  return browser.execute((selectors) => {
    function rect(element) {
      if (!element) return null;
      const data = element.getBoundingClientRect();
      return {
        left: data.left, right: data.right, top: data.top, bottom: data.bottom,
        width: data.width, height: data.height,
      };
    }
    const query = selector => document.querySelector(selector);
    const tabs = [...document.querySelectorAll(selectors.tabs)];
    const sidebarElement = query(selectors.sidebar);
    const sidebarStyle = sidebarElement ? getComputedStyle(sidebarElement) : null;
    const sidebarMargins = sidebarStyle ? {
      top: parseFloat(sidebarStyle.marginTop), bottom: parseFloat(sidebarStyle.marginBottom),
      left: parseFloat(sidebarStyle.marginLeft), right: parseFloat(sidebarStyle.marginRight),
    } : null;
    const infoPanelElement = query('.navigator-page__info-panel');
    const infoFrame = query('.navigator-page__main-resizable');
    const mainPanelElement = [...(infoFrame?.children ?? [])].find(element => element.hasAttribute('data-panel') && element !== infoPanelElement);
    const infoPanel = rect(infoPanelElement);
    const infoContent = infoPanelElement?.querySelector('.navigator-page__info-panel-slide')
      ?? query('.navigator-page__compact-header .info-panel');
    const infoContentRect = rect(infoContent);
    const infoContentStyle = infoContent ? getComputedStyle(infoContent) : null;
    // The slide's visible class may linger when the outer splitter panel has
    // already reached zero width. Verify the actual painted intersection with
    // the clipping panel, not that an animated descendant merely exists.
    const clip = infoPanel ?? infoContentRect;
    const visibleWidth = clip && infoContentRect
      ? Math.max(0, Math.min(clip.right, infoContentRect.right, innerWidth) - Math.max(clip.left, infoContentRect.left, 0)) : 0;
    const visibleHeight = clip && infoContentRect
      ? Math.max(0, Math.min(clip.bottom, infoContentRect.bottom, innerHeight) - Math.max(clip.top, infoContentRect.top, 0)) : 0;
    return {
      viewport: document.documentElement.clientWidth,
      viewportHeight: document.documentElement.clientHeight,
      documentWidth: document.documentElement.scrollWidth,
      row1: rect(query(selectors.title)),
      row2: rect(query(selectors.navRow)),
      row3: rect(query(selectors.actions)),
      sidebar: rect(sidebarElement),
      sidebarFrame: rect(query('.app-layout__body')),
      sidebarMargins,
      infoPanel,
      infoPanelVisible: visibleWidth >= 5 && visibleHeight >= 5 && infoContentStyle?.visibility === 'visible'
        && infoContentStyle.display !== 'none' && Number(infoContentStyle.opacity) > 0,
      infoPanelVisibleWidth: visibleWidth,
      infoPanelState: infoPanelElement?.getAttribute('data-state') ?? null,
      infoPanelPercent: Number.parseFloat(infoPanelElement?.getAttribute('data-panel-size') ?? ''),
      infoPanelPressed: query(selectors.actions + ' [data-personal-file-action="info-panel"]')?.getAttribute('aria-pressed') ?? null,
      infoPanelFrameClosed: infoFrame?.classList.contains('navigator-page__main-resizable--info-panel-closed') ?? false,
      mainPanel: rect(mainPanelElement),
      mainPanelPercent: Number.parseFloat(mainPanelElement?.getAttribute('data-panel-size') ?? ''),
      sidebarToggle: rect(query(selectors.collapse)),
      treeToggle: rect(query(selectors.treeToggle)),
      treeOpen: query(selectors.treeToggle)?.getAttribute('aria-pressed') === 'true',
      tree: rect(query(selectors.treeCompact) ?? query(selectors.tree)),
      compactTree: Boolean(query('.navigator-page__workspace--compact')),
      fileArea: rect(query('.navigator-page__file-area')),
      close: rect(query(selectors.title + ' .window-actions .window-toolbar-button--red')),
      plus: rect(query(selectors.add)),
      lastTab: rect(tabs.at(-1)),
      address: rect(query(selectors.nav + ' .file-browser-toolbar-address-bar')),
      search: rect(query(selectors.nav + ' [data-e2e-action="nav-search"]')),
      toolbarCount: document.querySelectorAll(selectors.activeNav).length,
      actionCount: document.querySelectorAll(selectors.actions).length,
      md5InNavigation: Boolean(query(selectors.nav + ' [data-e2e-action="md5-selected"]')),
    };
  }, {
    title: TITLE, nav: NAV, activeNav: ACTIVE_NAV, actions: ACTIONS,
    sidebar: SIDEBAR, tabs: TABS, add: ADD,
    navRow: NAV_ROW, collapse: COLLAPSE, treeToggle: TREE_TOGGLE,
    tree: TREE, treeCompact: TREE_COMPACT,
  });
}

function detailsPanelCollapsed(g) {
  return g.infoPanel && g.mainPanel && !g.infoPanelVisible && g.infoPanel.width < 5
    && g.infoPanelState === 'collapsed' && g.infoPanelPressed === 'false' && g.infoPanelFrameClosed
    && Number.isFinite(g.infoPanelPercent) && g.infoPanelPercent < 0.5
    && Number.isFinite(g.mainPanelPercent) && g.mainPanelPercent > 99.5;
}

function assertThreeRowGeometry(value) {
  try {
    assertThreeRowGeometryOnObservedLayout(value);
  }
  catch (error) {
    console.error('Actual layout geometry:', JSON.stringify(value));
    throw error;
  }
}

function assertThreeRowGeometryOnObservedLayout(value) {
  const { viewport, viewportHeight, documentWidth, row1, row2, row3, sidebar, sidebarFrame, sidebarMargins,
    sidebarToggle, treeToggle, treeOpen, tree, compactTree, fileArea, close, plus, address, search } = value;
  assert.ok(row1 && row2 && row3 && sidebar && sidebarToggle && treeToggle && fileArea && close && plus && address && search,
    'Expected visible layout controls were absent.');
  assert.ok([row1, row2, row3, address, search, sidebarToggle, treeToggle].every(r => r.width > 0 && r.height > 0),
    'A layout row or required control was collapsed to zero extent.');
  // The V2.4 glass sidebar is a genuine full-height flex child with a
  // 6px theme margin on every side, not a zero-margin rectangle. Validate
  // its parent fills the window AND its actual painted box fills that parent
  // minus only these small observed margins; a toolbar-height blank fails.
  assert.ok(sidebarFrame && sidebarMargins
    && Object.values(sidebarMargins).every(margin => Number.isFinite(margin) && margin >= 0 && margin <= 12),
  'Sidebar must have only small theme margins.');
  const withinPixel = (actual, expected) => Math.abs(actual - expected) <= 2;
  assert.ok(withinPixel(sidebarFrame.top, 0) && withinPixel(sidebarFrame.bottom, viewportHeight)
    && withinPixel(row1.top, sidebarFrame.top)
    && withinPixel(sidebar.top, sidebarFrame.top + sidebarMargins.top)
    && withinPixel(sidebar.bottom, sidebarFrame.bottom - sidebarMargins.bottom)
    && withinPixel(sidebar.left, sidebarFrame.left + sidebarMargins.left)
    && withinPixel(sidebar.height, sidebarFrame.height - sidebarMargins.top - sidebarMargins.bottom),
  'Main sidebar must span the full left window height, allowing only its measured theme margins.');
  assert.ok(row1.left >= sidebar.right - 3 && row1.left <= sidebar.right + 12
    && row1.right >= viewport - 12, 'Row 1 must occupy the right side only.');
  assert.ok(row2.left >= sidebar.right - 3 && row2.right >= viewport - 12,
    'Row 2 overlaps the left sidebar or fails to span the main workspace.');
  assert.ok(row1.bottom <= row2.top + 2, 'Title row overlaps global navigation.');
  assert.ok(row3.top >= row2.bottom - 3 && row3.left >= fileArea.left - 3,
    'File actions overlap navigation or the tree.');
  assert.ok(row2.left >= fileArea.left - 3 && row3.left >= sidebar.right - 3, 'File workspace overlaps a left panel.');
  assert.ok(sidebarToggle.left >= sidebar.left && sidebarToggle.right <= sidebar.right + 2
    && sidebarToggle.top >= sidebar.top && sidebarToggle.bottom <= row1.bottom + 8,
    'Main sidebar collapse must be in the sidebar header, not titlebar.');
  assert.ok(treeToggle.left >= row2.left && treeToggle.right <= address.left + 3
    && treeToggle.top >= row2.top - 3 && treeToggle.bottom <= row2.bottom + 3,
    'Independent tree control must precede the navigation controls.');
  if (treeOpen) {
    assert.ok(tree && tree.width > 20 && tree.height > 20, 'Navigation tree did not occupy its visible panel.');
    if (compactTree) {
      // At <=800 CSS pixels the existing tree uses an actual stacked panel,
      // not an overlapping overlay, preserving the only accessible toolbar.
      assert.ok(tree.bottom <= row2.top + 3 && tree.left >= sidebar.right - 3,
        'Compact tree must not overlay address or actions.');
    } else {
      assert.ok(tree.left >= sidebar.right - 3 && tree.right <= row2.left + 3
        && tree.right <= row3.left + 3 && tree.top <= row2.top + 3
        && tree.top >= row1.bottom - 3 && tree.bottom >= row3.bottom,
        'Independent tree must be below the title and left of both navigation and file actions.');
    }
  }
  assert.ok(close.right >= viewport - 12 && close.left >= row1.left && close.right <= viewport + 2,
    'Window controls are no longer on the accessible right end.');
  assert.ok(plus.left >= row1.left && plus.right <= close.left + 2, 'New tab is clipped or overlaps window controls.');
  assert.ok(address.left >= row2.left && search.right <= row2.right + 2, 'Address/search escaped the global navigation row.');
  assert.ok(documentWidth <= viewport + 3, 'Global document has unintended horizontal overflow.');
  assert.equal(value.toolbarCount, 1, 'Expected exactly one visible active-pane navigation toolbar.');
  assert.equal(value.actionCount, 1, 'Expected exactly one file action toolbar in row 3.');
  assert.equal(value.md5InNavigation, false, 'MD5 belongs in row 3, not the navigation row.');
}

async function setTreeVisible(visible) {
  if ((await geometry()).treeOpen !== visible) {
    await clickRealControl(TREE_TOGGLE);
  }
  let previousWidth = -1;
  let stable = 0;
  await browser.waitUntil(async () => {
    const g = await geometry();
    const width = g.tree?.width ?? 0;
    const expected = g.treeOpen === visible && (visible
      ? g.tree && g.tree.width > 20 && g.tree.height > 20
      : !g.tree || g.tree.width < 3);
    stable = expected && Math.abs(width - previousWidth) < 1 ? stable + 1 : 0;
    previousWidth = width;
    return stable >= 3;
  }, { timeout: 10000, interval: 150, timeoutMsg: 'Tree did not finish its real open/close transition.' });
}

async function resizeTreeBy(deltaX) {
  await browser.waitUntil(async () => (await controlGeometry(TREE_HANDLE)).hittable,
    { timeout: 10000, timeoutMsg: 'Visible desktop tree resize handle not hittable' });
  const { center } = await controlGeometry(TREE_HANDLE);
  await browser.performActions([{
    type: 'pointer', id: 'personalV23TreeResizeMouse', parameters: { pointerType: 'mouse' },
    actions: [
      { type: 'pointerMove', duration: 100, origin: 'viewport', ...center },
      { type: 'pointerDown', button: 0 },
      { type: 'pointerMove', duration: 350, origin: 'viewport', x: center.x + deltaX, y: center.y },
      { type: 'pointerUp', button: 0 },
    ],
  }]);
  await browser.releaseActions();
}

const FONT_CARD = '[data-e2e-root="global-font-settings"]';
const FONT_SIZE = '[data-e2e-action="global-font-size"]';
const FONT_FAMILY = '[data-e2e-action="global-font-family"]';
const FONT_RESET = '[data-e2e-action="global-font-reset"]';
const FONT_PREVIEW = '[data-e2e-root="global-font-preview"]';

async function openFontSettings() {
  await clickRealControl('button.nav-sidebar-item[data-e2e-page="settings"]');
  await waitForPathname('/settings');
  await clickRealControl('[data-e2e-settings-category="appearance"]');
  await $(FONT_CARD).waitForExist({ timeout: 30000 });
  await $(FONT_SIZE).scrollIntoView();
  await $(FONT_SIZE).waitForDisplayed({ timeout: 15000 });
  await $(FONT_FAMILY).waitForEnabled({ timeout: 30000 });
}

async function readTypography() {
  return browser.execute((selectors) => {
    const root = getComputedStyle(document.documentElement);
    const app = document.querySelector('.app-layout');
    const preview = document.querySelector(selectors.preview);
    const size = document.querySelector(selectors.size);
    const font = document.querySelector(selectors.family);
    return {
      fontSize: root.fontSize,
      cssSize: root.getPropertyValue('--personal-font-size').trim(),
      scale: root.getPropertyValue('--personal-font-scale').trim(),
      appFamily: app ? getComputedStyle(app).fontFamily : '',
      previewFamily: preview ? getComputedStyle(preview).fontFamily : '',
      inputValue: size?.value,
      selectedFont: font?.getAttribute('title'),
      saving: document.querySelector('.fonts-settings')?.getAttribute('aria-busy') === 'true',
      saveFailed: Boolean(document.querySelector('.fonts-settings [role=alert]')),
    };
  }, { size: FONT_SIZE, family: FONT_FAMILY, preview: FONT_PREVIEW });
}

function primaryFamily(css) {
  return css.split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase();
}

async function waitForTypography(size, font) {
  await browser.waitUntil(async () => {
    const actual = await readTypography();
    return actual.fontSize === `${size}px` && actual.cssSize === `${size}px`
      && Math.abs(Number(actual.scale) - size / 16) < 0.001
      && !actual.saving && !actual.saveFailed
      && Number(actual.inputValue) === size && actual.selectedFont === font
      && primaryFamily(actual.appFamily) === font.toLowerCase()
      && primaryFamily(actual.previewFamily) === font.toLowerCase();
  }, { timeout: 15000, interval: 150, timeoutMsg: 'Actual computed application typography/preview and visible controls did not match the requested value.' });
}

async function waitForFileTypography(size, expectedFamily) {
  await browser.waitUntil(async () => {
    const actual = await browser.execute(() => {
      const row = document.querySelector('.file-browser-list-view__entry');
      const tab = document.querySelector('.tab[is-active="true"] .tab__title');
      const tree = document.querySelector('.tree-view-node__name');
      const header = document.querySelector('.file-browser-list-view__header');
      if (!row || !tab || !tree || !header) return null;
      return {
        rowFont: parseFloat(getComputedStyle(row).fontSize),
        rowHeight: row.getBoundingClientRect().height,
        rowFamily: getComputedStyle(row).fontFamily,
        tabFont: parseFloat(getComputedStyle(tab).fontSize),
        treeFont: parseFloat(getComputedStyle(tree).fontSize),
        headerFont: parseFloat(getComputedStyle(header).fontSize),
        treeHeight: tree.closest('.tree-view-node__row').getBoundingClientRect().height,
      };
    });
    const close = (observed, reference) => Math.abs(observed - reference) <= 0.25;
    const scale = size / 16;
    const minimumHeight = Math.ceil(28 * Math.max(1, scale)) - 0.5;
    return actual && close(actual.rowFont, 13 * scale) && close(actual.tabFont, 13 * scale)
      && close(actual.treeFont, 13 * scale) && close(actual.headerFont, 12 * scale)
      && actual.rowHeight >= minimumHeight && actual.treeHeight >= minimumHeight
      && primaryFamily(actual.rowFamily) === expectedFamily.toLowerCase();
  }, { timeout: 15000, interval: 150, timeoutMsg: 'Real list/header/tab/tree text and virtual row geometry did not match global typography.' });
}

describe('Personal V2.4 true-entrypoint layout and MD5 regression', () => {
  let fixture;

  before(async () => {
    try {
      fixture = createPersonalFixture();
      await focusWindowThatContainsMainSidebar();
      await openNavigatorFromSidebar();
      await editPath(fixture.left);
    }
    catch (error) {
      console.error('Before-all synthetic fixture or navigation setup failed.');
      await logControlFailure(`${ACTIVE_NAV} .address-bar__edit-button`, error);
      throw error;
    }
  });

  after(async () => {
    if (!fixture) return;
    // Leave the fixture before removing its exact known files/directories.
    // A shell sharing violation or unexpected file is preserved and reported.
    const home = $('button.nav-sidebar-item[value="home"]');
    try {
      await home.waitForDisplayed({ timeout: 15000 });
      await clickRealControl('button.nav-sidebar-item[value="home"]');
      await waitForPathname('/');
      await $('.home-page__content').waitForDisplayed({ timeout: 15000 });
    }
    finally {
      fixture.cleanup();
    }
  });

  it('uses full-height sidebar, right-side layout rows, independent tree and scoped search', async () => {
    const initial = await geometry();
    assertThreeRowGeometry(initial);
    assert.equal(initial.treeOpen, false, 'Fresh Personal V2.5 must start with the independent tree closed.');
    assert.ok(detailsPanelCollapsed(initial),
      'Fresh details pane must truly be collapsed, with its toggle off and main panel at full width: ' + JSON.stringify(initial));
    assert.ok(initial.lastTab && initial.plus.left >= initial.lastTab.right - 2
      && initial.plus.left <= initial.lastTab.right + 28, 'Plus is not directly after the last fitting tab.');

    const previousTabs = (await $$(TABS)).length;
    await $(ADD).click();
    await browser.waitUntil(async () => (await $$(TABS)).length === previousTabs + 1, { timeout: 10000 });
    await $(`${TABS}[is-active="true"] .tab__close-button`).click();
    await browser.waitUntil(async () => (await $$(TABS)).length === previousTabs, { timeout: 10000 });
    await waitForPath(fixture.left);

    const collapse = $(COLLAPSE);
    const expandedWidth = (await geometry()).sidebar.width;
    await collapse.click();
    await browser.waitUntil(async () => (await geometry()).sidebar.width < expandedWidth - 20, { timeout: 5000 });
    assertThreeRowGeometry(await geometry());
    await collapse.click();
    await browser.waitUntil(async () => Math.abs((await geometry()).sidebar.width - expandedWidth) < 4, { timeout: 5000 });
    assertThreeRowGeometry(await geometry());

    // The same actual toggle controls a different, independent directory
    // tree, not the full-height left sidebar. Desktop width change must
    // shift both right-side rows without shifting the outer sidebar/title.
    await setTreeVisible(false);
    const closed = await geometry();
    await setTreeVisible(true);
    await browser.waitUntil(async () => {
      const state = await geometry();
      return state.tree && !state.compactTree && state.row2.left > closed.row2.left + 20;
    }, { timeout: 10000, timeoutMsg: 'Desktop tree did not move the actual navigation row right' });
    const opened = await geometry();
    assertThreeRowGeometry(opened);
    assert.ok(opened.tree.width > 20 && opened.row3.left > closed.row3.left + 20);
    assert.ok(Math.abs(opened.sidebar.width - closed.sidebar.width) < 3
      && Math.abs(opened.row1.left - closed.row1.left) < 3);
    await resizeTreeBy(32);
    await browser.waitUntil(async () => (await geometry()).tree.width > opened.tree.width + 16,
      { timeout: 10000, timeoutMsg: 'Real pointer tree resize did not change desktop tree width' });
    assertThreeRowGeometry(await geometry());
    await resizeTreeBy(-32);
    await browser.waitUntil(async () => Math.abs((await geometry()).tree.width - opened.tree.width) < 8,
      { timeout: 10000 });
    await setTreeVisible(false);
    const beforeDetails = await geometry();
    assertThreeRowGeometry(beforeDetails);
    assert.ok(detailsPanelCollapsed(beforeDetails), 'Details must be closed before its real toggle test.');
    await clickFileAction('info-panel');
    let detailsGeometry;
    try {
      await browser.waitUntil(async () => {
        const g = detailsGeometry = await geometry();
        return g.infoPanelVisible && g.infoPanelVisibleWidth > 50 && (g.infoPanel?.width ?? 0) > 50
          && g.infoPanelState === 'expanded' && g.infoPanelPressed === 'true' && !g.infoPanelFrameClosed
          && Number.isFinite(g.infoPanelPercent) && g.infoPanelPercent > 0
          && Number.isFinite(g.mainPanelPercent) && g.mainPanelPercent < 99.5
          && g.mainPanel && g.mainPanel.width < beforeDetails.mainPanel.width - 50;
      }, { timeout: 15000, interval: 150, timeoutMsg: 'Manual details pane control did not open the actual pane or reduce main width.' });
      await clickFileAction('info-panel');
      await browser.waitUntil(async () => {
        const g = detailsGeometry = await geometry();
        return detailsPanelCollapsed(g) && Math.abs(g.mainPanel.width - beforeDetails.mainPanel.width) < 5;
      }, { timeout: 15000, interval: 150, timeoutMsg: 'Manual details pane control did not release its width or restore the main panel.' });
    }
    catch (error) {
      console.error('Actual details panel geometry', JSON.stringify({ before: beforeDetails, latest: detailsGeometry }));
      throw error;
    }

    await $(`${ACTIVE_NAV} [data-e2e-action="nav-search"]`).click();
    const scope = $('.global-search-view__scope-path');
    await scope.waitForDisplayed({ timeout: 15000 });
    assert.ok(normalizePath(await scope.getText()).includes(normalizePath(fixture.left)), 'Recursive search did not use the active fixture directory.');
    const closeSearch = $(`${ACTIVE_NAV} [data-e2e-action="nav-search-close"]`);
    await closeSearch.waitForClickable({ timeout: 15000 });
    await closeSearch.click();
    await waitForPath(fixture.left);
  });

  it('keeps window controls, add-tab and row 3 overflow reachable when the native window is narrow', async () => {
    const original = await browser.getWindowRect();
    const initialViewport = (await controlGeometry(TITLE)).viewport;
    let extras = 0;
    try {
      // Use the real native WebDriver resize, then prove the viewport changed.
      // No CSS zoom, simulated viewport, internal setting or fake control state.
      await browser.setWindowSize(740, Math.max(640, Math.min(original.height, 820)));
      await browser.waitUntil(async () => (await geometry()).viewport <= 800, {
        timeout: 10000, interval: 150, timeoutMsg: 'BLOCKED: the native WebDriver could not establish a narrow application window.',
      });
      assertThreeRowGeometry(await geometry());
      await setTreeVisible(true);
      const compact = await geometry();
      assert.ok(compact.compactTree, 'Narrow window did not enter stacked-tree mode.');
      assertThreeRowGeometry(compact);
      assert.ok((await controlGeometry(TREE_TOGGLE)).hittable,
        'Tree toggle must remain pointer-hittable while the compact tree is open.');
      assert.ok((await controlGeometry(`${ACTIVE_NAV} .address-bar__edit-button`)).hittable,
        'Actual address edit control must remain pointer-hittable while the compact tree is open.');
      await setTreeVisible(false);

      const previousTabs = (await $$(TABS)).length;
      for (let index = 0; index < 5; index++) {
        await $(ADD).scrollIntoView();
        await $(ADD).waitForClickable({ timeout: 10000 });
        await $(ADD).click();
        extras += 1;
        await browser.waitUntil(async () => (await $$(TABS)).length === previousTabs + extras, { timeout: 10000 });
      }
      await $(ADD).scrollIntoView();
      assertThreeRowGeometry(await geometry());

      // Close only tabs created above, via the real active-tab close control.
      while (extras > 0) {
        await $(`${TABS}[is-active="true"] .tab__close-button`).click();
        extras -= 1;
        await browser.waitUntil(async () => (await $$(TABS)).length === previousTabs + extras, { timeout: 10000 });
      }
      await waitForPath(fixture.left);

      const overflow = $(`${ACTIONS} [data-personal-file-action="overflow"]`);
      await overflow.waitForClickable({ timeout: 10000 });
      await overflow.click();
      await browser.waitUntil(async () => {
        for (const menuItem of await $$('[data-personal-overflow-action]')) {
          if (await menuItem.isDisplayed()) return true;
        }
        return false;
      }, { timeout: 10000, timeoutMsg: 'Narrow file-action overflow did not expose actual accessible menu items.' });
      await browser.keys('Escape');
    }
    finally {
      while (extras > 0) {
        await $(`${TABS}[is-active="true"] .tab__close-button`).click();
        extras -= 1;
      }
      await restoreNativeWindow(original, initialViewport);
    }
  });

  it('routes global address, Up and Back to the actually focused split pane only', async () => {
    await editPath(fixture.left);
    await clickFileAction('split');
    await browser.waitUntil(async () => (await $$(PANE)).length === 2, { timeout: 15000 });
    await (await $$(PANE))[1].$('.file-browser__pane-location').click();
    await browser.waitUntil(async () => (await paneState())[1]?.active, { timeout: 10000 });

    await editPath(fixture.right);
    let states = await paneState();
    assert.equal(states[0].path, normalizePath(fixture.left));
    assert.equal(states[1].path, normalizePath(fixture.right));
    assert.ok(!states[0].active && states[1].active);
    assertThreeRowGeometry(await geometry());

    await (await $$(PANE))[0].$('.file-browser__pane-location').click();
    await waitForPath(fixture.left);
    const up = $(`${ACTIVE_NAV} [data-e2e-action="nav-up"]`);
    await up.waitForClickable();
    await up.click();
    await waitForPath(fixture.root);
    states = await paneState();
    assert.equal(states[1].path, normalizePath(fixture.right), 'Navigating the first pane changed the second pane.');

    const back = $(`${ACTIVE_NAV} [data-e2e-action="nav-back"]`);
    await back.waitForClickable();
    await back.click();
    await waitForPath(fixture.left);
    states = await paneState();
    assert.equal(states[1].path, normalizePath(fixture.right));

    await clickFileAction('split');
    await browser.waitUntil(async () => (await $$(PANE)).length === 1, { timeout: 10000 });
    await editPath(fixture.left);
  });

  it('calculates actual MD5 from selected native file and does not hash its unselected neighbors', async () => {
    await editPath(fixture.left);
    assert.equal(await (await findRow(fixture.alpha)).$(MD5_CELL).isExisting(), false, 'Fresh profile must not show MD5 automatically.');

    await selectAndCalculate(fixture.alpha);
    await assertMd5Hash(fixture.alpha, RFC_ABC);
    await assertNotHashed(fixture.beta);
    await assertNotHashed(fixture.empty);
    assert.equal(fs.readFileSync(fixture.alpha, 'utf8'), 'abc');
    assert.equal(fs.readFileSync(fixture.beta, 'utf8'), 'fixture only');
  });

  it('copies exactly the synthetic MD5 through the displayed copy control when clipboard write is explicitly authorized', async function () {
    if (process.platform !== 'win32' || process.env.SFM_E2E_CLIPBOARD_FIXTURE_AUTHORIZED !== '1') {
      console.log('NOT RUN: clipboard write requires a dedicated authorized synthetic Windows session.');
      this.skip();
      return;
    }
    await editPath(fixture.left);
    const copy = await assertMd5Hash(fixture.alpha, RFC_ABC);
    await copy.scrollIntoView();
    await copy.click();
    const powerShell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    await browser.waitUntil(() => {
      const result = spawnSync(powerShell, ['-NoProfile', '-NonInteractive', '-Command', 'Get-Clipboard -Raw'], {
        encoding: 'utf8', timeout: 10000, windowsHide: true, shell: false,
      });
      // Never print clipboard contents, even on failure.
      return result.status === 0 && String(result.stdout ?? '').trim() === RFC_ABC;
    }, { timeout: 15000, interval: 300, timeoutMsg: 'Synthetic MD5 was not copied to the authorized test clipboard.' });
  });

  it('keeps an unchanged verified MD5 after real listing refresh and invalidates it after synthetic content changes', async () => {
    await editPath(fixture.left);
    await assertMd5Hash(fixture.alpha, RFC_ABC);

    const sentinel = fixture.createFile(path.join('left', 'Refresh-Sentinel.txt'), 'sentinel');
    await refreshFromGlobalNavigation();
    await findRow(sentinel);
    await assertMd5Hash(fixture.alpha, RFC_ABC);
    await assertNotHashed(fixture.beta);
    await assertNotHashed(sentinel);

    fixture.overwriteFile(path.join('left', 'ABC-中文.txt'), 'abcd');
    await refreshFromGlobalNavigation();
    const stale = await waitForMd5Status(fixture.alpha, ['stale']);
    assert.equal(await stale.$(MD5_COPY).isExisting(), false, 'An outdated hash must not remain copyable.');
    assert.ok(!(await stale.getText()).includes(RFC_ABC), 'The old digest was presented as a current result.');
    await assertNotHashed(fixture.beta);
    await selectAndCalculate(fixture.alpha);
    await assertMd5Hash(fixture.alpha, md5Of('abcd'));
  });

  it('hashes all immediate ordinary files only after explicit directory action, never recursively', async () => {
    await editPath(fixture.left);
    await clickRealControl(`${ACTIONS} [data-e2e-action="md5-menu"]`);
    await clickRealControl('[data-e2e-action="md5-directory"]');

    await assertMd5Hash(fixture.alpha, md5Of('abcd'));
    await assertMd5Hash(fixture.beta, md5Of('fixture only'));
    await assertMd5Hash(fixture.empty, RFC_EMPTY);
    await assertMd5Hash(path.join(fixture.left, 'Refresh-Sentinel.txt'), md5Of('sentinel'));
    const directory = await waitForMd5Status(fixture.nested, ['unsupported']);
    assert.equal(await directory.$(MD5_COPY).isExisting(), false, 'Directory itself received a file digest.');

    // Open the previously unlisted child to prove no recursive MD5 result was
    // cached by the explicit immediate-directory action.
    await editPath(fixture.nested);
    await assertNotHashed(fixture.nestedFile);
    assert.equal(fs.readFileSync(fixture.nestedFile, 'utf8'), 'nested only');
    await editPath(fixture.left);
  });

  it('never presents a bogus digest when native reading of an ordinary synthetic file fails', async function () {
    if (process.platform !== 'win32') {
      this.skip();
      return;
    }
    await editPath(fixture.errorFolder);
    const row = await findRow(fixture.lockedFile);
    await row.click();
    const release = await lockSyntheticWindowsFile(fixture.lockedFile, fixture.root);
    try {
      await clickRealControl(`${ACTIONS} [data-e2e-action="md5-selected"]`);
      const failed = await waitForMd5Status(fixture.lockedFile, ['error', 'unverifiable']);
      assert.equal(await failed.$(MD5_COPY).isExisting(), false, 'A failed native read produced a copyable digest.');
      assert.ok(!/[a-f0-9]{32}/i.test(await failed.getText()), 'A failed native read displayed a digest.');
    }
    finally {
      await release();
    }
    assert.equal(fs.readFileSync(fixture.lockedFile, 'utf8'), 'exclusive fixture');
  });

  for (const kind of ['mapped', 'unc']) {
    it(`calculates using an explicitly authorized pre-existing ${kind} test location without creating a share or mapping`, async function () {
      const parent = authorizedNetworkParent(kind);
      if (!parent) {
        console.log(`NOT RUN: no explicitly authorized existing ${kind} fixture root.`);
        this.skip();
        return;
      }

      const network = createPersonalFixture(parent);
      try {
        await editPath(network.left);
        await selectAndCalculate(network.alpha);
        await assertMd5Hash(network.alpha, RFC_ABC);
        await assertNotHashed(network.beta);
        await refreshFromGlobalNavigation();
        await assertMd5Hash(network.alpha, RFC_ABC);
      }
      finally {
        // Move away before removing the exact synthetic files. Never touch
        // existing share contents or disconnect/create the mapping.
        await editPath(fixture.left);
        network.cleanup();
      }
    });
  }
  it('changes actual global font size and installed family, persists through a WebView reload, and restores defaults', async () => {
    await openFontSettings();
    const initial = await readTypography();
    assert.equal(initial.selectedFont, 'system-ui');
    await waitForTypography(16, 'system-ui');

    // Native range responds to actual pointer/keyboard input; never mutate
    // DOM values or the settings store directly.
    await clickRealControl(FONT_SIZE);
    await browser.keys('End');
    await waitForTypography(19, 'system-ui');

    await $(FONT_FAMILY).scrollIntoView();
    await clickRealControl(FONT_FAMILY);
    const candidate = await browser.execute(() => {
      const options = [...document.querySelectorAll('[data-e2e-font-family]')];
      return options.find(option => option.getAttribute('data-e2e-font-family') !== 'system-ui'
        && !option.matches(':disabled, [aria-disabled="true"], [data-disabled]'))?.getAttribute('data-e2e-font-family') ?? null;
    });
    assert.ok(candidate, 'No available installed alternative font was offered by the actual font picker.');
    const option = `[data-e2e-font-family=${JSON.stringify(candidate)}]`;
    await $(option).scrollIntoView();
    await clickRealControl(option);
    await waitForTypography(19, candidate);

    // Navigate to the actual file manager before reloading; verify typography
    // was applied globally, not merely to the settings preview.
    await openNavigatorFromSidebar();
    await editPath(fixture.left);
    const navigatorTypography = await readTypography();
    assert.equal(navigatorTypography.fontSize, '19px');
    assert.equal(primaryFamily(navigatorTypography.appFamily), candidate.toLowerCase());
    assert.equal((await geometry()).treeOpen, false, 'Manually collapsed tree must remain closed after leaving and reopening navigator.');
    await setTreeVisible(true);
    await waitForFileTypography(19, candidate);
    assertThreeRowGeometry(await geometry());
    await setTreeVisible(false);

    // Reload the actual WebView, not a synthetic store. The existing native
    // profile is retained by WDIO; reopen settings using visible controls.
    await browser.refresh();
    await focusWindowThatContainsMainSidebar();
    await openFontSettings();
    await waitForTypography(19, candidate);
    await $(FONT_RESET).scrollIntoView();
    await clickRealControl(FONT_RESET);
    await waitForTypography(16, 'system-ui');

    await browser.refresh();
    await focusWindowThatContainsMainSidebar();
    await openFontSettings();
    await waitForTypography(16, 'system-ui');
    await openNavigatorFromSidebar();
    await editPath(fixture.left);
    assert.equal((await geometry()).treeOpen, false, 'Manually closed tree must remain closed after native WebView reload.');
    await setTreeVisible(true);
    await waitForFileTypography(16, 'system-ui');
    assertThreeRowGeometry(await geometry());
  });

});
