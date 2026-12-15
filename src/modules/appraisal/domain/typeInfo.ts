import { searchRowName } from '@/core/sde/search';
import type { SdeSearchRow, SdeType } from '@/core/sde/types';
import { pickLocale } from '@/core/sde/locale';

/** 估价页用到的物品资料，只有这 5 个字段 */
export interface AppraisalTypeInfo {
  typeID: number;
  name: string;
  published: boolean;
  metaGroupID?: number;
  volume: number;
}

/**
 * 搜索索引里的行只含已发布物品，所以 `published` 一定是 true。
 * 旧索引（5～6 列）没有体积和元组别，这样的行返回 undefined，让调用方改用记录。
 */
export function infoFromSearchRow(row: SdeSearchRow, lang: string): AppraisalTypeInfo | undefined {
  if (row.length < 8) {
    return undefined;
  }
  return {
    typeID: row[0],
    name: searchRowName(row, lang),
    published: true,
    metaGroupID: row[7] || undefined,
    volume: row[6] ?? 0,
  };
}

export function infoFromType(type: SdeType, lang: string): AppraisalTypeInfo {
  return {
    typeID: type.typeID,
    name: pickLocale(type.name, lang),
    published: type.published !== false,
    metaGroupID: type.metaGroupID,
    volume: type.volume ?? 0,
  };
}

/**
 * 一次取多个物品的资料：先查搜索索引（零请求），只有索引里找不到的 id
 * （未发布的物品、旧索引）才回退到逐条取记录。
 */
export async function loadTypeInfos(
  ids: Iterable<number>,
  rows: ReadonlyMap<number, SdeSearchRow>,
  lang: string,
  fetchType: (id: number) => Promise<SdeType | undefined>,
): Promise<Map<number, AppraisalTypeInfo>> {
  const result = new Map<number, AppraisalTypeInfo>();
  const missing: number[] = [];
  for (const id of new Set(ids)) {
    const row = rows.get(id);
    const info = row ? infoFromSearchRow(row, lang) : undefined;
    if (info) {
      result.set(id, info);
    } else {
      missing.push(id);
    }
  }
  const fetched = await Promise.all(missing.map((id) => fetchType(id)));
  for (const type of fetched) {
    if (type) {
      result.set(type.typeID, infoFromType(type, lang));
    }
  }
  return result;
}
