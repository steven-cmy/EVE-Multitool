<template>
  <!-- UTC 模式在输入框的值后面带 UTC 标记，不打开面板也能看出当前时区 -->
  <n-date-picker
    v-model:value="picked"
    type="datetime"
    clearable
    size="small"
    class="epoch-picker"
    :format="isUtc ? `yyyy-MM-dd HH:mm:ss 'UTC'` : 'yyyy-MM-dd HH:mm:ss'"
  >
    <template #footer>
      <n-switch v-model:value="isUtc" size="small">
        <template #checked>{{ $t('epoch.UTC') }}</template>
        <template #unchecked>{{ $t('epoch.local') }}</template>
      </n-switch>
    </template>
  </n-date-picker>
</template>
<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { pickerValueToUtc, utcToPickerValue } from '../domain/time';

const time = defineModel<number>(); // The absolute UTC timestamp
const isUtc = ref<boolean>(true);
const picked = ref<number>(); // Visual representation ONLY

/** 最近一次由「模型 → 选择器」同步写入的值，用来区分用户输入，避免回环 */
let lastSynced: number | undefined;

let lastMode = isUtc.value;
const refreshText = async (value: number) => {
  lastSynced = value + 1;
  picked.value = value + 1;
  await nextTick();
  lastSynced = value;
  picked.value = value;
};

/**
 * SCENARIO 1: The underlying UTC time changes OR the display mode changes.
 * 更新选择器的显示值；UTC 模式下加上该时刻的时区偏移，让选择器显示 UTC 数字。
 */
watch(
  [time, isUtc],
  ([newUtc, utcMode]) => {
    if (newUtc === undefined || newUtc === null) {
      picked.value = undefined;
      lastSynced = undefined;
      return;
    }

    const visualTime = utcMode ? utcToPickerValue(newUtc) : newUtc;
    if (picked.value === visualTime) {
      // 本地时区恰好是 UTC 时两种模式的值相同，选择器不会重绘输入框；
      // 先后写入两个不同的值，让它按新的格式重新生成文字
      if (utcMode !== lastMode) refreshText(visualTime);
      lastMode = utcMode;
      return;
    }
    lastMode = utcMode;

    lastSynced = visualTime;
    picked.value = visualTime;
  },
  { immediate: true },
);

/**
 * SCENARIO 2: The user manually picks a new date in the UI.
 * we calculate what that means in UTC and update the model.
 */
watch(picked, (newPicked) => {
  if (newPicked === undefined || newPicked === null) {
    time.value = undefined;
    return;
  }
  if (newPicked === lastSynced) {
    // 是我们刚同步进去的显示值，不需要反算
    return;
  }

  const calculatedUtc = isUtc.value ? pickerValueToUtc(newPicked) : newPicked;
  if (calculatedUtc !== time.value) {
    time.value = calculatedUtc;
  }
});
</script>
<style lang="css" scoped>
.epoch-picker {
  width: 230px;
}
</style>
