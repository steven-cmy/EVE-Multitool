import {
  getContractOrders,
  type ContractOrder,
  type ContractOrders,
} from '@/core/backend/contracts';
import { computeSideStats, type MarketOrder, type MarketSideStats } from '@/core/capabilities/prices/stats';
import { locationScope } from './orderScope';

/**
 * 单品公开合同并进市场页：出售合同当卖单，收购合同当买单。
 * 显示和计入统计各由一个开关控制，对两侧同时生效；估价等其他工具不经过这里。
 * 合同只能整单成交，数据最多晚约半小时。
 */

const DAY_MS = 86_400_000;

/** 合同行的订单号取负的合同号，不会与真实订单号相撞 */
export const contractOrderId = (contractId: number): number => -contractId;

export const isContractOrder = (order: MarketOrder): boolean => order.contract !== undefined;

/**
 * 合同 → 订单行。价格用单价（总价或报酬 ÷ 数量；副本数量是 1，就是总价），
 * 和同一列表里的普通订单按同一把尺子排序；到期时间按合同的发布与到期时间折成天数。
 * 收购合同要在合同所在地点一次交齐，所以范围是空间站、最小数量是全部。
 */
export function contractToOrder(
  order: ContractOrder,
  snapshotAt: number,
  side: 'sell' | 'buy' = 'sell',
): MarketOrder {
  const buying = side === 'buy';
  const issued = new Date(order.issued).getTime();
  const expires = new Date(order.expires).getTime();
  return {
    order_id: contractOrderId(order.contractId),
    type_id: order.typeId,
    is_buy_order: buying,
    price: order.unitPrice,
    volume_remain: order.quantity,
    volume_total: order.quantity,
    location_id: order.locationId,
    system_id: order.systemId || undefined,
    issued: order.issued,
    duration: Number.isFinite(issued) && Number.isFinite(expires) ? (expires - issued) / DAY_MS : undefined,
    min_volume: buying ? order.quantity : 1,
    ...(buying ? { range: 'station' } : {}),
    contract: {
      id: order.contractId,
      isCopy: order.isCopy,
      runs: order.runs ?? undefined,
      me: order.me ?? undefined,
      te: order.te ?? undefined,
      expires: order.expires,
      snapshotAt,
    },
  };
}

/** 出售合同和收购合同一起转成订单行 */
export const contractsToOrders = ({ snapshotAt, orders, buyOrders }: ContractOrders): MarketOrder[] => [
  ...orders.map((order) => contractToOrder(order, snapshotAt)),
  ...buyOrders.map((order) => contractToOrder(order, snapshotAt, 'buy')),
];

/** 订单列表里要显示的订单：普通订单 + （开关打开时）合同 */
export function mergeContractOrders(
  orders: MarketOrder[],
  contracts: MarketOrder[],
  showContracts: boolean,
): MarketOrder[] {
  return showContracts && contracts.length > 0 ? [...orders, ...contracts] : orders;
}

/**
 * 计入统计的合同（出售和收购）：只要同一物品的原版 / 普通合同（副本合同永远不计入），
 * 并按市场地点过滤（交易中心 = 该空间站，星域 = 整个星域）。取不到（后端不在线）就是空。
 */
export async function getStatsContractOrders(
  typeId: number,
  regionId: number,
  stationId?: number,
  systemId?: number,
): Promise<MarketOrder[]> {
  const scope = locationScope({ stationId, systemId });
  const list = contractsToOrders(await getContractOrders(typeId, regionId)).filter(
    (order) => order.type_id === typeId && !order.contract?.isCopy,
  );
  return scope ? list.filter(scope) : list;
}

/** 一侧的统计：市场订单 + 同侧的合同，仍用同一个 computeSideStats */
export const sideStatsWithContracts = (
  marketOrders: MarketOrder[],
  contracts: MarketOrder[],
  side: 'sell' | 'buy',
): MarketSideStats =>
  computeSideStats(
    [...marketOrders, ...contracts].filter((order) => order.is_buy_order === (side === 'buy')),
    side,
  );
