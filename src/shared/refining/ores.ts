import { loadSdeLists } from '@/core/sde/lists';
import type { TypeMaterial } from './yield';

/** 一种压缩矿：精炼一份要多少个、用哪个精炼技能、产率 100% 时一份出什么 */
export interface CompressedOre {
  typeID: number;
  portion: number;
  skillID: number;
  materials: TypeMaterial[];
}

/** 索引里的一行：[typeID, 每份个数, 精炼技能, 材料, 数量, 材料, 数量, …] */
export function oresFromRows(rows: readonly (readonly number[])[]): CompressedOre[] {
  return rows.flatMap(([typeID, portion, skillID, ...rest]) => {
    const materials: TypeMaterial[] = [];
    for (let i = 0; i + 1 < rest.length; i += 2) materials.push({ materialTypeID: rest[i]!, quantity: rest[i + 1]! });
    return typeID && portion && materials.length ? [{ typeID, portion, skillID: skillID ?? 0, materials }] : [];
  });
}

/** 全部压缩矿；索引读不到或太旧时是空的 */
export const loadCompressedOres = async (): Promise<CompressedOre[]> => oresFromRows((await loadSdeLists())?.compressedOres ?? []);
