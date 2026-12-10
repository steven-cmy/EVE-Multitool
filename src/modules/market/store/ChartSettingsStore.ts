import { ref, watch } from 'vue';
import { defineStore } from 'pinia';
import {
  defaultChartSettings,
  readChartSettings,
  writeChartSettings,
  type ChartSettings,
} from '@/modules/market/domain/chartSettings';

/** 价格分析图的开关与参数，改动即写入 localStorage */
export const useChartSettingsStore = defineStore('ChartSettingsStore', () => {
  const settings = ref<ChartSettings>(readChartSettings());

  watch(settings, writeChartSettings, { deep: true });

  /** 不传 `keys` 时全部恢复默认 */
  const reset = (keys?: (keyof ChartSettings)[]) => {
    const defaults = defaultChartSettings();
    if (!keys) {
      settings.value = defaults;
      return;
    }
    Object.assign(settings.value, Object.fromEntries(keys.map((key) => [key, defaults[key]])));
  };

  return { settings, reset };
});
