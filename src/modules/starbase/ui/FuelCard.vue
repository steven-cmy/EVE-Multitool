<template>
  <section class="fuel-card">
    <h2>{{ title }}</h2>
    <TypeLabel :type-id="typeId" :name="name" />
    <dl class="fuel-facts">
      <dt>{{ $t('starbase.fuel.perHour') }}</dt>
      <dd class="num">{{ number(stats.perHour) }}</dd>
      <template v-if="unit === 'day'">
        <dt>{{ $t('starbase.fuel.perDay') }}</dt>
        <dd class="num">{{ number(stats.perHour * 24) }}</dd>
        <dt>{{ $t('starbase.fuel.perMonth') }}</dt>
        <dd class="num">{{ number(stats.perHour * 24 * 30) }}</dd>
      </template>
      <dt>{{ $t('starbase.fuel.capacity') }}</dt>
      <dd class="num">
        {{ number(stats.capacity) }} ·
        {{ duration(Math.floor(stats.capacity / stats.perHour)) }}
      </dd>
    </dl>
    <div class="fuel-inputs">
      <label>
        <span>{{ $t('starbase.fuel.amount') }}</span>
        <n-input-number
          size="small"
          :value="stats.amount"
          :min="0"
          :max="100000000"
          :precision="0"
          :step="stats.perHour"
          :update-value-on-input="false"
          @update:value="(value: number | null) => emit('amount', value ?? undefined)"
        />
      </label>
      <label>
        <span>{{ $t(unit === 'day' ? 'starbase.fuel.days' : 'starbase.fuel.hours') }}</span>
        <n-input-number
          size="small"
          :value="time"
          :min="0"
          :max="100000"
          :precision="unit === 'day' ? 2 : 0"
          :update-value-on-input="false"
          @update:value="setTime"
        />
      </label>
      <n-button size="small" @click="emit('amount', undefined)">{{
        $t('starbase.fuel.fill')
      }}</n-button>
    </div>
    <p class="fuel-result" role="status">
      <strong>{{ duration(stats.hours) }}</strong>
      <span class="muted num"> · {{ number(stats.volume, 1) }} / {{ number(bay) }} m³</span>
    </p>
    <p v-if="stats.leftover" class="muted fuel-small">
      {{ $t('starbase.fuel.leftover', { count: number(stats.leftover) }) }}
    </p>
    <p v-if="stats.overCapacity" class="fuel-small fuel-over">
      {{ $t('starbase.fuel.over', { count: Math.ceil(stats.volume / bay - 1e-9) }) }}
    </p>
    <slot />
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { amountForHours, type FuelStats } from '../domain/stats';
import { useStarbase } from './useStarbase';

/** 燃料块和锶包合物共用：数量和时长两个输入框互相换算，不填数量就按装满算 */
const props = defineProps<{
  title: string;
  typeId: number;
  name: string;
  stats: FuelStats;
  bay: number;
  unit: 'day' | 'hour';
}>();
const emit = defineEmits<{ amount: [value: number | undefined] }>();
const { number, duration } = useStarbase();

const unitHours = computed(() => (props.unit === 'day' ? 24 : 1));
const time = computed(() => Number((props.stats.hours / unitHours.value).toFixed(2)));
const setTime = (value: number | null) => {
  // 失去焦点时组件会把没改过的值再报一次，不能因此改掉数量
  if (value === time.value) return;
  emit(
    'amount',
    value === null ? undefined : amountForHours(value * unitHours.value, props.stats.perHour),
  );
};
</script>

<style scoped>
.fuel-card {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-width: 0;
}
.fuel-card h2 {
  margin: 0;
  font-size: var(--t-md);
}
.fuel-facts {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--s1) var(--s5);
  margin: 0;
}
.fuel-facts dt {
  color: var(--muted);
}
.fuel-facts dd {
  margin: 0;
}
.fuel-inputs {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--s4);
}
.fuel-inputs label {
  display: flex;
  flex: 1 1 120px;
  flex-direction: column;
  gap: var(--s1);
  color: var(--muted);
  font-size: var(--t-sm);
}
.fuel-card p {
  margin: 0;
}
.fuel-small {
  font-size: var(--t-sm);
}
.fuel-over {
  color: var(--danger);
}
</style>
