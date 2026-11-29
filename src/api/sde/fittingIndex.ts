/**
 * 可装配物品索引（public/sde/fitting-index.json，构建时生成）。
 *
 * 每行 `[typeID, categoryID, groupID, metaGroupID, marketGroupID]`；
 * 只含已发布的舰船、装备、弹药、无人机、增效剂、子系统、改装件和技能。
 */

export type FittingIndexRow = [number, number, number, number, number];

let fittingIndex: Promise<FittingIndexRow[]> | null = null;

export const loadFittingIndexRows = (): Promise<FittingIndexRow[]> => {
  if (!fittingIndex) {
    fittingIndex = fetch(`${import.meta.env.BASE_URL}sde/fitting-index.json`)
      .then((response) => {
        if (!response.ok) {
          throw new Error('fitting index missing, run npm run sde:index');
        }
        return response.json() as Promise<{ types: FittingIndexRow[] }>;
      })
      .then((data) => data.types)
      .catch((error) => {
        fittingIndex = null;
        throw error;
      });
  }
  return fittingIndex;
};
