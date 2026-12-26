// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { isBlankWindowToolbarTarget } from '../window-toolbar-drag-policy';

describe('V2.2 global titlebar hit testing', () => {
  it('allows only titlebar empty surface and spacer, never tab or controls', () => {
    const bar = document.createElement('div');
    bar.className = 'window-toolbar-action-layer';
    bar.innerHTML = '<button class="nav-sidebar-collapse">Sidebar</button><div class="tab-bar"><button class="tab__close-button">X</button><button class="tab-bar__add-tab-button">+</button></div><div class="window-toolbar-spacer"></div><div class="window-actions"><button>Maximize</button></div>';
    expect(isBlankWindowToolbarTarget(bar)).toBe(true);
    expect(isBlankWindowToolbarTarget(bar.querySelector('.window-toolbar-spacer'))).toBe(true);

    for (const selector of ['.nav-sidebar-collapse', '.tab-bar', '.tab__close-button', '.tab-bar__add-tab-button', '.window-actions button']) {
      expect(isBlankWindowToolbarTarget(bar.querySelector(selector))).toBe(false);
    }

    expect(isBlankWindowToolbarTarget(null)).toBe(false);
  });
});
