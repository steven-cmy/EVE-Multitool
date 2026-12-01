/**
 * 交易税费的来源。套利等计算只认 `TradeFees`，数值从哪里来可以替换。
 * 目前唯一的来源是用户在设置里手填的百分比。
 *
 * TODO: 按角色技能自动计算。新增一个 `FeeSource`：
 * - 角色技能等级走 ESI `/characters/{id}/skills/`（需要登录和技能读取权限）；
 * - 销售税由 Accounting 决定，中介费由 Broker Relations 决定，NPC 空间站的中介费还受
 *   对空间站所属势力和军团的声望影响，所以 `resolve` 带上地点；
 * - 基础税率和每级减免会随版本改动，实现时以游戏当时的数值为准。
 */

export interface TradeFees {
  /** 百分比 */
  salesTax: number;
  brokerFee: number;
}

export interface FeeContext {
  /** 卖出所在的交易中心；手填税费不区分地点 */
  hubKey?: string;
}

export interface FeeSource {
  id: string;
  resolve(context?: FeeContext): TradeFees;
}

export const manualFees = ({ salesTax, brokerFee }: TradeFees): FeeSource => ({
  id: 'manual',
  resolve: () => ({ salesTax, brokerFee }),
});
