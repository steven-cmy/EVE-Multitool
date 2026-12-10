import { ref, watch, type Ref } from 'vue';
import { parsePriceBasis, type PriceBasis } from '@/shared/market/priceBasis';

/** 每个工具用各自的 storageKey 持久化价格口径；存储不可用时退回内存 */
export const usePriceBasis = (storageKey: string, fallback: PriceBasis): Ref<PriceBasis> => {
  let initial = fallback;
  try {
    initial = parsePriceBasis(localStorage.getItem(storageKey), fallback);
  } catch {
    // 忽略隐私模式错误
  }
  const basis = ref<PriceBasis>(initial);
  watch(basis, (value) => {
    try {
      localStorage.setItem(storageKey, value);
    } catch {
      // 忽略配额/隐私模式错误
    }
  });
  return basis;
};
