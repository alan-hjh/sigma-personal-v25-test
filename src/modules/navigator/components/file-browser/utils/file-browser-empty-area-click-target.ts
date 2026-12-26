// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

const EMPTY_AREA_IGNORED_TARGET_SELECTOR = [
  '[data-entry-path]',
  '.file-browser-loading',
  '.file-browser__empty-state-container',
  '.file-browser-error',
].join(', ');

const EMPTY_AREA_CLICK_ROOT_SELECTOR = '.file-browser__scroll-area-viewport';

export function isFileBrowserEmptyAreaClickTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }

  if (target.closest(EMPTY_AREA_IGNORED_TARGET_SELECTOR)) {
    return false;
  }

  return target.closest(EMPTY_AREA_CLICK_ROOT_SELECTOR) !== null;
}

// Details rows may start a marquee from their unused cell/row space. Preserve
// the selected group's normal drag and all file content/interactive targets.
export function getUnselectedDetailRowBoxTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const row = target.closest<HTMLElement>('.file-browser-list-view__entry[data-entry-path]');
  if (!row || row.hasAttribute('data-selected') || !row.closest(EMPTY_AREA_CLICK_ROOT_SELECTOR)) return null;
  if (target.closest('[data-file-drag-content], button, input, textarea, select, a, [contenteditable], [role="checkbox"], .file-browser-list-view__entry-tags')) return null;
  return row;
}
