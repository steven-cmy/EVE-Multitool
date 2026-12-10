import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import {
  applyFontSize,
  loadSettings,
  patchSettings,
  rootPx,
  type FontSize,
} from '@/core/settings/settings';

/** 总设置里与外观相关的部分（语言在 LanguageStore，取价方式在 MarketStore，存储同在 `settings/settings.ts`） */
export const useSettingsStore = defineStore('SettingsStore', () => {
  const fontSize = ref<FontSize>(loadSettings().fontSize);
  /** 当前根字号（px）：Naive 控件尺寸与图表标签据此换算 */
  const rootFontPx = computed(() => rootPx(fontSize.value));

  function setFontSize(size: FontSize) {
    fontSize.value = size;
    applyFontSize(size);
    patchSettings({ fontSize: size });
  }

  return { fontSize, rootFontPx, setFontSize };
});
