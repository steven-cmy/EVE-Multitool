import { describe, expect, it } from 'vitest';
import { regionalDelta } from '../regional';

const average = (value: number) => ({ average: value, volume: 1, date: '2026-12-13' });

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
