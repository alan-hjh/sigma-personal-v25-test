// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { messages } from '@/localization/data';
import { settingsDetailKeys } from './settings-detail-keys';

export const SHORTCUTS_SECTION_SEARCH_KEYS = [
  'settingsTabs.shortcuts',
  'settingsTags.shortcuts',
] as const;

export type SettingsSectionSearchFields = {
  key: string;
  titleKey: string;
  tags: string;
  category: string;
};

export type SettingsShortcutSearchItem = {
  labelKey?: string;
  titles?: string[];
  combinations: string[];
};

const SHORTCUT_DISPLAY_ALIASES: Array<[string, string]> = [
  ['↑', 'ArrowUp'],
  ['↓', 'ArrowDown'],
  ['←', 'ArrowLeft'],
  ['→', 'ArrowRight'],
  ['Del', 'Delete'],
  ['Mouse Button 4', 'MouseButton4'],
  ['Mouse Button 5', 'MouseButton5'],
];

function getNestedValue(obj: Record<string, unknown>, path: string): string | undefined {
  const keys = path.split('.');
  let current: unknown = obj;

  for (const key of keys) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }

    current = (current as Record<string, unknown>)[key];
  }

  return typeof current === 'string' ? current : undefined;
}

const translationCache = new Map<string, readonly string[]>();

export function getAllTranslations(key: string): readonly string[] {
  const cached = translationCache.get(key);
  if (cached) return cached;
  const translations: string[] = [];

  for (const locale of Object.keys(messages)) {
    const localeMessages = messages[locale as keyof typeof messages];
    const value = getNestedValue(localeMessages as Record<string, unknown>, key);

    if (value) {
      translations.push(value.toLowerCase());
    }
  }

  translationCache.set(key, translations);
  return translations;
}

export function normalizeSettingsSearchTerm(searchTerm: string): string {
  return searchTerm.trim().toLowerCase();
}

export function matchesAnyLocale(key: string, searchTerm: string): boolean {
  const normalizedSearch = normalizeSettingsSearchTerm(searchTerm);

  if (!normalizedSearch) {
    return true;
  }

  return getAllTranslations(key).some(translation => translation.includes(normalizedSearch));
}

function applyShortcutModifierAliases(value: string): string {
  return value
    .replaceAll('commandorcontrol', 'ctrl')
    .replaceAll('control', 'ctrl')
    .replaceAll('windows', 'win')
    .replaceAll('command', 'win')
    .replaceAll('super', 'win')
    .replaceAll('meta', 'win')
    .replaceAll('cmd', 'win');
}

function normalizeShortcutCombinationText(value: string): string {
  const compact = value
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, '+');

  return applyShortcutModifierAliases(compact);
}

function splitShortcutComboParts(normalizedCombo: string): string[] {
  const parts: string[] = [];
  let currentPart = '';

  for (const character of normalizedCombo) {
    if (character === '+') {
      if (currentPart) {
        parts.push(currentPart);
        currentPart = '';
      }
      else {
        parts.push('+');
      }
    }
    else {
      currentPart += character;
    }
  }

  if (currentPart) {
    parts.push(currentPart);
  }

  return parts;
}

export function getShortcutCombinationSearchTexts(formattedLabel: string): string[] {
  if (!formattedLabel) {
    return [];
  }

  const texts = [formattedLabel];

  for (const [displayToken, alias] of SHORTCUT_DISPLAY_ALIASES) {
    if (formattedLabel.includes(displayToken)) {
      texts.push(formattedLabel.replaceAll(displayToken, alias));
    }
  }

  return texts;
}

function isShortcutPartMatch(comboPart: string, queryPart: string): boolean {
  if (comboPart === queryPart) {
    return true;
  }

  return queryPart.length >= 2 && comboPart.startsWith(queryPart);
}

function matchesNormalizedShortcutCombination(formattedKeys: string, searchTerm: string): boolean {
  if (!formattedKeys) {
    return false;
  }

  const normalizedQuery = normalizeShortcutCombinationText(normalizeSettingsSearchTerm(searchTerm));

  if (!normalizedQuery) {
    return false;
  }

  const normalizedCombo = normalizeShortcutCombinationText(formattedKeys);

  if (normalizedCombo === normalizedQuery) {
    return true;
  }

  const compactCombo = normalizedCombo.replaceAll('+', '');
  const compactQuery = normalizedQuery.replaceAll('+', '');

  if (normalizedQuery.includes('+') && compactQuery.length > 0 && normalizedCombo.includes(normalizedQuery)) {
    return true;
  }

  if (!normalizedQuery.includes('+') && compactQuery.length >= 3 && compactCombo.includes(compactQuery)) {
    return true;
  }

  const queryParts = splitShortcutComboParts(normalizedQuery);
  const comboParts = splitShortcutComboParts(normalizedCombo);

  if (queryParts.length === 0 || comboParts.length === 0) {
    return false;
  }

  if (queryParts.length > 1) {
    return queryParts.every(queryPart =>
      comboParts.some(comboPart => isShortcutPartMatch(comboPart, queryPart)),
    );
  }

  const [singlePart] = queryParts;
  const mainKey = comboParts[comboParts.length - 1];

  if (singlePart.length >= 3) {
    return comboParts.some(comboPart => isShortcutPartMatch(comboPart, singlePart) || comboPart.includes(singlePart));
  }

  return comboParts.some(comboPart => comboPart === singlePart)
    || (singlePart.length >= 2 && mainKey.includes(singlePart));
}

export function matchesShortcutCombination(formattedKeys: string, searchTerm: string): boolean {
  return getShortcutCombinationSearchTexts(formattedKeys).some(combinationText =>
    matchesNormalizedShortcutCombination(combinationText, searchTerm),
  );
}

export function shortcutSearchItemMatches(
  item: SettingsShortcutSearchItem,
  searchTerm: string,
): boolean {
  const normalizedSearch = normalizeSettingsSearchTerm(searchTerm);

  if (!normalizedSearch) {
    return true;
  }

  if (item.labelKey && matchesAnyLocale(item.labelKey, normalizedSearch)) {
    return true;
  }

  if (item.titles?.some(title => title.toLowerCase().includes(normalizedSearch))) {
    return true;
  }

  return item.combinations.some(combination =>
    matchesShortcutCombination(combination, normalizedSearch),
  );
}

export function filterItemsForSettingsSearch<T>(
  items: T[],
  searchTerm: string,
  itemMatches: (item: T) => boolean,
  sectionKeys: readonly string[] = SHORTCUTS_SECTION_SEARCH_KEYS,
): T[] {
  const normalizedSearch = normalizeSettingsSearchTerm(searchTerm);

  if (!normalizedSearch) {
    return items;
  }

  const matchingItems = items.filter(itemMatches);

  if (matchingItems.length > 0) {
    return matchingItems;
  }

  const sectionMatches = sectionKeys.some(key => matchesAnyLocale(key, normalizedSearch));
  return sectionMatches ? items : matchingItems;
}

export function filterSettingsSections<T extends SettingsSectionSearchFields>(
  sections: T[],
  searchTerm: string,
  currentTab: string,
  extraSectionMatchers: Partial<Record<string, (normalizedSearch: string) => boolean>> = {},
): T[] {
  const normalizedSearch = normalizeSettingsSearchTerm(searchTerm);

  if (!normalizedSearch) {
    return sections.filter(section => section.category === currentTab);
  }

  return sections.filter((section) => {
    if (matchesAnyLocale(section.titleKey, normalizedSearch)) {
      return true;
    }

    if (matchesAnyLocale(section.tags, normalizedSearch)) {
      return true;
    }

    return extraSectionMatchers[section.key]?.(normalizedSearch) ?? false;
  });
}

// Search all settings without loading every component. Rank exact names above
// partial labels, synonyms and broad category terms; locale can differ from UI.
const detailAliases: Record<string, readonly string[]> = {
  'settings.fonts.size': ['font size', '字体大小', '字号'],
  'settings.fonts.selectedFont': ['font family', 'font type', '字体类型', '字体选择'],
  'settings.experimental.personalShell.folderTitle': ['默认文件管理器', '默认打开方式', 'default file manager', 'default folder opener'],
  'settings.experimental.personalShell.contextTitle': ['右键菜单', 'context menu', '使用 Sigma 打开'],
  'settings.experimental.personalShell.winETitle': ['win+e', 'win e', 'Windows+E'],
  'settings.personalFiles.automaticFolderSizes': ['自动计算文件夹大小', 'automatic folder size'],
};

const settingAliases: Record<string, readonly string[]> = {
  fonts: ['font size', 'font family', 'typography', '字体大小', '字号', '字体类型', '文字'],
  visualEffects: ['glass', 'acrylic', 'mica', '玻璃', '毛玻璃', '透明度', '背景模糊'],
  driveCard: ['capacity', 'disk bar', '容量条', '磁盘容量', '磁盘颜色'],
  fileView: ['selection', '框选', '文件间距'],
  defaultViewLayout: ['view', 'six views', 'layout', '视图', '六种视图', '布局', '默认视图'],
  grouping: ['no grouping', '分组', '不分组'],
  folderSizes: ['folder size', 'directory size', 'calculate all folders', '文件夹大小', '目录大小', '一键计算大小'],
  md5Column: ['md5', 'checksum', 'hash', '文件校验', '哈希', 'MD5列'],
  defaultFileManager: ['win+e', 'default folder', '系统集成', '默认管理器', '右键菜单', '资源管理器'],
  animations: ['animation', 'reduce motion', '轻量动画', '关闭动效', '减少动态效果'],
  defaultDirectory: ['new tab path', '新建标签', '默认目录'],
  globalSearch: ['recursive search', '全局搜索', '递归搜索'],
};

export type SettingsSearchResult<T extends SettingsSectionSearchFields> = {
  section: T;
  detailKey?: string;
  score: number;
};

function termScore(texts: readonly string[], rawQuery: string): number {
  const query = normalizeSettingsSearchTerm(rawQuery);
  if (!query) return 0;
  let best = 0;

  for (const text of texts) {
    const value = normalizeSettingsSearchTerm(text);
    if (value === query) best = Math.max(best, 100);
    else if (value.startsWith(query)) best = Math.max(best, 85);
    else if (value.includes(query)) best = Math.max(best, 70);
    else if (query.split(/\s+/).every(word => value.includes(word))) best = Math.max(best, 60);
  }

  return best;
}

export function findSettingsTargets<T extends SettingsSectionSearchFields>(
  sections: readonly T[],
  searchTerm: string,
  extraMatches: ReadonlySet<string> = new Set(),
): SettingsSearchResult<T>[] {
  const query = normalizeSettingsSearchTerm(searchTerm);
  if (!query) return [];
  return sections.flatMap((section) => {
    const titleScore = termScore(getAllTranslations(section.titleKey), query);
    let detailKey: string | undefined;
    let detailScore = 0;

    for (const key of settingsDetailKeys[section.key] ?? []) {
      if (key === section.titleKey) continue;
      const score = termScore([...getAllTranslations(key), ...(detailAliases[key] ?? [])], query);

      if (score > detailScore) {
        detailScore = score;
        detailKey = key;
      }
    }

    const aliasScore = termScore(settingAliases[section.key] ?? [], query);
    const tagScore = termScore(getAllTranslations(section.tags), query);
    const score = Math.max(
      titleScore,
      detailScore > 0 ? detailScore - 5 : 0,
      aliasScore > 0 ? aliasScore - 12 : 0,
      tagScore > 0 ? tagScore - 30 : 0,
      extraMatches.has(section.key) ? 50 : 0,
    );
    return score > 0
      ? [{
          section,
          detailKey: detailScore > titleScore ? detailKey : undefined,
          score,
        }]
      : [];
  }).sort((a, b) => b.score - a.score);
}
