/**
 * 生成 public/sde/type-variations.json：同一变种家族的物品、元组名称，以及蓝图有没有原版和拷贝的依据。
 * 物品详情页的“衍生型”“对比”标签和按元组分组的列表用。全部来自 SDE，不推测：
 *
 * - 家族：types 的 variationParentTypeID。
 * - 元组：types 的 metaGroupID；没写时按 techLevel（1、2、3）对应到 T1、T2、T3。
 * - 蓝图原版：在 NPC 军团的买卖清单里（npcCorporations 的 corporationTrades），并且能上市场。
 *   只看有没有市场分组不行，三神裔武器、T2 舰船等蓝图也有分组，但 NPC 不卖。
 * - 蓝图拷贝：蓝图能拷贝（有 copying 活动），或者是发明的产物。
 */

/** NPC 出售原版 */
export const BLUEPRINT_SOLD = 1;
/** 原版可以拷贝 */
export const BLUEPRINT_COPYABLE = 2;
/** 能发明出来，得到的是拷贝 */
export const BLUEPRINT_INVENTED = 4;

/** techLevel → metaGroupID */
const TECH_META_GROUP = { 1: 1, 2: 2, 3: 14 };

export function createVariationsCollector() {
  /** typeID → [元组, 是否已发布, 是否能上市场] */
  const types = new Map();
  /** 家族根 typeID → 成员（不含根） */
  const members = new Map();
  /** 没写 metaGroupID、按 techLevel 对应的已发布物品，摊平成 [typeID, 元组, …] */
  const techGroups = [];
  const metaGroups = [];
  const traded = new Set();
  const invented = new Set();
  const recipes = [];

  return {
    addType(record) {
      const fromTech = record.metaGroupID ? undefined : TECH_META_GROUP[record.techLevel];
      const published = record.published === true;
      types.set(record.typeID, [record.metaGroupID || fromTech || 0, published ? 1 : 0, record.marketGroupID > 0]);
      if (fromTech && published) techGroups.push([record.typeID, fromTech]);
      const parent = record.variationParentTypeID;
      if (parent > 0 && parent !== record.typeID) {
        const list = members.get(parent);
        if (list) list.push(record.typeID);
        else members.set(parent, [record.typeID]);
      }
    },
    addMetaGroup(record) {
      metaGroups.push([record.metaGroupID, record.name ?? {}]);
    },
    addCorporation(record) {
      for (const trade of record.corporationTrades ?? []) traded.add(trade.typeID);
    },
    /** NPC 军团买卖清单里的物品；只说明 NPC 做这样东西的买卖，现在有没有卖要看市场 */
    traded: () => [...traded],
    addBlueprint(record) {
      const activities = record.activities ?? {};
      for (const product of activities.invention?.products ?? []) invented.add(product.typeID);
      const product = (activities.manufacturing ?? activities.reaction)?.products?.[0]?.typeID;
      if (product) recipes.push([record.blueprintTypeID, product, activities.copying ? BLUEPRINT_COPYABLE : 0]);
    },
    finish() {
      const byId = (a, b) => a[0] - b[0];
      return {
        metaGroups: metaGroups.sort(byId),
        techGroups: techGroups.sort(byId).flat(),
        /** 每个家族摊平成 [typeID, 元组, 是否已发布, …]，按 typeID 排序 */
        families: [...members]
          .map(([root, ids]) => [root, ...ids].filter((id) => types.has(id)).sort((a, b) => a - b))
          .filter((ids) => ids.length > 1)
          .sort(byId)
          .map((ids) => ids.flatMap((id) => [id, types.get(id)[0], types.get(id)[1]])),
        /** [蓝图 typeID, 产物 typeID, 依据（上面三个常量相加）, 是否已发布] */
        blueprints: recipes
          .filter(([id]) => types.has(id))
          .map(([id, product, flags]) => {
            const [, published, onMarket] = types.get(id);
            const sold = onMarket && traded.has(id) ? BLUEPRINT_SOLD : 0;
            return [id, product, flags | sold | (invented.has(id) ? BLUEPRINT_INVENTED : 0), published];
          })
          .sort(byId),
      };
    },
  };
}
