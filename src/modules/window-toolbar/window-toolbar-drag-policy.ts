// SPDX-License-Identifier: GPL-3.0-or-later
/** Only the empty titlebar surface moves the window. All controls, including
 * the tab rail, buttons and teleported items, keep their own pointer events. */
export function isBlankWindowToolbarTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('.window-toolbar-spacer')) return true;
  return target.matches('.window-toolbar-action-layer');
}
