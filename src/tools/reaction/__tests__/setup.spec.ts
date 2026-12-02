import { describe, expect, it } from 'vitest';
import { DEFAULT_REACTION_SETUP, parseReactionSetup } from '../setup';

describe('parseReactionSetup', () => {
  it('空值给默认值', () => {
    expect(parseReactionSetup(undefined)).toEqual(DEFAULT_REACTION_SETUP);
  });

  it('改装件去重、过滤非反应改装件、最多 3 个', () => {
    expect(parseReactionSetup({ rigs: [46490, 46490, 12345, 46488, 46496, 46484] }).rigs).toEqual([46490, 46488, 46496]);
  });

  it('非法建筑与数值回退，税率夹在 0～100', () => {
    const parsed = parseReactionSetup({ structure: 'raitaru', taxPercent: 250, salesTaxPercent: 'x', brokerPercent: -1 });
    expect(parsed.structure).toBe('athanor');
    expect(parsed.taxPercent).toBe(100);
    expect(parsed.salesTaxPercent).toBe(7.5);
    expect(parsed.brokerPercent).toBe(0);
  });
});
