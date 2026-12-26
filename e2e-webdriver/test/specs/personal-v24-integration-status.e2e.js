// SPDX-License-Identifier: GPL-3.0-or-later
// Actual isolated Debug WebView2 entrypoint. Never enable or restore a live
// Windows association, register a global shortcut, or call a hidden store.
import assert from 'node:assert/strict';
import { $, browser } from '@wdio/globals';
import { focusWindowThatContainsMainSidebar, waitForPathname } from '../helpers/main-window.js';

const ROOT = '[data-e2e-root="personal-shell-integration"]';
const SETTINGS = 'button.nav-sidebar-item[data-e2e-page="settings"]';
const EXPERIMENTAL = '[data-e2e-settings-category="experimental"]';
const SHORTCUTS = '[data-e2e-settings-category="shortcuts"]';

async function clickVisible(selector) {
  const control = $(selector);
  await control.waitForDisplayed({ timeout: 20000 });
  await control.scrollIntoView();
  await control.waitForClickable({ timeout: 15000 });
  await control.click();
}

async function assertDebugWriteGate() {
  await browser.waitUntil(async () => {
    try {
      const values = await Promise.all(['folderDefault', 'contextMenu'].map(key =>
        $(`[data-e2e-status="${key}"]`).getAttribute('data-state')));
      return values.every(state => state === 'unsupported');
    }
    catch { return false; }
  }, { timeout: 20000, interval: 150, timeoutMsg: 'Both real native integration states must be unsupported in isolated Debug.' });
  for (const selector of ['#default-file-manager', '#personal-directory-verb', '#personal-win-e-integration']) {
    const control = $(selector);
    assert.equal(await control.getAttribute('aria-checked'), 'false', 'Disabled integration was incorrectly presented as enabled.');
    assert.equal(await control.isEnabled(), false, 'Isolated Debug must not permit a live registry or reserved shortcut operation.');
  }
  for (const selector of ['#personal-restore-folder-default', '#personal-restore-directory-verb', '#personal-restore-all']) {
    assert.equal(await $(selector).isEnabled(), false, 'No live recovery operation is authorized in isolated Debug.');
  }
}

describe('Personal V2.4 isolated native shell-integration guard', () => {
  it('reads actual Debug capability only; no production registration or automatic shortcut', async () => {
    await focusWindowThatContainsMainSidebar();
    await clickVisible(SETTINGS);
    await waitForPathname('/settings');
    await clickVisible(EXPERIMENTAL);
    await $(ROOT).waitForDisplayed({ timeout: 20000 });
    await assertDebugWriteGate();
    await clickVisible('#personal-integration-refresh');
    await assertDebugWriteGate();
    assert.equal(await $('#personal-open-windows-explorer').isEnabled(), true, 'The explicit Explorer fallback should be offered.');

    // This only navigates the real settings UI. It must not register a shortcut.
    await clickVisible('#personal-global-shortcut-settings');
    await browser.waitUntil(async () => (await $(SHORTCUTS).getAttribute('class')).includes('settings-nav-item--active'),
      { timeout: 15000, interval: 150 });
    const shortcutRow = $('[data-e2e-global-shortcut="launchApp"]');
    await shortcutRow.waitForExist({ timeout: 20000 });
    assert.equal(await shortcutRow.$('.shortcuts-table__kbd').isExisting(), false,
      'Fresh V2.4 must not assign or register a global application shortcut.');
    await clickVisible(EXPERIMENTAL);
    await assertDebugWriteGate();
  });
});
