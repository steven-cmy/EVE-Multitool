import { describe, expect, it } from 'vitest';
import type { SdeBlueprint } from '@/core/sde/types';
import { recipeOf, recipesByProduct } from '../recipes';

const bp = (id: number, product: number, activity: 'reaction' | 'manufacturing' = 'reaction'): SdeBlueprint => ({
  blueprintTypeID: id,
  maxProductionLimit: 1000,
  activities: { [activity]: { time: 10800, materials: [{ typeID: 40, quantity: 80 }], products: [{ typeID: product, quantity: 100 }] } },
});

describe('recipeOf / recipesByProduct', () => {
  const groupOf = (id: number) => (id === 46165 ? 1889 : id === 46210 ? 1888 : undefined);

  it('反应活动转成配方，类型按蓝图组映射', () => {
    expect(recipeOf(bp(46165, 30311), groupOf)).toMatchObject({ productTypeID: 30311, outputQuantity: 100, baseTimeSeconds: 10800, kind: 'hybrid' });
    expect(recipeOf(bp(46210, 1), groupOf)?.kind).toBe('composite');
    expect(recipeOf(bp(5, 2), groupOf)?.kind).toBeUndefined();
    expect(recipeOf(bp(46165, 30311), groupOf, 'biochemical')?.kind).toBe('biochemical');
  });

  it('制造蓝图不是配方；同一产物取最小蓝图 ID', () => {
    expect(recipeOf(bp(1, 2, 'manufacturing'), groupOf)).toBeUndefined();
    const map = recipesByProduct([bp(9, 30311), bp(3, 30311), bp(4, 8, 'manufacturing')], groupOf);
    expect([...map.keys()]).toEqual([30311]);
    expect(map.get(30311)?.blueprintTypeID).toBe(3);
  });
});
