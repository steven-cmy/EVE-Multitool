import { describe, expect, it } from 'vitest';
import { compareOptions } from '../compare';

describe('compareOptions', () => {
  it('精炼更高时建议精炼', () => {
    expect(compareOptions(100, 120, false)).toBe('refine');
  });

  it('直接卖更高时建议直接卖', () => {
    expect(compareOptions(120, 100, false)).toBe('sell');
  });

  it('相等时为 tie', () => {
    expect(compareOptions(100, 100, false)).toBe('tie');
    expect(compareOptions(0, 0, false)).toBe('tie');
  });

  it('缺价时一律 unknown，即使数值能比较', () => {
    expect(compareOptions(100, 120, true)).toBe('unknown');
    expect(compareOptions(100, 100, true)).toBe('unknown');
  });

  it('负价照常比较', () => {
    expect(compareOptions(-5, -3, false)).toBe('refine');
    expect(compareOptions(-3, -5, false)).toBe('sell');
  });

  it('非有限数值为 unknown', () => {
    expect(compareOptions(Number.NaN, 1, false)).toBe('unknown');
    expect(compareOptions(1, Infinity, false)).toBe('unknown');
  });
});
