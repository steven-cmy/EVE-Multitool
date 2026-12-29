/** 哪件物品对应哪件残骸。客户端给每件物品直接写了残骸的编号，不按名字或种族猜。纯函数。 */

export const WRECK_GROUP = 186;
export const NPC_CATEGORY = 11;

/**
 * 只看有模型、并且已发布或者是 NPC 的物品；残骸自己也要有模型。
 * @param models 有模型的物品，见 `buildModels`
 * @param table 物品编号 → 残骸编号，见 scripts/clientMap.mjs；没读到时用 `previous`，上一份清单里的
 * @returns 物品编号 → 残骸编号
 */
export function wreckOf(models, types, groups, table, previous = {}) {
  const typeByID = new Map(types.map((row) => [row.typeID, row]));
  const npcGroups = new Set(
    groups.filter(({ categoryID }) => categoryID === NPC_CATEGORY).map(({ groupID }) => groupID),
  );
  const found = {};
  for (const typeID of models.keys()) {
    const type = typeByID.get(typeID);
    if (!type?.published && !npcGroups.has(type?.groupID)) continue;
    const wreck = table ? table.get(typeID) : previous[typeID];
    if (models.has(wreck) && typeByID.get(wreck)?.groupID === WRECK_GROUP) found[typeID] = wreck;
  }
  return found;
}
