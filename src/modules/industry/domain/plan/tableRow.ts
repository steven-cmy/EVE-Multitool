/** 成本表一行的金额：都按这一行的用量算，差额 = 造价 − 买价，负数表示自己造更省 */
import type { NodeCompare } from './profit';
import type { PlanNode } from './resolve';

export type PlanSort = 'diff' | 'share';

export interface RowAmounts {
  buy: number | undefined;
  build: number | undefined;
  diff: number | undefined;
}

export function rowAmounts(node: PlanNode, quantity: number, compare: NodeCompare | undefined, price: number | undefined): RowAmounts {
  if (!node.recipe) return { buy: price === undefined ? undefined : price * quantity, build: undefined, diff: undefined };
  const share = node.demand > 0 ? quantity / node.demand : 0;
  const buy = compare?.buy === undefined ? undefined : compare.buy * share;
  const build = compare?.build === undefined ? undefined : compare.build * share;
  return { buy, build, diff: buy === undefined || build === undefined ? undefined : build - buy };
}
