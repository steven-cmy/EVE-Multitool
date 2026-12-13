import type { Fit } from '@eveshipfit/dogma-engine';
import { describe, expect, it } from 'vitest';
import { buildPriceItems } from '../priceItems';

const fit = {
  ship: { type_id: 1 },
  items: [
    { type_id: 10, slot: { type: 'high', index: 0 }, charge: { type_id: 20 } },
    { type_id: 10, slot: { type: 'high', index: 1 }, charge: { type_id: 20 } },
    { type_id: 11, slot: { type: 'high', index: 2 }, charge: { type_id: 21 } },
    { type_id: 12, slot: { type: 'low', index: 0 } },
  ],
} as unknown as Fit;

describe('配装估价清单', () => {
  it('弹药按装满发数计价，同种累加', () => {
    const volumes = new Map([
      [10, { capacity: 6 }],
      [20, { volume: 0.7 }],
      [11, { capacity: 1 }],
      [21, { volume: 2 }],
    ]);
    expect(buildPriceItems(fit, true, volumes)).toEqual([
      { typeID: 1, quantity: 1 },
      { typeID: 10, quantity: 2 },
      { typeID: 20, quantity: 16 },
      { typeID: 11, quantity: 1 },
      // 容量装不下一发：按 1 发
      { typeID: 21, quantity: 1 },
      { typeID: 12, quantity: 1 },
    ]);
  });

  it('容量体积数据还没查到时按 1 发，没有船体时不计船体', () => {
    expect(buildPriceItems(fit, false, new Map()).find((row) => row.typeID === 20)).toEqual({
      typeID: 20,
      quantity: 2,
    });
    expect(buildPriceItems(fit, false, new Map()).some((row) => row.typeID === 1)).toBe(false);
  });
});
