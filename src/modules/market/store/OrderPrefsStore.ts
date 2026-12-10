import { ref, watch } from 'vue';
import { defineStore } from 'pinia';
import {
  defaultOrderPrefs,
  readOrderPrefs,
  writeOrderPrefs,
  type OrderPrefs,
} from '@/modules/market/domain/orderPrefs';

/** 订单列表的排序优先级、行数与标记开关，改动即写入 localStorage */
export const useOrderPrefsStore = defineStore('OrderPrefsStore', () => {
  const prefs = ref<OrderPrefs>(readOrderPrefs());

  watch(prefs, writeOrderPrefs, { deep: true });

  const reset = () => {
    prefs.value = defaultOrderPrefs();
  };

  return { prefs, reset };
});
