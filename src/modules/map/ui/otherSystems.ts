import { ref, watch } from 'vue';

const KEY = 'map.local.otherSystems';
const load = () => {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
};

/** 系内地图的背景里画其他星系；默认画。只存在这台浏览器里 */
export const otherSystems = ref(load());
watch(otherSystems, (on) => {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, '0');
  } catch {
    // 存储已满或被禁用：本次会话里仍然有效
  }
});
