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

/** 变体太多时只取一部分：当前物品一定保留，其余取 typeID 最靠前的 */
export function limitVariants(
  ids: readonly number[],
  typeID: number,
  limit = MAX_COMPARE_ITEMS,
): { ids: number[]; truncated: boolean } {
  const sorted = [...new Set(ids)].sort((x, y) => x - y);
  if (sorted.length <= limit) {
    return { ids: sorted, truncated: false };
  }
  const others = sorted.filter((id) => id !== typeID).slice(0, limit - 1);
  return { ids: [...others, typeID].sort((x, y) => x - y), truncated: true };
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

/**
 * 文字颜色：好的偏绿、差的偏红，居中接近普通文字色；越极端越浓。
 * 只改文字色（不动背景），颜色明度较高，深色背景上可读；另有 ▲/▼ 标记，不只靠颜色。
 */
export const TONE_GOOD = 'rgb(88, 196, 120)';
export const TONE_BAD = 'rgb(240, 104, 96)';

export function toneColor(tone: CellTone): string {
  const strength = Math.round(Math.abs(tone.good - 0.5) * 2 * 100);
  const target = tone.good >= 0.5 ? TONE_GOOD : TONE_BAD;
  return `color-mix(in srgb, ${target} ${strength}%, var(--text, #dbe6ec))`;
}

/** 估价行所在的分组 key（-2 排在所有属性分组之前）和行 id */
export const PRICE_GROUP_KEY = '-2';
export const PRICE_ROW_ID = 'price';

export type SortDir = 'asc' | 'desc';
/** key 为 `分组key/行id` */
export interface CompareSort {
  key: string;
  dir: SortDir;
}

/** 点击同一项：升序 → 降序 → 取消；点击另一项：从升序开始 */
export function nextSort(current: CompareSort | undefined, key: string): CompareSort | undefined {
  if (!current || current.key !== key) {
    return { key, dir: 'asc' };
  }
  return current.dir === 'asc' ? { key, dir: 'desc' } : undefined;
}

/** 读取存储的排序；格式不对一律当作没有排序 */
export function parseSort(raw: string | null | undefined): CompareSort | undefined {
  if (!raw) return undefined;
  try {
    const value = JSON.parse(raw) as Partial<CompareSort> | null;
    if (value && typeof value.key === 'string' && (value.dir === 'asc' || value.dir === 'desc')) {
      return { key: value.key, dir: value.dir };
    }
  } catch {
    // 存储内容损坏：忽略
  }
  return undefined;
}

const sortValue = (cell: CompareRow['cells'][number]): number | string | undefined => {
  if (!cell) return undefined;
  return cell.num !== undefined && Number.isFinite(cell.num) ? cell.num : cell.cmpKey;
};

/**
 * 按某一行的值给物品排序，返回新的物品顺序（原下标）。
 * 数值按大小、文本按字典序（数字感知）；缺值的物品永远在最后；相同值保持原顺序。
 * 找不到该行（例如被“只显示不同”隐藏）时保持原顺序。
 */
export function sortOrder(groups: CompareGroup[], sort: CompareSort | undefined, count: number): number[] {
  const identity = Array.from({ length: count }, (_, index) => index);
  if (!sort) return identity;
  const row = groups
    .flatMap((group) => group.rows.map((entry) => ({ key: `${group.key}/${entry.id}`, entry })))
    .find((item) => item.key === sort.key)?.entry;
  if (!row) return identity;
  const sign = sort.dir === 'asc' ? 1 : -1;
  const values = row.cells.map(sortValue);
  return identity.sort((a, b) => {
    const x = values[a];
    const y = values[b];
    if (x === undefined || y === undefined) {
      return x === y ? a - b : x === undefined ? 1 : -1;
    }
    const compare =
      typeof x === 'number' && typeof y === 'number'
        ? x - y
        : String(x).localeCompare(String(y), undefined, { numeric: true });
    return compare * sign || a - b;
  });
}

/** 按物品新顺序重排每一行的单元格 */
export const permuteGroups = (groups: CompareGroup[], order: number[]): CompareGroup[] =>
  groups.map((group) => ({
    ...group,
    rows: group.rows.map((row) => ({ ...row, cells: order.map((index) => row.cells[index]) })),
  }));
