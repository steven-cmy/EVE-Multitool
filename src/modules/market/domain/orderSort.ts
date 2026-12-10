import type { MarketOrder } from '@/core/capabilities/prices/stats';

/**
 * 订单列表的多列排序（纯函数）。
 *
 * 排序状态是一个有序数组，下标 0 是最高优先级。点哪一列它就成为最高优先级，
 * 之前点过的列依次退为次级键；再次点最高优先级的那一列切换升降序。
 * 所有排序键都相同的订单，最后按这一侧的默认顺序（卖单价低在前、买单价高在前）排。
 */

export type OrderColumn =
  | 'quantity'
  | 'price'
  | 'location'
  | 'distance'
  | 'range'
  | 'minVolume'
  | 'expires';
export type SortDirection = 'asc' | 'desc';

export interface SortKey {
  column: OrderColumn;
  direction: SortDirection;
}

export type SortState = readonly SortKey[];

export const ORDER_COLUMNS: readonly OrderColumn[] = [
  'quantity',
  'price',
  'location',
  'distance',
  'range',
  'minVolume',
  'expires',
];

/** 第一次点一列时的方向 */
export const DEFAULT_DIRECTION: SortDirection = 'asc';

/**
 * 点击列头：
 * - 点的就是当前最高优先级的列：切换它的升降序；
 * - 点的是别的列（含已在次级的列）：提到最高优先级，原来的键依次后退；
 *   已在排序里的列保留它原来的方向，新加入的列用默认方向。
 */
export function toggleSort(state: SortState, column: OrderColumn): SortKey[] {
  const first = state[0];
  if (first?.column === column) {
    return [
      { column, direction: first.direction === 'asc' ? 'desc' : 'asc' },
      ...state.slice(1),
    ];
  }
  const existing = state.find((key) => key.column === column);
  return [
    { column, direction: existing?.direction ?? DEFAULT_DIRECTION },
    ...state.filter((key) => key.column !== column),
  ];
}

/** 清除排序，回到默认顺序 */
export const clearSort = (): SortKey[] => [];

/** 某列在排序里的位置（从 1 开始）和方向；不在排序里返回 undefined */
export function sortInfo(
  state: SortState,
  column: OrderColumn,
): { priority: number; direction: SortDirection } | undefined {
  const index = state.findIndex((key) => key.column === column);
  const key = state[index];
  return key ? { priority: index + 1, direction: key.direction } : undefined;
}

/**
 * 范围的远近顺序，和游戏一致：空间站 < 星系 < 1 跳 … 40 跳 < 星域。
 * 卖单或缺失的范围返回 undefined（排序时永远排在最后）。
 */
export function rangeRank(range: string | undefined): number | undefined {
  if (range === undefined) return undefined;
  if (range === 'station') return 0;
  if (range === 'solarsystem') return 1;
  if (range === 'region') return Number.MAX_SAFE_INTEGER;
  const jumps = Number(range);
  return Number.isInteger(jumps) && jumps >= 0 ? 1 + jumps : undefined;
}

/** 到期时间（毫秒时间戳）；缺字段时 undefined。剩余时间越短 = 到期越早 */
export function expiryTime(order: Pick<MarketOrder, 'issued' | 'duration'>): number | undefined {
  if (!order.issued || !order.duration) return undefined;
  const time = new Date(order.issued).getTime() + order.duration * 86_400_000;
  return Number.isFinite(time) ? time : undefined;
}

export interface SortContext {
  /** 位置列用来比较的文字（站名 / 建筑名 / 星系名） */
  locationLabel: (order: MarketOrder) => string;
  /** 订单所在星系到角色当前星系的距离（光年）；未知返回 undefined（排在最后） */
  distanceOf?: (order: MarketOrder) => number | undefined;
  /** 比较文字用的语言 */
  locale?: string;
}

type Comparable = number | string | undefined;

const valueOf = (order: MarketOrder, column: OrderColumn, context: SortContext): Comparable => {
  switch (column) {
    case 'quantity':
      return order.volume_remain;
    case 'price':
      return order.price;
    case 'location':
      return context.locationLabel(order);
    case 'distance':
      return context.distanceOf?.(order);
    case 'range':
      return rangeRank(order.range);
    case 'minVolume':
      return order.min_volume ?? 1;
    case 'expires':
      return expiryTime(order);
  }
};

/** 缺失值永远排在最后，不受升降序影响；相等返回 0 */
const compareValues = (
  a: Comparable,
  b: Comparable,
  direction: SortDirection,
  locale: string | undefined,
): number => {
  if (a === undefined && b === undefined) return 0;
  if (a === undefined) return 1;
  if (b === undefined) return -1;
  const result =
    typeof a === 'string' || typeof b === 'string'
      ? String(a).localeCompare(String(b), locale, { numeric: true })
      : a - b;
  return direction === 'asc' ? result : -result;
};

/** 没有排序键或键都相同时的顺序：卖单价低在前，买单价高在前，同价先挂的在前 */
export const compareDefault = (a: MarketOrder, b: MarketOrder): number => {
  const byPrice = a.is_buy_order ? b.price - a.price : a.price - b.price;
  return byPrice || (a.issued ?? '').localeCompare(b.issued ?? '');
};

/** 按排序状态排序，返回新数组，不修改输入 */
export function sortOrders(
  orders: readonly MarketOrder[],
  state: SortState,
  context: SortContext,
): MarketOrder[] {
  return [...orders].sort((a, b) => {
    for (const key of state) {
      const result = compareValues(
        valueOf(a, key.column, context),
        valueOf(b, key.column, context),
        key.direction,
        context.locale,
      );
      if (result !== 0) return result;
    }
    return compareDefault(a, b);
  });
}
