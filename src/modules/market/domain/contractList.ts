import type { ContractItem, ContractKind, ContractMatch } from '@/core/backend/contracts';
import type { MarketLocation } from '@/core/capabilities/prices/source';

/**
 * 「合同」标签的列表（纯函数）：把含某个物品的公开合同整理成能筛选、排序的行。
 */

export const CONTRACT_KINDS: readonly ContractKind[] = ['sell', 'buy', 'trade', 'auction'];

export type ContractColumn = 'kind' | 'quantity' | 'price' | 'unitPrice' | 'location' | 'expires';

export interface ContractSort {
  column: ContractColumn;
  direction: 'asc' | 'desc';
}

/** 默认单价低的在前；打包、以物易物没有单价，排在后面 */
export const DEFAULT_CONTRACT_SORT: ContractSort = { column: 'unitPrice', direction: 'asc' };

export interface ContractRow {
  contract: ContractMatch;
  /** 这个物品的数量：发布方提供的；只在要求里出现时是要求的数量 */
  quantity: number;
  /** 这个物品是要求接受方交出的 */
  requested: boolean;
  /** 合同的 ISK：出售是售价，收购是报酬，拍卖是当前出价或起拍价；以物易物没有 ISK 时是 undefined */
  price?: number;
  /** 合同里只有这一种物品时才有 */
  unitPrice?: number;
  /** 除它之外还有几种物品 */
  others: number;
  /** 只有一种副本时的属性 */
  copy?: ContractItem;
  expires: number;
}

const priceOf = (contract: ContractMatch): number | undefined => {
  switch (contract.kind) {
    case 'buy':
      return contract.reward;
    case 'auction':
      return contract.bid ?? contract.price;
    case 'trade':
      return contract.price || contract.reward || undefined;
    default:
      return contract.price;
  }
};

const total = (items: ContractItem[]): number =>
  items.reduce((sum, item) => sum + item.quantity, 0);

export function contractRow(contract: ContractMatch): ContractRow {
  const offered = contract.items.filter((item) => item.included);
  const requested = offered.length === 0;
  const items = requested ? contract.items : offered;
  const quantity = total(items);
  const price = priceOf(contract);
  const single = contract.typeCount === 1 && contract.kind !== 'trade';
  return {
    contract,
    quantity,
    requested,
    price,
    unitPrice: single && price && quantity > 0 ? price / quantity : undefined,
    others: contract.typeCount - 1,
    copy: items.length === 1 && items[0]!.isCopy ? items[0] : undefined,
    expires: new Date(contract.expires).getTime(),
  };
}

/** 合同在不在市场页所选的地点：空间站、星系或星域，和订单列表同一口径 */
export const inLocation = (
  contract: Pick<ContractMatch, 'locationId' | 'systemId' | 'regionId'>,
  location: MarketLocation,
): boolean => {
  if (location.stationId !== undefined) return contract.locationId === location.stationId;
  if (location.systemId !== undefined) return contract.systemId === location.systemId;
  return contract.regionId === location.regionId;
};

export const countKinds = (rows: readonly ContractRow[]): Record<ContractKind, number> => {
  const counts = { sell: 0, buy: 0, trade: 0, auction: 0 };
  for (const row of rows) counts[row.contract.kind] += 1;
  return counts;
};

/** 点列头：同一列切换升降序，别的列从升序开始 */
export const toggleContractSort = (sort: ContractSort, column: ContractColumn): ContractSort => ({
  column,
  direction: sort.column === column && sort.direction === 'asc' ? 'desc' : 'asc',
});

const compare = (
  a: number | string | undefined,
  b: number | string | undefined,
  direction: 'asc' | 'desc',
  locale?: string,
): number => {
  // 缺失值永远在最后
  if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1;
  const result =
    typeof a === 'string' || typeof b === 'string'
      ? String(a).localeCompare(String(b), locale, { numeric: true })
      : a - b;
  return direction === 'asc' ? result : -result;
};

/** 排序，返回新数组；同值的按总价、再按合同号 */
export function sortContracts(
  rows: readonly ContractRow[],
  sort: ContractSort,
  labels: { location: (contract: ContractMatch) => string; locale?: string },
): ContractRow[] {
  const valueOf = (row: ContractRow): number | string | undefined => {
    switch (sort.column) {
      case 'kind':
        return CONTRACT_KINDS.indexOf(row.contract.kind);
      case 'location':
        return labels.location(row.contract);
      default:
        return row[sort.column];
    }
  };
  // 先算好排序值，地点名不用每次比较都查
  return rows
    .map((row) => ({ row, value: valueOf(row) }))
    .sort(
      (a, b) =>
        compare(a.value, b.value, sort.direction, labels.locale) ||
        compare(a.row.price, b.row.price, 'asc') ||
        a.row.contract.contractId - b.row.contract.contractId,
    )
    .map(({ row }) => row);
}
