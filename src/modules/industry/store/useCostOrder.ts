import { computed, ref } from 'vue';
import { moveStep, PRICE_STEP_KEYS, priceStepOrder, type PriceStepKey } from '@/modules/industry/domain/plan/breakdown';

const KEY = 'plan-cost-order';
const read = (): unknown => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    // 存储不可用或内容坏了：用默认顺序
    return undefined;
  }
};
const order = ref(priceStepOrder(read()));

/** 成本各项从左到右的顺序，所有计划共用，存在本机 */
export function useCostOrder() {
  const set = (next: PriceStepKey[]) => {
    order.value = next;
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // 忽略配额/隐私模式错误
    }
  };
  return {
    changed: computed(() => order.value.some((key, index) => key !== PRICE_STEP_KEYS[index])),
    arrange: <T extends { key: PriceStepKey }>(steps: readonly T[]): T[] => [...steps].sort((a, b) => order.value.indexOf(a.key) - order.value.indexOf(b.key)),
    move: (key: PriceStepKey, onto: PriceStepKey) => set(moveStep(order.value, key, onto)),
    reset: () => set([...PRICE_STEP_KEYS]),
  };
}
