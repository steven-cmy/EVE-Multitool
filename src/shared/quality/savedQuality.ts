import { type Ref, ref, watch } from 'vue';
import { type FirstPreset, readQuality, type SavedQuality } from './quality';

const load = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

/** 只存在这台浏览器里的画质。`key` 是存储里的名字，`first` 是没动过设置时用的一档 */
export function savedQuality(key: string, first: FirstPreset): Ref<SavedQuality> {
  const quality = ref(readQuality(load(key), first));
  watch(quality, (value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // 存储已满或被禁用：本次会话里仍然有效
    }
  });
  return quality;
}
