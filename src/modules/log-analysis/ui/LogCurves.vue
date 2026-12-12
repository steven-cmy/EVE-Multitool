<script setup lang="ts">
import { computed, ref } from 'vue';
import type { SecondBin } from '../domain/bins';
import { buildSeries, type DryWarning, type Series, type SeriesKey } from '../domain/energy';

/** 随时间的曲线：伤害 / 维修 / 电容三组，可看全队或单个玩家；电容组会标出毁空的时刻。 */
const props = defineProps<{
  bins?: SecondBin[];
  /** 直接给序列（房间观看端）；给了就不用 bins 与范围选择。 */
  series?: Series;
  /** 序列里没有的曲线（房间不下发承受伤害与收到维修）。 */
  omit?: SeriesKey[];
  dry?: DryWarning[];
  /** 可选的查看范围（玩家或角色）；缺省只看全队。 */
  scopes?: { id: string; label: string; chars: string[] }[];
}>();

const GROUPS: Record<string, SeriesKey[]> = {
  damage: ['dmgOut', 'dmgIn'],
  repair: ['repOut', 'repIn'],
  energy: ['neutOut', 'nosOut', 'capOut', 'neutIn', 'nosIn', 'capIn'],
};
const COLORS: Record<SeriesKey, string> = {
  dmgOut: '#4cc9f0', dmgIn: '#e5484d', repOut: '#90be6d', repIn: '#f9c74f',
  neutOut: '#c77dff', nosOut: '#43aa8b', capOut: '#8ecae6', neutIn: '#f28482', nosIn: '#f4a261', capIn: '#b5a642',
};
const group = ref<keyof typeof GROUPS>('damage');
const windowSec = ref(10);
const scope = ref('team');
const hidden = ref(new Set<SeriesKey>());

const W = 640;
const H = 180;
const chosen = computed(() => props.scopes?.find((s) => s.id === scope.value));
const series = computed(() => {
  if (props.series) return props.series;
  const c = chosen.value;
  const all = props.bins ?? [];
  const bins = c ? all.filter((b) => c.chars.includes(b.char)) : all;
  return buildSeries(bins, windowSec.value);
});
const groupKeys = (g: string) => GROUPS[g].filter((k) => !props.omit?.includes(k));
const keys = computed(() => groupKeys(group.value).filter((k) => !hidden.value.has(k)));
const max = computed(() => Math.max(1, ...keys.value.flatMap((k) => series.value?.values[k] ?? [])));
const span = computed(() => {
  const s = series.value;
  return s ? Math.max(1, (s.values.dmgOut.length - 1) * s.step) : 1;
});
const x = (i: number) => (series.value && series.value.values.dmgOut.length > 1 ? (i / (series.value.values.dmgOut.length - 1)) * W : 0);
const y = (v: number) => H - 3 - (v / max.value) * (H - 10);
const lines = computed(() =>
  keys.value.map((k) => ({ k, color: COLORS[k], points: (series.value?.values[k] ?? []).map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ') })),
);
/** 毁空的时间段（电容组里标红底）。 */
const bands = computed(() => {
  const s = series.value;
  if (!s || group.value !== 'energy') return [];
  const c = chosen.value;
  return (props.dry ?? [])
    .filter((d) => !c || c.chars.includes(d.char))
    .map((d) => {
      const a = ((d.start / 1000 - s.t0) / span.value) * W;
      const b = ((d.end / 1000 - s.t0) / span.value) * W;
      return { x: Math.max(0, a), w: Math.max(3, b - a) };
    })
    .filter((r) => r.x <= W);
});
const clock = (sec: number) => new Date(sec * 1000).toISOString().slice(11, 19);
const hover = ref<number | null>(null);
function onMove(e: MouseEvent) {
  const el = e.currentTarget as HTMLElement;
  const r = el.getBoundingClientRect();
  const n = series.value?.values.dmgOut.length ?? 0;
  hover.value = n > 1 ? Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (n - 1)) : null;
}
const tip = computed(() => {
  const s = series.value;
  const i = hover.value;
  if (!s || i === null) return null;
  return { left: x(i) / W, time: clock(s.t0 + i * s.step), rows: keys.value.map((k) => ({ k, color: COLORS[k], v: s.values[k][i] ?? 0 })) };
});
const fmt = (n: number) => (n >= 100 ? Math.round(n).toLocaleString() : n.toFixed(1));
const unit = computed(() => ({ damage: 'DPS', repair: 'HPS', energy: 'GJ/s' })[group.value as string]);
function toggle(k: SeriesKey) {
  const next = new Set(hidden.value);
  if (next.has(k)) next.delete(k);
  else next.add(k);
  hidden.value = next;
}
</script>

<template>
  <section class="log-curves">
    <div class="log-bar">
      <n-radio-group v-model:value="group" size="small">
        <n-radio-button value="damage">{{ $t('log.curves.group.damage') }}</n-radio-button>
        <n-radio-button value="repair">{{ $t('log.curves.group.repair') }}</n-radio-button>
        <n-radio-button value="energy">{{ $t('log.curves.group.energy') }}</n-radio-button>
      </n-radio-group>
      <n-select v-if="!series && scopes?.length" v-model:value="scope" size="small" style="width: 160px" :options="[{ label: $t('log.curves.team'), value: 'team' }, ...scopes.map((s) => ({ label: s.label, value: s.id }))]" />
      <label v-if="!series" class="log-field">
        <span>{{ $t('log.curves.window') }}</span>
        <n-select v-model:value="windowSec" size="small" style="width: 80px" :options="[5, 10, 30].map((v) => ({ label: `${v} s`, value: v }))" />
      </label>
      <span class="log-note">{{ unit }} · {{ $t('log.curves.max', { n: fmt(max) }) }}</span>
    </div>
    <p v-if="!series" class="log-note">{{ $t('log.curves.empty') }}</p>
    <template v-else>
      <div class="log-chart" @mousemove="onMove" @mouseleave="hover = null">
        <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img" :aria-label="$t(`log.curves.group.${group}`)">
          <rect v-for="(b, i) in bands" :key="i" :x="b.x" y="0" :width="b.w" :height="H" fill="#e5484d" opacity="0.22" />
          <polyline v-for="l in lines" :key="l.k" :points="l.points" :stroke="l.color" fill="none" stroke-width="1.6" vector-effect="non-scaling-stroke" />
        </svg>
        <div v-if="tip" class="log-chart-line" :style="{ left: `${tip.left * 100}%` }" />
        <div v-if="tip" class="log-chart-tip" :class="{ flip: tip.left > 0.6 }" :style="{ left: `${tip.left * 100}%` }">
          <div>{{ tip.time }} UTC</div>
          <div v-for="r in tip.rows" :key="r.k"><i :style="{ background: r.color }" />{{ $t(`log.curves.s.${r.k}`) }} <b>{{ fmt(r.v) }}</b></div>
        </div>
      </div>
      <div class="log-chart-axis"><span>{{ clock(series.t0) }}</span><span>{{ clock(series.t0 + span) }}</span></div>
      <ul class="log-legend">
        <li v-for="k in groupKeys(group)" :key="k" :class="{ off: hidden.has(k) }" @click="toggle(k)">
          <i :style="{ background: COLORS[k] }" />{{ $t(`log.curves.s.${k}`) }}
        </li>
        <li v-if="group === 'energy' && bands.length" class="dry"><i style="background: #e5484d" />{{ $t('log.curves.dry') }}</li>
      </ul>
    </template>
  </section>
</template>
