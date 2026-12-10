import { describe, expect, it } from 'vitest';
import { buildVariantFamilies, variantsOf, type FittingIndexRow } from '../fittingIndex';

/** 取自真实 SDE：小型护盾扩展器家族（根 377）、Rifter 家族（根 587）、单独的物品 */
const row = (typeID: number, group: number, family: number | undefined): FittingIndexRow => {
  const r: FittingIndexRow = [typeID, 7, group, 1, 0, 0, 0, 0, 0, 0, 0, 0, family];
  return r;
};
const rows: FittingIndexRow[] = [
  row(377, 38, 377),
  row(380, 38, 377),
  row(8427, 38, 377),
  row(587, 25, 587),
  row(11371, 25, 587),
  row(11400, 25, 587),
  row(588, 25, 588), // 同组但无变体关系的舰船
  row(2046, 60, 2046),
  row(999, 60, undefined), // 旧索引没有家族列
];
const families = buildVariantFamilies(rows);

describe('variantsOf', () => {
  it('装备：T1、T2 等同一家族互为变体，从任一成员查结果相同', () => {
    expect(variantsOf(families, 380)).toEqual([377, 380, 8427]);
    expect(variantsOf(families, 377)).toEqual([377, 380, 8427]);
  });

  it('舰船：只有 SDE 明确的变体，不会带上同组的其他船', () => {
    expect(variantsOf(families, 587)).toEqual([587, 11371, 11400]);
    expect(variantsOf(families, 11371)).toEqual([587, 11371, 11400]);
    expect(variantsOf(families, 588)).toEqual([]);
  });

  it('只有自己、不在索引里、或索引没有家族列时返回空数组（不显示对比标签）', () => {
    expect(variantsOf(families, 2046)).toEqual([]);
    expect(variantsOf(families, 34)).toEqual([]);
    expect(variantsOf(families, 999)).toEqual([]);
  });
});
