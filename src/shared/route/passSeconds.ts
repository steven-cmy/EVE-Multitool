import { ref, watch, type Ref } from 'vue';
import { DEFAULT_PASS_SECONDS } from './gateTime';

/** 过一次星门、或跳跃一次要几秒：记在本机，星图和生产计划的物流共用 */
const KEY = 'route.passSeconds';
const MAX = 600;

const read = (): number => {
  try {
    const text = localStorage.getItem(KEY);
    const value = Number(text);
    if (text !== null && value >= 0 && value <= MAX) return value;
  } catch {
    // 存储被禁用：用默认值
  }
  return DEFAULT_PASS_SECONDS;
};

let shared: Ref<number> | undefined;
export const usePassSeconds = (): Ref<number> => {
  if (!shared) {
    shared = ref(read());
    watch(
      shared,
      (value) => {
        try {
          localStorage.setItem(KEY, String(value));
        } catch {
          // 存储已满或被禁用：本次会话里仍然有效
        }
      },
      { flush: 'sync' },
    );
  }
  return shared;
};
