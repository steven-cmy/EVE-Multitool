/** 清单里的物品编号：和前一个的差值比编号本身短，压缩后小得多 */

/** 升序的编号 → 相邻两个的差 */
export const packIDs = (ids) => ids.map((id, i) => id - (i ? ids[i - 1] : 0));

/** 差值 → 编号 → 排第几个 */
export function positionsOf(steps) {
  let id = 0;
  return new Map(steps.map((step, i) => [(id += step), i]));
}
