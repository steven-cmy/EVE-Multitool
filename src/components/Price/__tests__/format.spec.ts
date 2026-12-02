import { describe, expect, it } from 'vitest';
import { formatCompactPrice, formatPrice, formatQuantity, priceParts } from '../format';

const LOCALES = ['en-US', 'zh-CN', 'de-DE', 'es-ES', 'fr-FR', 'ja-JP', 'ko-KR', 'ru-RU'];

/** 把任意空白类分隔符（窄空格、不换行空格）归一，便于比较 */
const norm = (text: string) => text.replace(/[  ]/g, ' ');

describe('formatPrice', () => {
  it('uses each locale grouping and decimal separator with two decimals', () => {
    expect(formatPrice(1234567.891, 'en-US')).toBe('1,234,567.89');
    expect(formatPrice(1234567.891, 'zh-CN')).toBe('1,234,567.89');
    expect(formatPrice(1234567.891, 'ja-JP')).toBe('1,234,567.89');
    expect(formatPrice(1234567.891, 'ko-KR')).toBe('1,234,567.89');
    expect(formatPrice(1234567.891, 'de-DE')).toBe('1.234.567,89');
    expect(formatPrice(1234567.891, 'es-ES')).toBe('1.234.567,89');
    expect(norm(formatPrice(1234567.891, 'fr-FR'))).toBe('1 234 567,89');
    expect(norm(formatPrice(1234567.891, 'ru-RU'))).toBe('1 234 567,89');
  });

  it('groups four-digit numbers in every language (Spanish skips it by default)', () => {
    expect(formatPrice(1234.5, 'es-ES')).toBe('1.234,50');
    for (const locale of LOCALES) {
      expect(priceParts(1234.5, locale).some((part) => part.type === 'group')).toBe(true);
    }
  });

  it('always shows exactly two decimals', () => {
    expect(formatPrice(5, 'en-US')).toBe('5.00');
    expect(formatPrice(0, 'en-US')).toBe('0.00');
    expect(formatPrice(0.005, 'en-US')).toBe('0.01');
    expect(formatPrice(0.004, 'en-US')).toBe('0.00');
  });

  it('keeps a leading minus for negatives', () => {
    expect(formatPrice(-1234.5, 'en-US')).toBe('-1,234.50');
    expect(formatPrice(-1234.5, 'de-DE')).toBe('-1.234,50');
  });

  it('shows a dash for empty and non-finite values', () => {
    for (const value of [undefined, null, NaN, Infinity, -Infinity]) {
      expect(formatPrice(value, 'en-US')).toBe('—');
    }
  });

  it('handles very large and very small amounts', () => {
    expect(formatPrice(9_876_543_210_123.456, 'en-US')).toBe('9,876,543,210,123.46');
    expect(formatPrice(0.01, 'en-US')).toBe('0.01');
    expect(formatPrice(1e-9, 'en-US')).toBe('0.00');
  });
});

describe('priceParts', () => {
  it('without the group parts the digits form a plain number', () => {
    const plain = (value: number, locale: string) =>
      priceParts(value, locale)
        .filter((part) => part.type !== 'group')
        .map((part) => part.value)
        .join('');
    expect(plain(1234567.89, 'en-US')).toBe('1234567.89');
    expect(plain(1234567.89, 'de-DE')).toBe('1234567,89');
    expect(plain(-1234.5, 'en-US')).toBe('-1234.50');
  });
});

describe('formatCompactPrice (unchanged fitting behaviour)', () => {
  it('uses B, M, K and plain integers', () => {
    expect(formatCompactPrice(1_234_000_000)).toBe('1.23B');
    expect(formatCompactPrice(3_080_000)).toBe('3.08M');
    expect(formatCompactPrice(22_000)).toBe('22.0K');
    expect(formatCompactPrice(999.4)).toBe('999');
    expect(formatCompactPrice(undefined)).toBe('—');
  });
});

describe('formatQuantity', () => {
  it('groups counts per language', () => {
    expect(formatQuantity(12345, 'de-DE')).toBe('12.345');
    expect(formatQuantity(1234.567, 'en-US', 2)).toBe('1,234.57');
    expect(formatQuantity(NaN, 'en-US')).toBe('—');
  });
});
