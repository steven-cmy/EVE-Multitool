// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest';
import i18n, { supportedLocales } from '@/core/i18n';
import { originalNames, resetOfficialNames } from '@/core/sde/officialNames';
import { englishNames } from '@/core/settings/englishNames';

beforeEach(() => {
  resetOfficialNames();
  i18n.global.locale.value = 'zh-CN' as never;
});
afterEach(() => {
  englishNames.value = false;
  i18n.global.locale.value = 'en-US' as never;
});

it('文案里的官方名称随“重要名称”换成英文，自己的说明不变，并记下原文', () => {
  const key = 'mining.setup.burstOptimization';
  expect(i18n.global.t(key)).toBe('采矿激光器优化（缩短周期）');
  englishNames.value = true;
  expect(i18n.global.t(key)).toBe('Mining Laser Optimization（缩短周期）');
  expect(originalNames('Mining Laser Optimization', 'zh')).toEqual(['采矿激光器优化']);
  expect(i18n.global.t('fitting.conditions.npc.angel')).toBe('Angel Cartel');
});

it('每种语言引用的官方名称都存在，同一种语言里不重复', () => {
  for (const locale of supportedLocales) {
    const messages = i18n.global.getLocaleMessage(locale) as { official: Record<string, string> };
    const names = Object.values(messages.official);
    expect([locale, new Set(names).size]).toEqual([locale, names.length]);
    for (const [, key] of JSON.stringify(messages).matchAll(/@\.official:\{'official\.(\w+)'\}/g)) {
      expect([locale, key, messages.official[key!]]).not.toContain(undefined);
    }
    expect(JSON.stringify(messages).match(/@\.official(?!:\{'official\.\w+'\})/)).toBeNull();
  }
});
