import type { ContractOrder } from '@/core/backend/contracts';
import type { MarketOrder } from '@/core/capabilities/prices/stats';

/**
 * 单品公开合同当作卖单显示在订单列表里（只显示：不进最低卖价、深度、套利、逐档吃单、流动性
 * 等任何统计——合同只能整单买，数据最多晚约半小时）。
 * 这里只负责把合同挂单转成列表能排序、过滤的订单行。
 */

const DAY_MS = 86_400_000;

/** 合同行的订单号取负的合同号，不会与真实订单号相撞 */
export const contractOrderId = (contractId: number): number => -contractId;

export const isContractOrder = (order: MarketOrder): boolean => order.contract !== undefined;

/**
 * 合同 → 卖单行。价格用单价（总价 ÷ 数量；副本数量是 1，就是总价），
 * 和同一列表里的普通卖单按同一把尺子排序；到期时间按合同的发布与到期时间折成天数。
 */
export function contractToOrder(order: ContractOrder, snapshotAt: number): MarketOrder {
  const issued = new Date(order.issued).getTime();
  const expires = new Date(order.expires).getTime();
  return {
    order_id: contractOrderId(order.contractId),
    type_id: order.typeId,
    is_buy_order: false,
    price: order.unitPrice,
    volume_remain: order.quantity,
    volume_total: order.quantity,
    location_id: order.locationId,
    system_id: order.systemId || undefined,
    issued: order.issued,
    duration: Number.isFinite(issued) && Number.isFinite(expires) ? (expires - issued) / DAY_MS : undefined,
    min_volume: 1,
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

/** 订单列表里要显示的订单：普通订单 + （开关打开时）合同；买单永远不含合同 */
export function mergeContractOrders(
  orders: MarketOrder[],
  contracts: MarketOrder[],
  showContracts: boolean,
): MarketOrder[] {
  return showContracts && contracts.length > 0 ? [...orders, ...contracts] : orders;
}
