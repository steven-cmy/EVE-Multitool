/**
 * 涂装（SKIN）：哪些涂装给哪些船用、由哪个许可证物品给出、换成什么势力配方、材质和图案。
 * 数据来自 SDE 的 skins、skinLicenses、skinMaterials、graphicMaterialSets。纯函数。
 */

export const SKIN_TABLES = ['skins', 'skinLicenses', 'skinMaterials', 'graphicMaterialSets'];

/** 一套材质 → 换掉配方里的哪些东西。涂装和有的舰船本身都用它 */
export const lookOf = (set) =>
  set && {
    faction: set.sofFactionName,
    materials: [set.material1, set.material2, set.material3, set.material4],
    pattern: set.sofPatternName,
    patternMaterials: [set.custommaterial1, set.custommaterial2],
    folder: set.resPathInsert,
  };

/**
 * @param tables 四张表的内容
 * @param ships 有模型的舰船 typeID
 */
export function buildSkins(tables, ships) {
  const known = new Set(ships);
  const materials = new Map(tables.skinMaterials.map((row) => [row.skinMaterialID, row]));
  const sets = new Map(tables.graphicMaterialSets.map((row) => [row.materialSetID, row]));
  const skins = new Map();
  for (const row of tables.skins) {
    const fits = (row.types ?? []).filter((typeID) => known.has(typeID));
    const material = materials.get(row.skinMaterialID);
    const set = sets.get(material?.materialSetID);
    // 只收宁静服务器上看得到的
    if (fits.length === 0 || !row.visibleTranquility || !set) continue;
    skins.set(row.skinID, {
      id: row.skinID,
      ships: fits,
      name: material.displayName ?? { en: row.internalName },
      look: lookOf(set),
    });
  }
  const licenses = {};
  for (const { licenseTypeID, skinID } of tables.skinLicenses) {
    const skin = skins.get(skinID);
    if (skin) licenses[licenseTypeID] = { ships: skin.ships, skin: skinID };
  }
  return { skins, licenses };
}
