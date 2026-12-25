import { describe, expect, it } from 'vitest';
import type { ReprocessItem } from '@/shared/refining/data';
import { computeInventory, mergeInventoryLines } from '../inventory';
import { computeScrapYield, computeYield, type ReprocessParams } from '@/shared/refining/yield';

const npc: ReprocessParams = {
  facility: 'npc',
  stationEfficiency: 0.5,
  rig: 'none',
  security: 'high',
  reprocessing: 5,
  efficiency: 5,
  oreProcessing: 5,
  implant: 0,
};

const makeItem = (
  typeID: number,
  kind: ReprocessItem['kind'],
  portionSize: number,
  materials: ReprocessItem['materials'],
): ReprocessItem => ({
  typeID,
  type: { typeID } as ReprocessItem['type'],
  kind,
  compressed: false,
  portionSize,
  volume: 1,
  materials,
  skillID: kind === 'scrap' ? 12196 : 1,
});

const PLAGIOCLASE = 18;
const VELDSPAR = 1230;
const MODULE = 9999;
const items = new Map<number, ReprocessItem | undefined>([
  [PLAGIOCLASE, makeItem(PLAGIOCLASE, 'ore', 100, [
    { materialTypeID: 34, quantity: 175 },
    { materialTypeID: 36, quantity: 70 },
  ])],
  [VELDSPAR, makeItem(VELDSPAR, 'ore', 100, [{ materialTypeID: 34, quantity: 400 }])],
  [MODULE, makeItem(MODULE, 'scrap', 1, [{ materialTypeID: 34, quantity: 100 }])],
  [777, undefined],
]);

const prices = new Map([
  [PLAGIOCLASE, 10],
  [VELDSPAR, 20],
  [MODULE, 1000],
  [34, 5],
  [36, 10],
]);
const priceOf = (typeID: number) => prices.get(typeID) ?? 0;
const yieldOf = (item: ReprocessItem) =>
  item.kind === 'scrap'
    ? computeScrapYield({ facility: 'npc', stationEfficiency: 0.5, scrapmetal: 5 })
    : computeYield(npc);
const base = { items, yieldOf, priceOf, tax: 0.05 };

describe('computeInventory', () => {
  it('1200 份斜长岩按整批取整', () => {
    const result = computeInventory([{ typeID: PLAGIOCLASE, quantity: 120000 }], base);
    expect(result.rows[0]!.portions).toBe(1200);
    expect(result.rows[0]!.leftover).toBe(0);
    expect(result.outputs).toEqual([
      { typeID: 34, quantity: 146107, unitPrice: 5, value: 146107 * 5 },
      { typeID: 36, quantity: 58443, unitPrice: 10, value: 58443 * 10 },
    ]);
    expect(result.refinedValue).toBeCloseTo((146107 * 5 + 58443 * 10) * 0.95, 4);
    expect(result.directValue).toBe(120000 * 10);
  });

  it('不足一份的剩余不精炼，也不算进直接卖出', () => {
    const result = computeInventory([{ typeID: PLAGIOCLASE, quantity: 250 }], base);
    expect(result.rows[0]).toMatchObject({ portions: 2, leftover: 50 });
    expect(result.directValue).toBe(200 * 10);
  });

  it('不满一份时没有产出', () => {
    const result = computeInventory([{ typeID: PLAGIOCLASE, quantity: 99 }], base);
    expect(result.rows[0]).toMatchObject({ portions: 0, leftover: 99 });
    expect(result.outputs).toEqual([]);
    expect(result.refinedValue).toBe(0);
  });

  it('多行合并：同一物品的数量先相加再拆份，产出按材料合并', () => {
    const result = computeInventory(
      [
        { typeID: PLAGIOCLASE, quantity: 60 },
        { typeID: PLAGIOCLASE, quantity: 60 },
        { typeID: VELDSPAR, quantity: 100 },
      ],
      base,
    );
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({ quantity: 120, portions: 1, leftover: 20 });
    const trit = result.outputs.find((line) => line.typeID === 34)!;
    const y = computeYield(npc);
    expect(trit.quantity).toBe(Math.floor(175 * y + 1e-9) + Math.floor(400 * y + 1e-9));
  });

  it('残骸按 Scrapmetal 产率（55%）', () => {
    const result = computeInventory([{ typeID: MODULE, quantity: 10 }], base);
    expect(result.rows[0]!.yieldRatio).toBeCloseTo(0.55, 6);
    expect(result.outputs[0]).toMatchObject({ typeID: 34, quantity: 550 });
  });

  it('没有材料的行列为不可精炼，且不影响合计', () => {
    const result = computeInventory(
      [
        { typeID: 777, quantity: 5 },
        { typeID: VELDSPAR, quantity: 100 },
      ],
      base,
    );
    expect(result.unrefinable).toEqual([777]);
    expect(result.rows.find((row) => row.typeID === 777)).toMatchObject({ item: undefined, portions: 0 });
    expect(result.outputs).toHaveLength(1);
  });

  it('缺价的材料与输入被列出，且按 0 计价', () => {
    const result = computeInventory([{ typeID: VELDSPAR, quantity: 100 }], {
      ...base,
      priceOf: (typeID) => (typeID === 34 ? 0 : priceOf(typeID)),
    });
    expect(result.missingPrices).toEqual([34]);
    expect(result.refinedValue).toBe(0);
  });
});

describe('mergeInventoryLines', () => {
  it('忽略非正数量', () => {
    expect(mergeInventoryLines([{ typeID: 1, quantity: -3 }, { typeID: 1, quantity: 4 }])).toEqual([
      { typeID: 1, quantity: 4 },
    ]);
  });
});
