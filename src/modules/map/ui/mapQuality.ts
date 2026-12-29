import { ref, watch } from 'vue';
import { readQuality } from '../domain/quality';

const KEY = 'map.local.quality';
const load = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

/** 星系内地图上模型的画质。只存在这台浏览器里 */
export const mapQuality = ref(readQuality(load()));
watch(mapQuality, (quality) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(quality));
  } catch {
    // 存储已满或被禁用：本次会话里仍然有效
  }
});
