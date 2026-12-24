import { describe, expect, it } from 'vitest';
import { iskText, parseIsk, regroup } from '../parseIsk';

describe('parseIsk', () => {
  it.each([
    ['1.5b', 1.5e9],
    ['1.5 B', 1.5e9],
    ['1.5bil', 1.5e9],
    ['1.5 Billion', 1.5e9],
    ['200m', 2e8],
    ['200 mil', 2e8],
    ['200 MILLION', 2e8],
    ['15k', 15000],
    ['1.1b', 1.1e9],
    ['.5m', 5e5],
    ['ISK 1,234,567.89', 1234567.89],
    ['1,234.56 isk', 1234.56],
    ['1b 200m', 1.2e9],
    ['5万', 50000],
    ['3亿', 3e8],
    ['3 億', 3e8],
    ['１．５亿', 1.5e8],
    ['3亿5000万', 3.5e8],
    ['2천만', 2e7],
    ['20 млн', 2e7],
    ['20 млн.', 2e7],
    ['5кк', 5e6],
    ['1 234 567', 1234567],
    ["1'234'567", 1234567],
    ['-5m', -5e6],
    ['0', 0],
  ])('英文界面：%s', (text, value) => expect(parseIsk(text, 'en-US')).toBe(value));

  it.each([
    ['1,500', 'en-US', 1500],
    ['1,500', 'de-DE', 1.5],
    ['1.500', 'en-US', 1.5],
    ['1.500', 'de-DE', 1500],
    ['1,5b', 'en-US', 1.5e9],
    ['1,5b', 'de-DE', 1.5e9],
    ['1.5b', 'de-DE', 1.5e9],
    ['1,500b', 'en-US', 1.5e12],
    ['1,234,567', 'de-DE', 1234567],
    ['1.234.567,89', 'en-US', 1234567.89],
    ['1234.56', 'de-DE', 1234.56],
    ['0.500', 'de-DE', 0.5],
    ['1,5 Mrd.', 'de-DE', 1.5e9],
    ['200 Mio', 'de-DE', 2e8],
    ['1\u202f234\u202f567,5', 'fr-FR', 1234567.5],
    ['1,5 milliard', 'fr-FR', 1.5e9],
    ['1\u00a0234\u00a0567,5', 'ru-RU', 1234567.5],
    ['1,5 млрд', 'ru-RU', 1.5e9],
    ['5 mil', 'es-ES', 5000],
    ['5 mil', 'en-US', 5e6],
    ['2 mil millones', 'es-ES', 2e9],
    ['5w', 'zh-CN', 50000],
    ['3兆', 'ja-JP', 3e12],
  ])('%s（%s）', (text, locale, value) => expect(parseIsk(text, locale)).toBe(value));

  it.each([
    ['', 'en-US'],
    ['abc', 'en-US'],
    ['5x', 'en-US'],
    ['1b5', 'en-US'],
    ['1亿5', 'zh-CN'],
    ['200m 1b', 'en-US'],
    ['1,23,4', 'en-US'],
    ['1.2.3', 'en-US'],
    ['12 34', 'en-US'],
    ['5-3', 'en-US'],
    ['3兆', 'zh-CN'],
    ['1 Billion', 'de-DE'],
    ['1 billion', 'fr-FR'],
    ['99999999999b', 'en-US'],
  ])('读不出或有歧义的不猜：%s（%s）', (text, locale) => expect(parseIsk(text, locale)).toBeUndefined());

  it('框里的写法再读回来还是原来的数', () => {
    for (const locale of ['zh-CN', 'en-US', 'de-DE', 'es-ES', 'fr-FR', 'ja-JP', 'ko-KR', 'ru-RU'])
      for (const value of [0, 5.2, 999, 1234, 1500000, 1234567.89, 2.5e12]) expect(parseIsk(iskText(value, locale), locale)).toBe(value);
  });
});

describe('regroup', () => {
  /** 逐个键入，光标在末尾 */
  const type = (keys: string, locale: string) => {
    let text = '';
    for (const key of keys) text = regroup(text + key, text.length + 1, text, locale)?.text ?? text + key;
    return text;
  };
  it('边输边加千分位', () => {
    expect(type('1234567', 'en-US')).toBe('1,234,567');
    expect(type('1234567,5', 'de-DE')).toBe('1.234.567,5');
    expect(type('1234.56', 'en-US')).toBe('1,234.56');
  });
  it('自己打的分隔符不改，简写不受影响', () => {
    expect(type('1,5b', 'en-US')).toBe('1,5b');
    expect(type('1.5b', 'de-DE')).toBe('1.5b');
    expect(type('1,500,000', 'en-US')).toBe('1,500,000');
  });
  it('在中间插入和删除时，光标留在原来的数字后面', () => {
    expect(regroup('1,2934', 4, '1,234', 'en-US')).toEqual({ text: '12,934', caret: 4 });
    expect(regroup('1,24', 3, '1,234', 'en-US')).toEqual({ text: '124', caret: 2 });
  });
});
