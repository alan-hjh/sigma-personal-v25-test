// SPDX-License-Identifier: GPL-3.0-or-later
import { invoke } from '@tauri-apps/api/core';

type StartupPhase
  = | 'app-mounted' | 'settings-ready' | 'workspace-ready' | 'route-ready'
    | 'first-pane-content' | 'first-pane-error' | 'first-pane-interactive'
    | 'home-ready' | 'other-page-ready';

const recorded = new Set<StartupPhase>();

// Native code records its own monotonic elapsed milliseconds and persists
// only for an explicit benchmark launch. No user paths or arbitrary values.
export function markStartupPhase(phase: StartupPhase): void {
  if (recorded.has(phase)) return;
  recorded.add(phase);

  // Instrumentation must never fail a directory load or prevent startup.
  try {
    void Promise.resolve(invoke('mark_startup_phase', { phase })).catch(() => {});
  }
  catch {
  }
}

let firstPaneSettled = false;

// Call only after the real requested directory read and Vue DOM update.
// Two animation frames allow a rendering opportunity, not proof of an input
// event. Keep the generation/active-pane check live until those frames arrive.
export function markFirstPaneSettled(ok: boolean, stillCurrent: () => boolean): void {
  if (firstPaneSettled || !stillCurrent()) return;

  if (!ok) {
    firstPaneSettled = true;
    markStartupPhase('first-pane-error');
    return;
  }

  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (firstPaneSettled || !stillCurrent()) return;
    firstPaneSettled = true;
    markStartupPhase('first-pane-content');
    markStartupPhase('first-pane-interactive');
  }));
}
