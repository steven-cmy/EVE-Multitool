import { metaGroupRank } from '@/core/sde/metaGroups';
import { ABYSSAL_META_GROUP } from './model';

/** 右键菜单里候选物品的排序信息 */
export interface MetaEntry {
  /** meta 等级（属性 633）；旧索引没有这一列时为 0 或 undefined */
  metaLevel?: number;
  /** metaGroupID */
  meta: number;
  name: string;
}

/** 深渊装备没有 meta 等级，排在本组最后 */
const unranked = (entry: MetaEntry): number =>
  entry.meta === ABYSSAL_META_GROUP && !entry.metaLevel ? 1 : 0;

/** meta 等级升序 → metaGroup 固定顺序 → 当前语言名字 */
export const compareMeta =
  (lang?: string) =>
  (a: MetaEntry, b: MetaEntry): number =>
    unranked(a) - unranked(b) ||
    (a.metaLevel ?? 0) - (b.metaLevel ?? 0) ||
    metaGroupRank(a.meta) - metaGroupRank(b.meta) ||
    a.name.localeCompare(b.name, lang);
