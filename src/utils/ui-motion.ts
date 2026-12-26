// SPDX-License-Identifier: GPL-3.0-or-later
// Respect the explicit application preference as well as accessibility settings.
// Loading/progress status indicators are deliberately not disabled.
export function shouldReduceUiMotion(preference?: boolean): boolean {
  if (preference === false) return true;
  if (typeof document !== 'undefined'
    && document.documentElement.dataset.sigmaMotion === 'reduced') return true;
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
