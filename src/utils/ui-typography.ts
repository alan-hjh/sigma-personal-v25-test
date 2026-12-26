// SPDX-License-Identifier: GPL-3.0-or-later

export const DEFAULT_UI_FONT = 'system-ui';
export const DEFAULT_UI_FONT_SIZE = 16;
export const MIN_UI_FONT_SIZE = 14;
export const MAX_UI_FONT_SIZE = 19;

export function normalizeUiFontSize(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_UI_FONT_SIZE;

  return Math.min(MAX_UI_FONT_SIZE, Math.max(MIN_UI_FONT_SIZE, Math.round(value)));
}

export function uiFontScale(value: unknown): number {
  return normalizeUiFontSize(value) / DEFAULT_UI_FONT_SIZE;
}

export function normalizeUiFontName(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_UI_FONT;
  const name = value.trim();
  // Do not accept control characters, malformed or unreasonably large names
  // from settings or from the OS font list. Other characters are safely quoted.
  if (!name || name.length > 128 || Array.from(name).some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return code < 32 || (code >= 127 && code <= 159);
  })) return DEFAULT_UI_FONT;

  return name;
}

export function uiFontFamily(value: unknown): string {
  const name = normalizeUiFontName(value);
  // A named family is a CSS string, never an arbitrary CSS expression.
  const primary = name === DEFAULT_UI_FONT
    ? DEFAULT_UI_FONT
    : JSON.stringify(name);
  return [
    primary,
    '"Microsoft YaHei UI"',
    '"Microsoft YaHei"',
    '"PingFang SC"',
    '"Noto Sans CJK SC"',
    '"WenQuanYi Micro Hei"',
    'system-ui',
    'sans-serif',
    '"Segoe UI Emoji"',
    '"Apple Color Emoji"',
    '"Noto Color Emoji"',
  ].join(', ');
}

export function applyUiTypography(root: HTMLElement, font: unknown, size: unknown): void {
  const fontSize = normalizeUiFontSize(size);
  root.style.setProperty('--personal-font-size', `${fontSize}px`);
  root.style.setProperty('--personal-font-scale', String(uiFontScale(fontSize)));
  root.style.setProperty('--default-font-family', uiFontFamily(font));
}
