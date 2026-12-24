import { describe, expect, it } from 'vitest';
import type { SdeSearchRow, SdeTypeMaterial } from '@/core/sde';
import { formatAmount, refinedFrom, refineOutputs } from '../refinedFrom';

const row = (id: number, en: string, group: number, volume: number): [number, SdeSearchRow] => [
  id,
  [id, en, '', group, 0, {}, volume, 0] as unknown as SdeSearchRow,
];
const rows = new Map([
  row(1230, 'Veldspar', 462, 0.1),
  row(62516, 'Compressed Veldspar', 462, 0.001),
  row(28432, 'Batch Compressed Veldspar', 462, 0.15),
  row(1228, 'Scordite', 460, 0.15),
  row(90041, 'Prismaticite', 4915, 40),
  row(62397, 'Compressed Fullerite-C60', 4168, 0.1),
  row(90283, 'Unrefined Tritanium', 4932, 40),
  row(587, 'Rifter', 25, 27289),
]);
const makes = (typeID: number, quantity: number): SdeTypeMaterial => ({
  typeID,
  materials: [{ materialTypeID: 34, quantity }],
});
const range = (materialTypeID: number) => ({ materialTypeID, quantityMin: 10, quantityMax: 20 });

const run = (records: SdeTypeMaterial[], typeID = 34) =>
  refinedFrom({
    typeID,
    records,
    rows,
    kindOf: (group) => (group === 462 || group === 460 ? 'ore' : undefined),
    compressed: new Map([[1230, 62516]]),
    portions: [1230, 100, 62516, 100, 1228, 100, 90041, 100],
  });

describe('refinedFrom', () => {
  it('原矿和压缩矿合成一行，按每 m³ 得到多少排序，不列批量压缩矿和未发布物品', () => {
    const { ores, others, items } = run([
      makes(1228, 150),
      makes(62516, 400),
      makes(1230, 400),
      makes(28432, 400),
      makes(999, 1),
    ]);
    expect(ores).toHaveLength(1);
    expect(ores[0]!.rows.map((r) => [r.typeID, r.compressedID, r.portion, r.quantity])).toEqual([
      [1230, 62516, 100, 400],
      [1228, undefined, 100, 150],
    ]);
    expect(ores[0]!.rows[0]!.perM3).toBeCloseTo(40);
    expect([others, items]).toEqual([[], []]);
  });

  it('随机产物给出范围；多选一的标出来', () => {
    const { ores, others } = run([
      { typeID: 90041, materials: [], randomizedMaterials: [range(34), range(35)] },
      { typeID: 90283, materials: [], randomizedMaterials: [range(34)] },
    ]);
    expect(ores[0]!.rows[0]).toMatchObject({ typeID: 90041, quantity: 10, quantityMax: 20, oneOfMany: true });
    expect(others.map((s) => s.key)).toEqual(['material']);
  });

  it('气云解压和装备舰船各自单列；没有来源时全空', () => {
    const { ores, others, items } = run([makes(62397, 1), makes(587, 32000)]);
    expect(ores).toEqual([]);
    expect(others.map((s) => s.key)).toEqual(['gas']);
    expect(items[0]!.entries[0]).toMatchObject({ typeID: 587, portion: 1, quantity: 32000 });
    expect(run([makes(587, 1)], 35)).toEqual({ ores: [], others: [], items: [] });
  });

  it('精炼产出：固定的和随机的都列出来，没有记录时为空', () => {
    expect(refineOutputs(makes(1230, 400))).toEqual({ outputs: [{ typeID: 34, quantity: 400 }], oneOfMany: false });
    expect(refineOutputs({ typeID: 90041, materials: [], randomizedMaterials: [range(34), range(35)] })).toEqual({
      outputs: [
        { typeID: 34, quantity: 10, quantityMax: 20 },
        { typeID: 35, quantity: 10, quantityMax: 20 },
      ],
      oneOfMany: true,
    });
    expect(refineOutputs(undefined).outputs).toEqual([]);
  });

  it('数量按语言分组，范围用短横连接', () => {
    expect(formatAmount({ quantity: 1234 }, 'en')).toBe('1,234');
    expect(formatAmount({ quantity: 1000, quantityMax: 2000 }, 'en')).toBe('1,000–2,000');
  });
});
