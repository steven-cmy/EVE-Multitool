/**
 * 物品详情页标签的“是否有内容”标记（public/sde/type-flags.json 的计算部分）。
 *
 * 详情页要在不下载蓝图整表、关系索引的前提下决定显示哪些标签，所以构建时把结果算成几个 typeID 列表。
 * 判断规则必须和前端 src/modules/items/domain/usage.ts 一致（有测试对照）。
 *
 * 输入：
 *  - skillUsers   skillID → [typeID, level, ...]
 *  - chargeUse    [武器 typeID, 弹药尺寸, ...可用弹药组]
 *  - charges      [弹药 typeID, groupID, 弹药尺寸]
 *  - fittingRows  装配索引行 [typeID, categoryID, groupID, meta, market, slot, cpu, power, cal, shipTypes, shipGroups, ...]
 *  - materialIDs  蓝图（制造 / 反应 / 发明）里出现过的材料 typeID
 *  - manufacturing / reaction  有对应蓝图活动的产物 typeID
 *  - refinesInto  自己能精炼出东西的已发布物品 typeID
 *  - npcTraded    在 NPC 军团买卖清单里的 typeID：NPC 卖单只会出现在这些物品上
 *  - missionReward  有任务拿它当奖励的 typeID
 *  - dungeonDrop  wiki 写了有副本掉它的 typeID
 *  - refinedFrom  能由别的已发布物品精炼得到的 typeID（见 createRefiningCollector）
 */
const SHIP_CATEGORY_ID = 6;

const asList = (value) => (Array.isArray(value) ? value : value ? [value] : []);

const chargeMatches = (weaponSize, weaponGroups, charge) =>
  weaponGroups.includes(charge[1]) && (weaponSize === 0 || weaponSize === charge[2]);

export function computeTypeFlags({
  skillUsers,
  chargeUse,
  charges,
  fittingRows,
  materialIDs,
  manufacturing,
  reaction,
  refinedFrom,
  refinesInto,
  npcTraded,
  missionReward,
  dungeonDrop,
}) {
  const usedBy = new Set(materialIDs);
  const usedWith = new Set();

  for (const [skillID, flat] of Object.entries(skillUsers)) {
    if (flat.length > 0) {
      usedBy.add(Number(skillID));
    }
  }

  for (const weapon of chargeUse) {
    const groups = weapon.slice(2);
    let any = false;
    for (const charge of charges) {
      if (chargeMatches(weapon[1], groups, charge)) {
        any = true;
        usedBy.add(charge[0]);
      }
    }
    if (any) {
      usedWith.add(weapon[0]);
    }
  }

  const ships = fittingRows.filter((row) => row[1] === SHIP_CATEGORY_ID);
  for (const row of fittingRows) {
    if (row[1] === SHIP_CATEGORY_ID) {
      continue;
    }
    const types = asList(row[9]);
    const groups = asList(row[10]);
    if (types.length === 0 && groups.length === 0) {
      continue;
    }
    for (const ship of ships) {
      if (types.includes(ship[0]) || groups.includes(ship[2])) {
        usedBy.add(row[0]);
        usedWith.add(ship[0]);
      }
    }
  }

  const sorted = (set) => [...set].sort((a, b) => a - b);
  return {
    manufacturing: sorted(new Set(manufacturing)),
    reaction: sorted(new Set(reaction)),
    usedBy: sorted(usedBy),
    usedWith: sorted(usedWith),
    refinedFrom: sorted(new Set(refinedFrom)),
    refinesInto: sorted(new Set(refinesInto)),
    npcTraded: sorted(new Set(npcTraded)),
    missionReward: sorted(new Set(missionReward)),
    dungeonDrop: sorted(new Set(dungeonDrop)),
  };
}

/** 旧的“批量压缩矿”已淘汰，不算来源；和前端 src/shared/refining/catalog.ts 的 isBatchCompressedName 一致 */
const BATCH_COMPRESSED_PATTERN = /^batch compressed /i;

/** 收集精炼关系：先逐个 addType（只传已发布物品），再逐行 addMaterials（typeMaterials.jsonl） */
export function createRefiningCollector() {
  /** @type {Map<number, number>} typeID → 每份个数 */
  const sources = new Map();
  const materialIDs = new Set();
  /** @type {number[]} */
  const sourceIDs = [];
  /** @type {[number, number][]} */
  const portions = [];
  return {
    addType(typeID, englishName, portionSize) {
      if (!BATCH_COMPRESSED_PATTERN.test(englishName ?? '')) {
        sources.set(typeID, portionSize > 0 ? portionSize : 1);
      }
    },
    addMaterials(record) {
      const portion = sources.get(record.typeID);
      const materials = [...(record.materials ?? []), ...(record.randomizedMaterials ?? [])];
      if (portion === undefined || materials.length === 0) {
        return;
      }
      sourceIDs.push(record.typeID);
      for (const material of materials) {
        materialIDs.add(material.materialTypeID);
      }
      if (portion !== 1) {
        portions.push([record.typeID, portion]);
      }
    },
    /** portions 摊平成 [typeID, 每份个数, …]，只列每份不是 1 个的 */
    finish: () => ({ materialIDs, sourceIDs, portions: portions.sort((a, b) => a[0] - b[0]).flat() }),
  };
}
