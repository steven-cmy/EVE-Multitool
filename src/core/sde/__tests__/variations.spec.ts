import { describe, expect, it } from 'vitest';
import { createVariationsCollector } from '../../../../scripts/typeVariations.mjs';
import { groupByMeta } from '../metaGroups';
import {
  BLUEPRINT_COPYABLE,
  BLUEPRINT_INVENTED,
  BLUEPRINT_SOLD,
  buildVariationIndex,
  variationsOf,
  type TypeVariationsFile,
} from '../variations';

/** 取自真实 SDE：Rifter 家族、小型护盾扩展器，和它们的蓝图；900 是假设的未发布衍生型 */
const collect = () => {
  const collector = createVariationsCollector();
  const type = (typeID: number, extra: object = {}) => collector.addType({ typeID, published: true, ...extra });
  type(587, { techLevel: 1 }); // 裂谷级没写 metaGroupID
  type(11371, { metaGroupID: 2, techLevel: 2, variationParentTypeID: 587 });
  type(17812, { metaGroupID: 4, variationParentTypeID: 587 });
  type(900, { published: false, metaGroupID: 4, variationParentTypeID: 587 });
  type(588);
  type(691, { marketGroupID: 1 });
  type(11372, { marketGroupID: 1 }); // T2 蓝图也有市场分组，但 NPC 不卖
  type(17813);
  type(901, { published: false });
  collector.addMetaGroup({ metaGroupID: 2, name: { en: 'Tech II' } });
  collector.addMetaGroup({ metaGroupID: 1, name: { en: 'Tech I' } });
  collector.addCorporation({ corporationTrades: [{ typeID: 691 }, { typeID: 17813 }] });
  const makes = (typeID: number) => ({ products: [{ typeID }] });
  collector.addBlueprint({
    blueprintTypeID: 691,
    activities: { copying: {}, manufacturing: makes(587), invention: makes(11372) },
  });
  collector.addBlueprint({ blueprintTypeID: 11372, activities: { copying: {}, manufacturing: makes(11371) } });
  collector.addBlueprint({ blueprintTypeID: 17813, activities: { manufacturing: makes(17812) } });
  collector.addBlueprint({ blueprintTypeID: 901, activities: { manufacturing: makes(900) } });
  return collector.finish();
};
const index = buildVariationIndex(collect() as unknown as TypeVariationsFile);
const ids = (typeID: number, unpublished = false) =>
  variationsOf(index, typeID, unpublished).map((entry) => entry.typeID);

describe('衍生型索引', () => {
  it('从任一成员查到同一家族；没有变种关系的返回空', () => {
    expect(ids(587)).toEqual([587, 11371, 17812]);
    expect(ids(11371)).toEqual([587, 11371, 17812]);
    expect(ids(588)).toEqual([]);
    expect(ids(34)).toEqual([]);
  });

  it('未发布的打开开关才列出，查看它自己时除外', () => {
    expect(ids(587, true)).toContain(900);
    expect(ids(900)).toEqual([587, 900, 11371, 17812]);
  });

  it('没写元组的按科技等级，也写进 techGroups 供列表分组', () => {
    expect(variationsOf(index, 587)[0]!.metaGroupID).toBe(1);
    expect(index.techGroups.get(587)).toBe(1);
    expect([...index.metaGroups.keys()]).toEqual([1, 2]);
  });

  it('蓝图列出产物各衍生型的蓝图，元组取产物的', () => {
    expect(variationsOf(index, 691).map((entry) => [entry.typeID, entry.metaGroupID])).toEqual([
      [691, 1],
      [11372, 2],
      [17813, 4],
    ]);
    expect(ids(691, true)).toContain(901);
  });

  it('原版要 NPC 出售并且能上市场；拷贝看能不能拷贝或发明', () => {
    expect(index.blueprints.get(691)!.flags).toBe(BLUEPRINT_SOLD | BLUEPRINT_COPYABLE);
    expect(index.blueprints.get(11372)!.flags).toBe(BLUEPRINT_COPYABLE | BLUEPRINT_INVENTED);
    expect(index.blueprints.get(17813)!.flags).toBe(0);
  });
});

describe('groupByMeta', () => {
  it('T1、T2、势力、官员依次排列，没写元组的在最后，组内顺序不变', () => {
    const sections = groupByMeta([5, 0, 4, 1, 2, 1], (meta) => meta);
    expect(sections.map((section) => section.metaGroupID)).toEqual([1, 2, 4, 5, 0]);
    expect(sections[0]!.entries).toEqual([1, 1]);
  });
});
