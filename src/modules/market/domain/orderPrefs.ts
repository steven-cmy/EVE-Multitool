import { ORDER_COLUMNS, type OrderColumn, type SortDirection, type SortKey } from './orderSort';

/**
 * 订单列表的个人设置：买卖各自的排序优先级、每侧显示行数、是否按角色位置标记订单。
 * 存在浏览器 localStorage；读写都容错，数据损坏或被禁用时回到默认值。
 */

export const ORDER_PREFS_KEY = 'market-order-prefs';

export const MIN_ROWS = 5;
export const MAX_ROWS = 100;
export const DEFAULT_ROWS = 15;

export interface OrderPrefs {
  sell: SortKey[];
  buy: SortKey[];
  /** 每侧最多显示的行数，超出用滚动条 */
  rows: number;
  /** 登录后按角色位置标记订单（默认关闭） */
  mark: boolean;
  /** 订单列表里并入单品公开合同：出售合同进卖单，收购合同进买单（默认开启） */
  showContracts: boolean;
  /** 市场统计（最低价、5% 价、深度、价差等）把同一物品的原版 / 普通合同按出售、收购分别当卖单、买单一起算（默认关闭，与「显示合同」互相独立） */
  contractsInStats: boolean;
}

/** 默认按价格：卖单价低优先，买单价高优先 */
export const defaultSort = (side: 'sell' | 'buy'): SortKey[] => [
  { column: 'price', direction: side === 'sell' ? 'asc' : 'desc' },
];

export const defaultOrderPrefs = (): OrderPrefs => ({
  sell: defaultSort('sell'),
  buy: defaultSort('buy'),
  rows: DEFAULT_ROWS,
  mark: false,
  showContracts: true,
  contractsInStats: false,
});

const isColumn = (value: unknown): value is OrderColumn =>
  typeof value === 'string' && (ORDER_COLUMNS as readonly string[]).includes(value);

const isDirection = (value: unknown): value is SortDirection => value === 'asc' || value === 'desc';

/** 逐项校验排序键：丢弃非法项和重复列；整个字段不是数组时用默认值，空数组表示用户清除了排序 */
export function sanitizeSort(input: unknown, fallback: SortKey[]): SortKey[] {
  if (!Array.isArray(input)) return fallback;
  const seen = new Set<OrderColumn>();
  const result: SortKey[] = [];
  for (const item of input as { column?: unknown; direction?: unknown }[]) {
    if (!item || !isColumn(item.column) || !isDirection(item.direction) || seen.has(item.column)) continue;
    seen.add(item.column);
    result.push({ column: item.column, direction: item.direction });
  }
  return result;
}

export const clampRows = (value: unknown): number => {
  const number = typeof value === 'number' ? Math.round(value) : NaN;
  return Number.isFinite(number) ? Math.min(MAX_ROWS, Math.max(MIN_ROWS, number)) : DEFAULT_ROWS;
};

export function sanitizeOrderPrefs(input: unknown): OrderPrefs {
  const defaults = defaultOrderPrefs();
  if (!input || typeof input !== 'object') return defaults;
  const raw = input as Record<string, unknown>;
  return {
    sell: sanitizeSort(raw.sell, defaults.sell),
    buy: sanitizeSort(raw.buy, defaults.buy),
    rows: clampRows(raw.rows),
    mark: raw.mark === true,
    showContracts: raw.showContracts !== false,
    contractsInStats: raw.contractsInStats === true,
  };
}

export function readOrderPrefs(): OrderPrefs {
  try {
    const raw = localStorage.getItem(ORDER_PREFS_KEY);
    return sanitizeOrderPrefs(raw ? JSON.parse(raw) : undefined);
  } catch {
    return defaultOrderPrefs();
  }
}

export function writeOrderPrefs(prefs: OrderPrefs): void {
  try {
    localStorage.setItem(ORDER_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // 配额满或隐私模式：本次会话内仍然有效
  }
}
