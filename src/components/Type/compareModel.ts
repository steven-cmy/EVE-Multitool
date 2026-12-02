import type { SdeSearchRow } from '@/api/sde';
import type { AttributeGroup, AttributeRow } from './attributeModel';

/** 同组同市场分组的物品最多对比多少个（每个要读一次 dogma，要克制请求量） */
export const MAX_COMPARE_ITEMS = 40;

export interface CompareColumn {
  typeID: number;
  name: string;
  metaLevel?: number;
  metaGroupID?: number;
  groups: AttributeGroup[];
}

export interface CompareRow {
  id: string;
  name: string;
  /** 与 columns 一一对应；该物品没有这条属性时为 undefined */
  cells: (AttributeRow | undefined)[];
  /** 所有物品这一行的值都相同 */
  same: boolean;
}

export interface CompareGroup {
  key: string;
  title: string;
  rows: CompareRow[];
}

/** 对比对象：同物品组 + 同市场分组，当前物品一定保留；超过上限时取 typeID 最靠前的 */
export function pickCompareCandidates(
  rows: Iterable<SdeSearchRow>,
  typeID: number,
  groupID: number,
  marketGroupID: number,
  limit = MAX_COMPARE_ITEMS,
): { ids: number[]; truncated: boolean } {
  const ids = new Set<number>();
  for (const row of rows) {
    if (row[3] === groupID && row[4] === marketGroupID) {
      ids.add(row[0]);
    }
  }
  ids.add(typeID);
  const sorted = [...ids].sort((a, b) => a - b);
  if (sorted.length <= limit) {
    return { ids: sorted, truncated: false };
  }
  const others = sorted.filter((id) => id !== typeID).slice(0, limit - 1);
  return { ids: [...others, typeID].sort((a, b) => a - b), truncated: true };
}

/** 先按 meta 等级、再按 typeID 排列 */
export const sortColumns = <T extends { typeID: number; metaLevel?: number }>(columns: T[]): T[] =>
  [...columns].sort(
    (a, b) => (a.metaLevel ?? 0) - (b.metaLevel ?? 0) || a.typeID - b.typeID,
  );

/** 按分组 + 行 id 把各物品的属性对齐；行顺序按首次出现 */
export function mergeColumns(columns: CompareColumn[]): CompareGroup[] {
  const groups = new Map<string, { title: string; rows: Map<string, string> }>();
  const order: string[] = [];
  const cellMap = new Map<string, Map<number, AttributeRow>>();

  columns.forEach((column, index) => {
    for (const group of column.groups) {
      let target = groups.get(group.key);
      if (!target) {
        target = { title: group.title, rows: new Map() };
        groups.set(group.key, target);
        order.push(group.key);
      }
      for (const row of group.rows) {
        if (!target.rows.has(row.id)) {
          target.rows.set(row.id, row.name);
        }
        const key = `${group.key}\u0000${row.id}`;
        const cells = cellMap.get(key) ?? new Map<number, AttributeRow>();
        cells.set(index, row);
        cellMap.set(key, cells);
      }
    }
  });

  // 分组顺序同单个物品的属性页：-1（其他）排最后，其余按分类 id
  const keys = [...order].sort((a, b) => {
    if (a === '-1') return 1;
    if (b === '-1') return -1;
    return Number(a) - Number(b);
  });

  return keys.map((key) => {
    const group = groups.get(key)!;
    return {
      key,
      title: group.title,
      rows: [...group.rows].map(([id, name]) => {
        const cells = cellMap.get(`${key}\u0000${id}`)!;
        const list = columns.map((_, index) => cells.get(index));
        const first = list[0];
        const same = list.every((cell) => cell !== undefined && cell.cmpKey === first?.cmpKey);
        return { id, name, cells: list, same };
      }),
    };
  });
}

/** “只显示不同的属性”：去掉所有物品都一样的行，以及因此变空的分组 */
export const onlyDifferent = (groups: CompareGroup[]): CompareGroup[] =>
  groups
    .map((group) => ({ ...group, rows: group.rows.filter((row) => !row.same) }))
    .filter((group) => group.rows.length > 0);

export interface CellTone {
  /** 0 最差 … 1 最好 */
  good: number;
  extreme?: 'best' | 'worst';
  /** SDE 没给 highIsGood，按越高越好处理 */
  assumed: boolean;
}

/**
 * 同一属性在各物品间的好坏程度：线性映射到 0..1。
 * 少于两个不同数值（含全部相同）时不着色；非数值行也不着色。
 * highIsGood 为 false 时反转（越低越好）；没有该字段按越高越好，并标记 assumed。
 */
export function rowTones(row: CompareRow): (CellTone | undefined)[] {
  const cells = row.cells;
  const nums = cells.map((cell) => (cell && Number.isFinite(cell.num) ? cell.num! : undefined));
  const finite = nums.filter((n): n is number => n !== undefined);
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  if (finite.length < 2 || min === max) {
    return cells.map(() => undefined);
  }
  const given = cells.find((cell) => cell?.highIsGood !== undefined)?.highIsGood;
  const high = given ?? true;
  return nums.map((n) => {
    if (n === undefined) return undefined;
    const t = (n - min) / (max - min);
    const good = high ? t : 1 - t;
    return {
      good,
      extreme: good === 1 ? 'best' : good === 0 ? 'worst' : undefined,
      assumed: given === undefined,
    };
  });
}

/** 绿（好）/ 红（差）渐变，降低饱和度避免深色背景下刺眼；越极端越浓，中间接近无色。另有 ▲/▼ 标记，不只靠颜色 */
export function toneColor(tone: CellTone): string {
  const strength = Math.abs(tone.good - 0.5) * 2;
  const alpha = (0.1 + 0.34 * strength).toFixed(2);
  return tone.good >= 0.5 ? `rgba(56, 142, 84, ${alpha})` : `rgba(190, 72, 64, ${alpha})`;
}
