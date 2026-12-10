import { describe, expect, it, vi } from 'vitest';
import { loadSideEffects } from '../boosters';

vi.mock('@/core/sde', () => ({
  getTypeDogma: async () => ({ dogmaEffects: [{ effectID: 2737 }, { effectID: 4951 }] }),
  getDogmaEffect: async (effectID: number) =>
    effectID === 2737
      ? { effectID, fittingUsageChanceAttributeID: 1089, displayName: { en: 'Penalty' } }
      : { effectID },
}));

describe('loadSideEffects', () => {
  it('只列出带出现几率的副作用，不含正面效果', async () => {
    expect(await loadSideEffects(10156)).toEqual([{ effectID: 2737, name: { en: 'Penalty' } }]);
  });
});
