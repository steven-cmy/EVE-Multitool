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

  /** 用户关掉的可选模块；启动时读一次，所以改动要刷新页面才生效 */
  const disabledModules = ref<string[]>(loadSettings().disabledModules);
  const startedDisabled = [...disabledModules.value];
  const modulesChanged = computed(
    () =>
      [...disabledModules.value].sort().join(',') !== [...startedDisabled].sort().join(','),
  );

  function setModuleEnabled(id: string, enabled: boolean) {
    const next = new Set(disabledModules.value);
    if (enabled) next.delete(id);
    else next.add(id);
    disabledModules.value = [...next];
    patchSettings({ disabledModules: disabledModules.value });
  }

  return { fontSize, rootFontPx, setFontSize, disabledModules, modulesChanged, setModuleEnabled };
});
