// SPDX-License-Identifier: GPL-3.0-or-later
// Actual WebView2 settings search and controls, isolated Debug profile only.
// No shell registration or live user settings are accessed.
import assert from 'node:assert/strict';
import { $, browser } from '@wdio/globals';
import { focusWindowThatContainsMainSidebar, waitForPathname } from '../helpers/main-window.js';

const SETTINGS = 'button.nav-sidebar-item[data-e2e-page="settings"]';
const SEARCH = '[data-e2e-action="settings-search"]';

async function clickVisible(selector) {
  const element = $(selector);
  await element.waitForDisplayed({ timeout: 20000 });
  await element.scrollIntoView();
  await element.waitForClickable({ timeout: 15000 });
  await element.click();
}

async function searchFor(text, expected, keyboard = false) {
  await clickVisible(SEARCH);
  await $(SEARCH).setValue(text);
  const result = $('[data-settings-result="' + expected + '"]');
  await result.waitForDisplayed({ timeout: 20000 });
  if (keyboard) {
    assert.equal(await $('#settings-result-0').getAttribute('data-settings-result'), expected,
      'Exact query must rank its own setting first.');
    await browser.keys(['Enter']);
  }
  else await clickVisible('[data-settings-result="' + expected + '"]');
  await browser.waitUntil(async () => {
    return await browser.execute((section) => {
      const el = document.querySelector('[data-settings-section="' + section + '"]');
      if (!el?.classList.contains('settings-view__section--target')) return false;
      const rect = el.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < innerHeight
        && (document.activeElement === el || el.contains(document.activeElement));
    }, expected);
  }, { timeout: 15000, interval: 100, timeoutMsg: 'Search must reveal and focus the actual setting card.' });
  assert.equal(await $(SEARCH).getValue(), '', 'Search field should return to normal category view.');
}

describe('Personal V2.5 actual settings search', () => {
  before(async () => {
    await focusWindowThatContainsMainSidebar();
    await clickVisible(SETTINGS);
    await waitForPathname('/settings');
    await $(SEARCH).waitForDisplayed({ timeout: 20000 });
  });

  it('finds the actual typography control using an English and a Chinese query', async () => {
    for (const [query, keyboard] of [['font size', true], ['全局字号', false]]) {
      await searchFor(query, 'fonts', keyboard);
      const slider = '[data-e2e-action="global-font-size"]';
      // Search has already focused the target. Its actual card must no longer
      // be held invisible by a category entrance stagger animation.
      const target = await browser.execute(selector => {
        const input = document.querySelector(selector);
        const card = input?.closest('.settings-view-item');
        if (!input || !card) return null;
        const rect = input.getBoundingClientRect();
        const style = getComputedStyle(card);
        return { animation: style.animationName, opacity: Number(style.opacity), focused: document.activeElement === input,
          inViewport: rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight,
          hit: input.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)) };
      }, slider);
      assert.ok(target && target.animation === 'none' && target.opacity === 1 && target.focused && target.inViewport && target.hit, JSON.stringify(target));
      await $(slider).waitForDisplayed({ timeout: 15000 });
      assert.equal(await $('[data-e2e-settings-category="appearance"]').getAttribute('aria-current'), 'page');
    }
  });

  it('locates folder size and MD5 preferences in Files & layout, preserving manual defaults', async () => {
    await searchFor('缩略图', 'defaultViewLayout');
    assert.equal(await $('[data-settings-search-key="settings.personalFiles.showThumbnails"]').getAttribute('aria-checked'), 'true');
    assert.equal(await $('[data-e2e-action="default-view-layout"]').getValue(), 'list');
    await searchFor('directory size', 'folderSizes');
    assert.equal(await $('[data-e2e-action="folder-size-mode"]').getAttribute('aria-checked'), 'false');
    await searchFor('MD5 列', 'md5Column');
    const toggle = $('[data-e2e-action="settings-md5-column"]');
    assert.equal(await toggle.getAttribute('aria-checked'), 'false');
    await clickVisible('[data-e2e-action="settings-md5-column"]');
    assert.equal(await toggle.getAttribute('aria-checked'), 'true');
    await clickVisible('[data-e2e-action="settings-md5-column"]');
    assert.equal(await toggle.getAttribute('aria-checked'), 'false');
  });

  it('disables animation via actual setting and keeps that preference across category navigation', async () => {
    await searchFor('动画', 'animations');
    const toggle = '[data-e2e-action="interface-animations"]';
    assert.equal(await $(toggle).getAttribute('aria-checked'), 'true');
    await clickVisible(toggle);
    await browser.waitUntil(async () => await browser.execute(() =>
      document.documentElement.dataset.sigmaMotion === 'reduced'), { timeout: 10000 });
    await clickVisible('[data-e2e-settings-category="files"]');
    await searchFor('reduce motion', 'animations');
    assert.equal(await $(toggle).getAttribute('aria-checked'), 'false');
    await clickVisible(toggle);
    assert.equal(await $(toggle).getAttribute('aria-checked'), 'true');
  });

  it('locates Win+E without activating it and shows a real zero-results state', async () => {
    await searchFor('Win+E', 'defaultFileManager');
    assert.equal(await $('#personal-win-e-integration').isEnabled(), false);
    await clickVisible(SEARCH);
    await $(SEARCH).setValue('missing__settings__fixture');
    await $('[data-e2e-root="settings-search-empty"]').waitForDisplayed({ timeout: 10000 });
    await browser.keys(['Escape']);
    assert.equal(await $(SEARCH).getValue(), '');
  });
});
