import type { RegionalAverage } from '@/core/capabilities/prices';
import type { ContractPrice } from '@/core/backend/contracts';
import type { BpcBasis } from '@/modules/appraisal/domain/estimate';
import type { WalkFill } from '@/modules/appraisal/domain/pricing';

export type RowKind = 'market' | 'bpc' | 'abyssal' | 'removed';

export interface AppraisalRow {
  /** typeID；蓝图副本按流程数分行：`typeID:bpc:流程数` */
  key: string;
  /** removed = 未发布（已从游戏移除）的物品，一律不估价；bpc / abyssal 只在合同里流通，没有市场价，单价按 estimate.ts 估算 */
  kind: RowKind;
  bpcRuns?: number;
  /** BPC 下限的路径：T1 按拷贝、T2 按发明、势力等特殊蓝图下限 0 */
  bpcBasis?: BpcBasis;
  /** BPC 估价区间（每份）：下限 = 重置成本，上限 = 剩余价值；不进准确价格的合计 */
  estimateLow?: number;
  estimateHigh?: number;
  /** 按成品造一遍是亏的 */
  lossMaking?: boolean;
  bpcMe?: number;
  /** 物品自己的元组别，判断势力 / 剧情等特殊蓝图用 */
  metaGroupID?: number;
  published?: boolean;
  /** 是蓝图；form 是当前按副本还是原版估价，formKnown 表示粘贴文本里明确写了 */
  blueprint?: boolean;
  form?: 'bpc' | 'bpo';
  formKnown?: boolean;
  /** 这张蓝图有原版（T1）；没有原版的只能是副本，不显示切换 */
  canToggle?: boolean;
  typeID: number;
  name: string;
  quantity: number;
  volume: number;
  buy: number;
  sell: number;
  reference?: number;
  /** 成交模式的结果；此时 buy / sell 是能成交部分的均价 */
  buyFill?: WalkFill;
  sellFill?: WalkFill;
  /** 最近一个完整交易日的星域均价（只有后端批量成交结果带；直连兜底、快速模式没有） */
  regionalAverage?: RegionalAverage | null;
  /** 精确模式的价格已取回 */
  priced?: boolean;
  /** 估价区间来自公开合同挂价（下限 = 第 25 百分位，上限 = 中位数）；没有这个字段的区间是估算 */
  contract?: Pick<ContractPrice, 'n' | 'basis' | 'snapshotAt'>;
}
