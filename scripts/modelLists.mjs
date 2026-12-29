/**
 * 3D 预览的两份清单，和别的 SDE 索引一起生成，页面不用再读 SDE 的整表。纯函数。
 *
 * - model-types.json：哪些物品有模型，哪些涂装许可证对应哪款涂装。很小，用来决定显不显示“预览”
 * - model-recipes.json：每件物品用哪几份配方、能换的子系统和涂装、对应的残骸、天空盒的名称。打开预览才下载
 */
import { buildModels } from './model-preview/models.mjs';
import { packIDs, positionsOf } from './model-preview/packed.mjs';
import { skyNames } from './model-preview/skies.mjs';
import { buildSkins, lookOf } from './model-preview/skins.mjs';
import { wreckOf } from './model-preview/wrecks.mjs';

/** 要整张读进来的表；types、groups 和 mapRegions 生成索引时本来就要读，由调用方一行一行地给 */
export const MODEL_LIST_TABLES = [
  'graphics',
  'skins',
  'skinLicenses',
  'skinMaterials',
  'graphicMaterialSets',
];

/** 相同的内容只存一份 */
const shared = () => {
  const rows = [];
  const known = new Map();
  return {
    rows,
    add(value) {
      const key = JSON.stringify(value);
      if (!known.has(key)) known.set(key, rows.push(value) - 1);
      return known.get(key);
    },
  };
};

/** 从做好的 model-recipes.json 还原物品 → 残骸 */
export const wrecksIn = ({ wrecks, wreckNames }) =>
  wrecks
    ? Object.fromEntries(
        [...positionsOf(wrecks.ids)].map(([typeID, i]) => [typeID, wreckNames[wrecks.at[i]][0]]),
      )
    : {};

export function createModelsCollector() {
  const tables = Object.fromEntries(
    ['types', 'groups', 'mapRegions', ...MODEL_LIST_TABLES].map((name) => [name, []]),
  );
  return {
    addType({ typeID, groupID, graphicID, factionID, raceID, published, name }) {
      if (graphicID)
        tables.types.push({ typeID, groupID, graphicID, factionID, raceID, published, name });
    },
    addGroup({ groupID, categoryID, name }) {
      tables.groups.push({ groupID, categoryID, name });
    },
    add(table, row) {
      tables[table].push(row);
    },
    /**
     * @param wreckTable 物品 → 残骸，见 scripts/clientMap.mjs；没读到时用 `previousWrecks`
     */
    finish({ wreckTable, previousWrecks } = {}) {
      const models = new Map([...buildModels(tables)].sort(([a], [b]) => a - b));
      const wrecks = Object.entries(
        wreckOf(models, tables.types, tables.groups, wreckTable, previousWrecks),
      ).map(([typeID, wreck]) => [Number(typeID), wreck]);
      const wreckIDs = [...new Set(wrecks.map(([, wreck]) => wreck))].sort((a, b) => a - b);
      const wreckRows = new Map(wreckIDs.map((typeID, i) => [typeID, i]));
      const { skins, licenses } = buildSkins(tables, models.keys());
      const sets = new Map(tables.graphicMaterialSets.map((row) => [row.materialSetID, row]));
      const names = shared();
      const looks = shared();
      // 很多物品外观完全一样，只存一份
      const sources = shared();
      const looksLike = [...models.values()].map(({ set, ...model }) =>
        // 名称页面上已经有了；有的特别版是用材质上色的
        sources.add({ ...model, name: undefined, look: set && lookOf(sets.get(set)) }),
      );
      const several = new Set();
      const skinRows = [...skins.values()].map(({ id, ships, name, look }) => {
        // 一款涂装适用几艘船时，要让人选
        if (ships.length > 1) for (const ship of ships) several.add(ship);
        return [id, ships, names.add(name), looks.add(look)];
      });
      return {
        types: {
          ids: packIDs([...models.keys()]),
          licenses: Object.fromEntries(
            Object.entries(licenses).map(([typeID, { skin }]) => [typeID, skin]),
          ),
        },
        recipes: {
          ids: packIDs([...models.keys()]),
          models: looksLike,
          sources: sources.rows,
          wrecks: {
            ids: packIDs(wrecks.map(([typeID]) => typeID)),
            at: wrecks.map(([, wreck]) => wreckRows.get(wreck)),
          },
          wreckNames: wreckIDs.map((typeID) => [typeID, models.get(typeID).name]),
          ships: Object.fromEntries(
            [...several].map((typeID) => [typeID, models.get(typeID).name]),
          ),
          skins: skinRows,
          names: names.rows,
          looks: looks.rows,
          skies: skyNames(tables),
        },
      };
    },
  };
}
