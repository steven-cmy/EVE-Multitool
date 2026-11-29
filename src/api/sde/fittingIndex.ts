/**
 * 可装配物品索引（public/sde/fitting-index.json，构建时生成）。
 *
 * 每行 `[typeID, categoryID, groupID, metaGroupID, marketGroupID, slotCode, cpu, power, calibration,
 * shipTypes, shipGroups, rigSize]`；
 * 只含已发布的舰船、装备、弹药、无人机、增效剂、子系统、改装件和技能。
 * slotCode：0 unknown / 1 high / 2 mid / 3 low / 4 rig / 5 subsystem。
 * shipTypes/shipGroups 为限制该物品的船型/船组（0 表示无限制），rigSize 为改装件尺寸。
 * familyID 为变种家族根，boosterSlot 为 SDE 增效剂槽位（属性 1087）。
 * 旧索引可能只有前几列，读取方需要容忍字段缺失。
 */

export type FittingIndexRow = [
  number,
  number,
  number,
  number,
  number,
  number?,
  number?,
  number?,
  number?,
  (number[] | number)?,
  (number[] | number)?,
  number?,
  number?,
  number?,
  number?,
];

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
