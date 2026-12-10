<template>
  <n-tooltip trigger="hover">
    <template #trigger>
      <span
        class="sensor-icon"
        :class="`sensor-${type}`"
        role="img"
        tabindex="0"
        :aria-label="label"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="6.5" />
          <circle cx="8" cy="8" r="3" />
          <path d="M8 8 L13 3.4" />
        </svg>
      </span>
    </template>
    {{ label }}
  </n-tooltip>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

/** 感应强度的信号类型图标（雷达/光雷达/磁力/引力），装配面板和物品详情页共用 */
const props = defineProps<{ type: 'radar' | 'ladar' | 'magnetometric' | 'gravimetric' }>();
const i18n = useI18n();
const label = computed(() => i18n.t(`fitting.sensors.${props.type}`));
</script>

<style scoped>
.sensor-icon {
  display: inline-block;
  width: 14px;
  height: 14px;
  margin-right: 4px;
  vertical-align: -2px;
  cursor: help;
}

.sensor-icon svg {
  width: 100%;
  height: 100%;
  fill: none;
  stroke: currentcolor;
  stroke-width: 1.4;
  stroke-linecap: round;
}

/* 信号类型对应的种族颜色：雷达 艾玛、光雷达 米玛塔尔、磁力 盖伦特、引力 加达里 */
.sensor-radar {
  color: #e3bd5a;
}

.sensor-ladar {
  color: #d0604a;
}

.sensor-magnetometric {
  color: #5fb878;
}

.sensor-gravimetric {
  color: #5aa7e0;
}
</style>
