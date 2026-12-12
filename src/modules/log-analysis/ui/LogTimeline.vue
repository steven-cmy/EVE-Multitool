<script setup lang="ts">
import { computed } from 'vue';
import type { Player } from '../domain/players';
import type { TimelineSeries } from '../domain/analysis';

const props = defineProps<{ series: TimelineSeries; players: Player[]; takenLabel: string; bucketLabel: string }>();

const PALETTE = ['#4cc9f0', '#f4a261', '#90be6d', '#c77dff', '#f9c74f', '#43aa8b', '#f28482', '#8ecae6'];
const W = 600;
const H = 150;

const max = computed(() => Math.max(1, ...[...props.series.out.values()].flat(), ...props.series.taken));
const toPoints = (values: number[]) =>
  values
    .map((v, i) => `${((i + 0.5) / props.series.length) * W},${(H - 2 - (v / max.value) * (H - 8)).toFixed(1)}`)
    .join(' ');

const lines = computed(() =>
  props.players
    .filter((p) => props.series.out.has(p.id))
    .map((p, i) => ({ id: p.id, label: p.label, color: PALETTE[i % PALETTE.length]!, points: toPoints(props.series.out.get(p.id)!) })),
);
const taken = computed(() => toPoints(props.series.taken));
</script>

<template>
  <figure class="log-tl">
    <figcaption>{{ bucketLabel }}</figcaption>
    <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img">
      <polyline v-for="l in lines" :key="l.id" :points="l.points" :stroke="l.color" fill="none" stroke-width="1.5" vector-effect="non-scaling-stroke" />
      <polyline :points="taken" stroke="#e5484d" fill="none" stroke-width="1.5" stroke-dasharray="4 3" vector-effect="non-scaling-stroke" />
    </svg>
    <ul class="log-tl-legend">
      <li v-for="l in lines" :key="l.id"><i :style="{ background: l.color }" />{{ l.label }}</li>
      <li><i style="background: #e5484d" />{{ takenLabel }}</li>
    </ul>
  </figure>
</template>

<style scoped>
.log-tl {
  margin: 0 0 var(--s4);
}
.log-tl figcaption {
  font-size: var(--t-sm);
  color: var(--muted);
  margin-bottom: var(--s2);
}
.log-tl svg {
  width: 100%;
  height: 150px;
  background: var(--panel-2);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.log-tl-legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s4);
  list-style: none;
  margin: var(--s3) 0 0;
  padding: 0;
  font-size: var(--t-sm);
}
.log-tl-legend i {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 6px;
  border-radius: 50%;
}
</style>
