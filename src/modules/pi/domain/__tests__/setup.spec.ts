import { describe, expect, it } from 'vitest';
import { DEFAULT_PI_SETUP, parseSetup } from '@/shared/planetary/setup';

describe('PI 配置解析', () => {
  it('空值回到默认', () => {
    expect(parseSetup(undefined)).toEqual(DEFAULT_PI_SETUP);
    expect(parseSetup('garbage')).toEqual(DEFAULT_PI_SETUP);
  });
  it('坏值被修正', () => {
    const s = parseSetup({ tab: 'x', taxPercent: 500, headsPerEcu: 99, modes: { 1: 'buy', 2: 'bad' }, planetCounts: { gas: 3, ice: -1 } });
    expect(s.tab).toBe('recipe');
    expect(s.taxPercent).toBe(100);
    expect(s.headsPerEcu).toBe(10);
    expect(s.modes).toEqual({ 1: 'buy' });
    expect(s.planetCounts.gas).toBe(3);
    expect(s.planetCounts.ice).toBe(0);
  });
});
