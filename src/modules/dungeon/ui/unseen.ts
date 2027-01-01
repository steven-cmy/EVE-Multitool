import { ref, watch } from 'vue';

const KEY = 'dungeon.unseen';
const load = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

/** 副本地图里画不画看不见的东西；默认不画。只存在这台浏览器里 */
export const unseenShown = ref(load());
watch(unseenShown, (on) => {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    // 存储已满或被禁用：本次会话里仍然有效
  }
});
