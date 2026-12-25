import { ref, watch } from 'vue';
import { securityColor } from '@/shared/route/security';

const KEY = 'map.security';
const load = () => {
  try {
    return localStorage.getItem(KEY) === 'split';
  } catch {
    return false;
  }
};

/** 安全等级的颜色区分 -0.1 到 -1.0；默认和游戏一样，0.0 及以下同色。只存在这台浏览器里 */
export const splitNull = ref(load());
watch(splitNull, (on) => {
  try {
    if (on) localStorage.setItem(KEY, 'split');
    else localStorage.removeItem(KEY);
  } catch {
    // 存储已满或被禁用：本次会话里仍然有效
  }
});

/** 按上面的设置取安全等级的颜色 */
export const mapSecurityColor = (security: number): string =>
  securityColor(security, splitNull.value);
