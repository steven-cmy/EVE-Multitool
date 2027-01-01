import { type Ref, ref, watch } from 'vue';

/** 一个默认关着的开关，只存在这台浏览器里 */
export function savedSwitch(key: string): Ref<boolean> {
  let saved = false;
  try {
    saved = localStorage.getItem(key) === '1';
  } catch {
    // 存储被禁用：按默认的
  }
  const on = ref(saved);
  watch(on, (value) => {
    try {
      if (value) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
    } catch {
      // 存储已满或被禁用：本次会话里仍然有效
    }
  });
  return on;
}
