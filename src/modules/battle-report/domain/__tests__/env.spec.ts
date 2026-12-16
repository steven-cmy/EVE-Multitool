import { describe, expect, it } from 'vitest';
import { isResidentialWormhole, residentialFallback } from '../env';

describe('isResidentialWormhole', () => {
  const record = (extra = {}) => async () => ({ regionID: 11_000_001, name: { en: 'J123456' }, ...extra });

  it('SDE 记录带 disallowedAnchorCategories: [65] → 不可驻地', async () => {
    expect(
      await isResidentialWormhole(31_000_005, record({ disallowedAnchorCategories: [65] })),
    ).toBe(false);
  });

  it('普通虫洞记录 → 可驻地', async () => {
    expect(await isResidentialWormhole(31_001_861, record())).toBe(true);
  });

  it('k 空间 → 不可驻地，也不取记录', async () => {
    let called = false;
    const result = await isResidentialWormhole(30_000_142, async () => {
      called = true;
      return undefined;
    });
    expect(result).toBe(false);
    expect(called).toBe(false);
  });

  it('取记录失败时按星域 11000031/2/3 和 J0 名字退回', async () => {
    const failing = async () => {
      throw new Error('offline');
    };
    const fallback = (info: object) => async () => info;
    for (const regionID of [11_000_031, 11_000_032, 11_000_033]) {
      expect(await isResidentialWormhole(31_002_000, failing, fallback({ regionID }))).toBe(false);
    }
    expect(await isResidentialWormhole(31_001_348, failing, fallback({ name: 'J001348' }))).toBe(
      false,
    );
    expect(await isResidentialWormhole(31_001_861, failing, fallback({ name: 'J105433' }))).toBe(
      true,
    );
    expect(await isResidentialWormhole(31_001_861, failing)).toBe(true);
  });

  it('residentialFallback 直接判断', () => {
    expect(residentialFallback(31_000_005, { regionID: 11_000_033 })).toBe(false);
    expect(residentialFallback(31_000_005, { name: { en: 'J105433' } })).toBe(true);
    expect(residentialFallback(30_000_142, { name: 'Jita' })).toBe(false);
  });
});
