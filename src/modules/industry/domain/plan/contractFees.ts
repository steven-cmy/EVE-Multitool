/**
 * 自己挂合同卖东西要付的钱（买家接合同不付任何费用）。
 * 官方没有写费率。这里的规则来自玩家的说明，并和两份实际扣款对上了（2020–2021 年）：
 * 挂 28 天的 3,000 万合同扣中介费 211,500、销售税 150,000；小额合同扣 23,500 和 10,000。所以都标成估算，可以手填。
 *  - 中介费：挂出时付，不退。0.4%，中介关系学每级减 0.02 个百分点，最少 1 万；多挂一天加 5%
 *  - 销售税：成交时付。1%，会计学每级减 0.1 个百分点，最少 1 万
 *  - 押金成交后退回，不算费用
 */
export const CONTRACT_DAYS = [1, 3, 7, 14, 28] as const;
export const CONTRACT_MIN_FEE = 10_000;
const BROKER_BASE = 0.004;
const BROKER_PER_LEVEL = 0.0002;
const TAX_BASE = 0.01;
const TAX_PER_LEVEL = 0.001;
const PER_EXTRA_DAY = 0.05;

/** 存进价格档案的设置；没写的用默认值 */
export interface ContractSettings {
  days?: number;
  /** 每份合同放几张；不写就是全部放进一份 */
  perContract?: number;
  /** 手填的费率（小数），填了就不再套最低收费和天数 */
  salesTax?: number;
  brokerFee?: number;
}

export interface ContractTerms {
  days: number;
  perContract?: number;
  /** 按技能算的费率，不含天数 */
  salesTax: number;
  brokerFee: number;
  /** 手填的，直接乘总价 */
  fixed: { salesTax?: number; brokerFee?: number };
}

export interface SaleFees {
  salesTax: number;
  brokerFee: number;
}

const level = (value: number) => Math.min(5, Math.max(0, Math.floor(Number.isFinite(value) ? value : 0)));
const dayFactor = (days: number) => 1 + PER_EXTRA_DAY * (days - 1);

export function contractTerms(accounting: number, brokerRelations: number, settings: ContractSettings = {}): ContractTerms {
  const days = CONTRACT_DAYS.find((entry) => entry === settings.days) ?? 28;
  const { perContract } = settings;
  return {
    days,
    perContract: perContract !== undefined && perContract >= 1 ? Math.floor(perContract) : undefined,
    salesTax: TAX_BASE - TAX_PER_LEVEL * level(accounting),
    brokerFee: BROKER_BASE - BROKER_PER_LEVEL * level(brokerRelations),
    fixed: { salesTax: settings.salesTax, brokerFee: settings.brokerFee },
  };
}

/** 不碰最低收费时实际的费率，给设置里的提示用 */
export const contractRates = (terms: ContractTerms): SaleFees => ({
  salesTax: terms.salesTax,
  brokerFee: terms.brokerFee * dayFactor(terms.days),
});

/** 卖 quantity 张、总价 gross 要付多少；没有总价就是 NaN */
export function contractFees(gross: number, quantity: number, terms: ContractTerms): SaleFees {
  if (!Number.isFinite(gross) || !(quantity > 0)) return { salesTax: gross * 0, brokerFee: gross * 0 };
  const contracts = Math.ceil(quantity / (terms.perContract ?? quantity));
  const least = contracts * CONTRACT_MIN_FEE;
  const { fixed } = terms;
  return {
    salesTax: fixed.salesTax !== undefined ? gross * fixed.salesTax : Math.max(gross * terms.salesTax, least),
    brokerFee: fixed.brokerFee !== undefined ? gross * fixed.brokerFee : Math.max(gross * terms.brokerFee, least) * dayFactor(terms.days),
  };
}
