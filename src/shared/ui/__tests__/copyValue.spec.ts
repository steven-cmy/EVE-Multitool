// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { rawNumberText } from '../copyValue';

describe('点击复制的数值', () => {
  it('不带千分位和单位，保留实际的小数', () => {
    expect(rawNumberText(1234567.89)).toBe('1234567.89');
    expect(rawNumberText(0)).toBe('0');
    expect(rawNumberText(-42.5)).toBe('-42.5');
    expect(rawNumberText(1_000_000_000_000)).toBe('1000000000000');
  });

  it('去掉浮点误差', () => {
    expect(rawNumberText(0.1 * 3)).toBe('0.3');
    expect(rawNumberText(4.35 * 100)).toBe('435');
  });

  it('不写成指数形式', () => {
    expect(rawNumberText(1e-7)).toBe('0.0000001');
    expect(rawNumberText(1.5e21)).toBe('1500000000000000000000');
  });

  it('不是有限数字时没有可复制的值', () => {
    expect(rawNumberText(Number.NaN)).toBe('');
    expect(rawNumberText(Number.POSITIVE_INFINITY)).toBe('');
  });
});
