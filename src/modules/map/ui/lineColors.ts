import { ref, watch } from 'vue';

const KEY = 'map.local.lineColors';
const load = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

/** 星系里面的连线用星图的颜色；默认是白色细线。只存在这台浏览器里 */
export const lineColors = ref(load());
watch(lineColors, (on) => {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    // 存储已满或被禁用：本次会话里仍然有效
  }
});
