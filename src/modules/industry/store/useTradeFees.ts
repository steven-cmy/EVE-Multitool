import { computed } from 'vue';
import {
  ACCOUNTING_SKILL_TYPE_ID,
  BROKER_RELATIONS_SKILL_TYPE_ID,
  tradeRates,
} from '@/modules/industry/domain/plan/profit';
import { contractTerms } from '@/modules/industry/domain/plan/contractFees';
import { usePriceStore } from '@/modules/industry/store/PriceStore';

/** 销售税和中介费：默认按技能算，手填过就用手填的；工业页和生产计划共用 */
export function useTradeFees(level: (skillID: number) => number) {
  const store = usePriceStore();
  const bySkill = computed(() => tradeRates(level(ACCOUNTING_SKILL_TYPE_ID), level(BROKER_RELATIONS_SKILL_TYPE_ID)));
  const rates = computed(() => ({
    salesTax: store.profile.products.salesTax ?? bySkill.value.salesTax,
    brokerFee: store.profile.products.brokerFee ?? bySkill.value.brokerFee,
  }));
  /** 图纸拷贝挂合同卖时的费用 */
  const contractBySkill = computed(() => contractTerms(level(ACCOUNTING_SKILL_TYPE_ID), level(BROKER_RELATIONS_SKILL_TYPE_ID), { ...store.profile.products.contract, salesTax: undefined, brokerFee: undefined }));
  const contract = computed(() => ({ ...contractBySkill.value, fixed: { salesTax: store.profile.products.contract?.salesTax, brokerFee: store.profile.products.contract?.brokerFee } }));
  /** 挂卖单才收中介费 */
  const brokerApplies = computed(() => store.profile.products.side === 'sell');
  const percent = (rate: number) => Math.round(rate * 1e5) / 1e3;
  const salesTaxPercent = computed(() => percent(rates.value.salesTax));
  const brokerPercent = computed(() => (brokerApplies.value ? percent(rates.value.brokerFee) : 0));
  return { bySkill, rates, contract, brokerApplies, salesTaxPercent, brokerPercent };
}

export type TradeFees = ReturnType<typeof useTradeFees>;
