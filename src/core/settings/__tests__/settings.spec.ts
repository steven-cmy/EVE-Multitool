// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  LEGACY_LOCALE_KEY,
  LEGACY_PRICE_METHOD_KEY,
  SETTINGS_KEY,
  defaultSettings,
  loadSettings,
  rootPx,
  saveSettings,
} from '../settings';

beforeEach(() => localStorage.clear());

describe('总设置', () => {
  it('没有任何存储时用默认值', () => {
    expect(loadSettings()).toEqual(defaultSettings());
  });

  it('旧 key 迁入新结构并删除旧 key', () => {
    localStorage.setItem(LEGACY_LOCALE_KEY, 'zh-CN');
    localStorage.setItem(LEGACY_PRICE_METHOD_KEY, 'fivePercent');
    const s = loadSettings();
    expect(s.locale).toBe('zh-CN');
    expect(s.priceMethod).toBe('fivePercent');
    expect(localStorage.getItem(LEGACY_LOCALE_KEY)).toBeNull();
    expect(localStorage.getItem(LEGACY_PRICE_METHOD_KEY)).toBeNull();
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)!).locale).toBe('zh-CN');
  });

  it('新结构优先，非法字段回退默认', () => {
    localStorage.setItem(LEGACY_LOCALE_KEY, 'de-DE');
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ locale: 'ja-JP', fontSize: 'huge', priceMethod: 'x' }),
    );
    const s = loadSettings();
    expect(s.locale).toBe('ja-JP');
    expect(s.fontSize).toBe('normal');
    expect(s.priceMethod).toBe('best');
  });

  it('损坏的 JSON 不抛错', () => {
    localStorage.setItem(SETTINGS_KEY, '{oops');
    expect(loadSettings()).toEqual(defaultSettings());
  });

  it('保存后能读回', () => {
    saveSettings({ ...defaultSettings(), fontSize: 'largest' });
    expect(loadSettings().fontSize).toBe('largest');
    expect(rootPx('largest')).toBe(18);
    expect(rootPx('normal')).toBe(14);
  });
});
