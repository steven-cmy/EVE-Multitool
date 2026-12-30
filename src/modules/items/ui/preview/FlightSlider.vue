<template>
  <div class="flight" :style="{ '--at': `${ratio}` }">
    <div class="flight-now">
      <span>{{ label }}</span>
    </div>
    <input
      type="range"
      :min="low"
      :max="high"
      step="any"
      :value="placeOf(value)"
      :aria-label="$t('types.preview.motion')"
      :aria-valuetext="label"
      data-test="preview-flight-slider"
      @input="drag"
      @keydown="press"
    />
    <div class="flight-marks" aria-hidden="true">
      <i v-if="ends.docks" :style="{ left: `${place(CRUISE[0])}%` }" />
      <i v-if="ends.warps" :style="{ left: `${place(CRUISE[1])}%` }" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { CRUISE, dragFlight, type FlightEnds, keyFlight, placeOf } from './flight';
import type { Flight } from './ModelScene';

/** 停靠、航速、跃迁一根滑杆 */
const props = defineProps<{ value: Flight; ends: FlightEnds }>();
const emit = defineEmits<{ update: [flight: Flight] }>();
const { t } = useI18n();

const low = computed(() => (props.ends.docks ? 0 : CRUISE[0]));
const high = computed(() => (props.ends.warps ? 100 : CRUISE[1]));
const place = (at: number) => ((at - low.value) / (high.value - low.value)) * 100;
const ratio = computed(() => place(placeOf(props.value)) / 100);
const label = computed(() =>
  typeof props.value === 'number' && props.value > 0
    ? t('types.preview.flights.speed', { percent: Math.round(props.value * 100) })
    : t(`types.preview.flights.${props.value === 0 ? 'still' : props.value}`),
);

const drag = ({ target }: Event) => {
  const input = target as HTMLInputElement;
  const to = dragFlight(props.value, Number(input.value), props.ends);
  // 没过阻力时滑块留在原来的地方
  input.value = String(placeOf(to));
  if (to !== props.value) emit('update', to);
};
const press = (event: KeyboardEvent) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const to = keyFlight(props.value, event.key, event.repeat, props.ends);
  if (to === undefined) return;
  event.preventDefault();
  if (to !== props.value) emit('update', to);
};
</script>

<style scoped>
.flight {
  position: relative;
  width: 220px;
  max-width: 100%;
}

.flight-now {
  font-size: var(--t-sm);
  font-variant-numeric: tabular-nums;
}

.flight input {
  --thumb: 16px;
  /* 滑块中心到左边多远 */
  --fill: calc(var(--thumb) / 2 + (100% - var(--thumb)) * var(--at));
  --track: linear-gradient(
    to right,
    var(--accent) var(--fill),
    rgb(120 132 152 / 0.45) var(--fill)
  );

  display: block;
  width: 100%;
  height: 28px;
  margin: 0;
  background: none;
  cursor: pointer;
  appearance: none;
}

.flight input::-webkit-slider-runnable-track {
  height: 4px;
  background: var(--track);
  border-radius: 2px;
}

.flight input::-moz-range-track {
  height: 4px;
  background: var(--track);
  border-radius: 2px;
}

.flight input::-webkit-slider-thumb {
  width: var(--thumb);
  height: var(--thumb);
  margin-top: -6px;
  background: #fff;
  border: 0;
  border-radius: 50%;
  appearance: none;
}

.flight input::-moz-range-thumb {
  width: var(--thumb);
  height: var(--thumb);
  background: #fff;
  border: 0;
  border-radius: 50%;
}

.flight input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/* 停靠、跃迁前的刻度，和滑块中心能到的范围对齐 */
.flight-marks {
  position: absolute;
  right: 8px;
  bottom: 8px;
  left: 8px;
  height: 12px;
  pointer-events: none;
}

.flight-marks i {
  position: absolute;
  width: 2px;
  height: 12px;
  background: rgb(200 208 220 / 0.7);
  transform: translateX(-50%);
}
</style>
