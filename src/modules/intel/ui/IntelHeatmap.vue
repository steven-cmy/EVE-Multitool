<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{ grid: number[][] }>();
const { locale } = useI18n();

const max = computed(() => Math.max(1, ...props.grid.flat()));
/** 2024-01-01 是周一 */
const days = computed(() => {
  const format = new Intl.DateTimeFormat(locale.value, { weekday: 'short', timeZone: 'UTC' });
  return Array.from({ length: 7 }, (_, i) => format.format(new Date(Date.UTC(2024, 0, 1 + i))));
});
const shade = (count: number) =>
  count
    ? `color-mix(in srgb, var(--accent) ${Math.round(15 + (85 * count) / max.value)}%, transparent)`
    : 'var(--panel-2)';
</script>

<template>
  <table class="intel-heat">
    <thead>
      <tr>
        <th />
        <th v-for="hour in 24" :key="hour">{{ (hour - 1) % 3 === 0 ? hour - 1 : '' }}</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="(row, day) in grid" :key="day">
        <th>{{ days[day] }}</th>
        <td
          v-for="(count, hour) in row"
          :key="hour"
          :style="{ background: shade(count) }"
          :title="`${days[day]} ${String(hour).padStart(2, '0')}:00 — ${count}`"
        />
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
.intel-heat {
  border-collapse: separate;
  border-spacing: 2px;
  width: 100%;
  min-width: 380px;
}
.intel-heat th {
  font-weight: 400;
  font-size: var(--t-xs);
  color: var(--muted);
  text-align: left;
  white-space: nowrap;
}
.intel-heat td {
  height: 18px;
  min-width: 12px;
  border-radius: 1px;
}
</style>
