import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getBlueprint, getBlueprintByProduct } from '@/core/sde/industry';
import type { SdeBlueprint } from '@/core/sde/types';
import { findLooks } from '../looks';

vi.mock('@/core/sde/industry', () => ({
  getBlueprint: vi.fn(),
  getBlueprintByProduct: vi.fn(),
}));

/** 裂谷级 587 ← 裂谷级蓝图 691；反应公式 46166 只有反应 */
const TABLE: Record<number, unknown> = {
  691: { activities: { manufacturing: { products: [{ typeID: 587, quantity: 1 }] } } },
  46166: { activities: { reaction: { products: [{ typeID: 16663, quantity: 200 }] } } },
};

beforeEach(() => {
  vi.mocked(getBlueprint).mockImplementation(async (id) => TABLE[id] as SdeBlueprint | undefined);
  vi.mocked(getBlueprintByProduct).mockImplementation(async (id, activity) =>
    id === 587 ? [{ blueprintTypeID: 691, activity }] : [],
  );
});

describe('一个物品能换成哪几种图标', () => {
  const yes = async () => true;

  it('选产物或选它的蓝图，结果一样', async () => {
    const looks = { product: 587, bpo: 691, bpc: 691 };
    expect(await findLooks(587, yes)).toEqual(looks);
    expect(await findLooks(691, yes)).toEqual(looks);
  });

  it('图标服务没有拷贝图时不给拷贝', async () => {
    expect(await findLooks(691, async () => false)).toEqual({ product: 587, bpo: 691 });
  });

  it('反应公式和没有蓝图的物品没有可换的，也不去问图标服务', async () => {
    const ask = vi.fn(yes);
    expect(await findLooks(46166, ask)).toEqual({});
    expect(await findLooks(34, ask)).toEqual({});
    expect(ask).not.toHaveBeenCalled();
  });
});
