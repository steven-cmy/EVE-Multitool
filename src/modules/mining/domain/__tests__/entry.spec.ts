import { describe, expect, it } from 'vitest';
import { isPiCategory, piEntryLocation } from '@/modules/pi/domain/entry';
import { miningEntryKind, miningEntryLocation } from '../entry';

describe('详情页入口判断', () => {
  it('矿石、冰、月矿、气云各落在对应页签，其他物品没有入口', () => {
    expect(miningEntryKind(25, 462)).toBe('ore');
    expect(miningEntryKind(25, 465)).toBe('ice');
    expect(miningEntryKind(25, 1884)).toBe('moon');
    expect(miningEntryKind(2, 711)).toBe('gas');
    expect(miningEntryKind(6, 25)).toBeUndefined();
  });
  it('链接带上页签和物品', () => {
    expect(miningEntryLocation('ice', 16262)).toEqual({ name: 'mining', query: { mode: 'ice', type: '16262' } });
  });
  it('PI：只有行星资源 / 商品分类，P0 不预选产物', () => {
    expect(isPiCategory(42) && isPiCategory(43)).toBe(true);
    expect(isPiCategory(6)).toBe(false);
    expect(isPiCategory(undefined)).toBe(false);
    expect(piEntryLocation(2393, 1)).toEqual({ name: 'pi', query: { target: '2393' } });
    expect(piEntryLocation(2073, 0)).toEqual({ name: 'pi' });
  });
});
