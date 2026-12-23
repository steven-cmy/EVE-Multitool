import { describe, expect, it } from 'vitest';
import { isFavorable, regionalDelta } from '../regional';

const average = (value: number) => ({ average: value, volume: 1, date: '2026-12-13' });

describe('isFavorable', () => {
  it('买单价高、卖单价低是好，反过来是差', () => {
    const up = { direction: 'up' as const, percent: 1 };
    const down = { direction: 'down' as const, percent: 1 };
    expect(isFavorable('buy', up)).toBe(true);
    expect(isFavorable('buy', down)).toBe(false);
    expect(isFavorable('sell', up)).toBe(false);
    expect(isFavorable('sell', down)).toBe(true);
  });
});

describe('regionalDelta', () => {
  it('高于均价是 up，低于是 down，百分比按均价算', () => {
    expect(regionalDelta(12.5, average(10))).toEqual({ direction: 'up', percent: 25 });
    const down = regionalDelta(7.5, average(10));
    expect(down?.direction).toBe('down');
    expect(down?.percent).toBeCloseTo(25, 10);
  });

  it('相等、没有均价、没有成交价时没有箭头', () => {
    expect(regionalDelta(10, average(10))).toBeUndefined();
    expect(regionalDelta(10, null)).toBeUndefined();
    expect(regionalDelta(10, undefined)).toBeUndefined();
    expect(regionalDelta(0, average(10))).toBeUndefined();
    expect(regionalDelta(10, average(0))).toBeUndefined();
  });
});
