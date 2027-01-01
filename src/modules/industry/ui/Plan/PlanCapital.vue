<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
/** 资金占用：已经付出、还没靠出售收回的钱，随时间压在哪里；横轴和甘特图一样从开始算起 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { CAPITAL_KINDS, capitalAt, type CapitalKind, type CapitalPoint, type CapitalResult } from '@/modules/industry/domain/plan/capital';
import { timeTicks } from '@/modules/industry/domain/plan/gantt';
import { formatJobDuration } from '@/modules/industry/ui/format';
import { formatCompactPrice } from '@/shared/price/format';
import PriceText from '@/shared/price/PriceText.vue';
import PlanBuyEvery from './PlanBuyEvery.vue';
import './planCharts.css';

const props = defineProps<{
  capital?: CapitalResult;
  loading: boolean;
  /** 执行中时画出现在的位置 */
  now?: number;
}>();
const sellDays = defineModel<number | undefined>('sellDays');
const buyEvery = defineModel<number>('buyEvery', { required: true });
const i18n = useI18n();

const HEIGHT = 260;
const [TOP, BOTTOM, LEFT] = [18, 24, 58];
const box = ref<HTMLElement>();
const width = ref(800);
let observer: ResizeObserver | undefined;
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    if (entry) width.value = entry.contentRect.width;
  });
  if (box.value) observer.observe(box.value);
});
onBeforeUnmount(() => observer?.disconnect());

const span = computed(() => Math.max(1, props.capital ? props.capital.end - props.capital.start : 1));
const plotWidth = computed(() => Math.max(120, width.value - LEFT - 12));
const x = (at: number) => LEFT + ((at - (props.capital?.start ?? 0)) / span.value) * plotWidth.value;
/** 纵轴取整到 1、2、5 的倍数 */
const step = computed(() => {
  const raw = Math.max(1, props.capital?.peak.total ?? 1) / 4;
  const base = 10 ** Math.floor(Math.log10(raw));
  return base * ([1, 2, 5, 10].find((factor) => factor * base >= raw) ?? 10);
});
const top = computed(() => step.value * Math.max(1, Math.ceil((props.capital?.peak.total ?? 1) / step.value)));
const y = (value: number) => TOP + (1 - value / top.value) * (HEIGHT - TOP - BOTTOM);
const rows = computed(() => Array.from({ length: Math.round(top.value / step.value) + 1 }, (_, index) => index * step.value));
const ticks = computed(() => timeTicks(span.value / 1000, Math.floor(plotWidth.value / 80)));
const tickLabel = (seconds: number) => {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.round((seconds % 86_400) / 3600);
  return days > 0 ? `${days}D${hours > 0 ? ` ${hours}h` : ''}` : `${hours}h`;
};
const kinds = computed(() => CAPITAL_KINDS.filter((kind) => props.capital?.points.some((point) => point.parts[kind] > 0)));

/** 一层一层叠上去的阶梯形 */
const layers = computed(() => {
  const capital = props.capital;
  if (!capital) return [];
  const base = capital.points.map(() => 0);
  return kinds.value.map((kind) => {
    const under = [...base];
    capital.points.forEach((point, index) => (base[index]! += point.parts[kind]));
    const edge = (values: readonly number[]) =>
      capital.points.flatMap((point, index) => {
        const next = capital.points[index + 1]?.at ?? capital.end;
        return [`${x(point.at)},${y(values[index]!)}`, `${x(next)},${y(values[index]!)}`];
      });
    return { kind, points: [...edge(base), ...edge(under).reverse()].join(' ') };
  });
});

const since = (at: number) => formatJobDuration((at - (props.capital?.start ?? 0)) / 1000);
const label = (kind: CapitalKind) => i18n.t(`plan.capital.kind.${kind}`);
const percent = (value: number | undefined, digits = 1) => (value === undefined ? '—' : `${(value * 100).toFixed(digits)}%`);

// ---- 指着看 ----
const hover = ref<{ at: number; point: CapitalPoint }>();
const onMove = (event: PointerEvent) => {
  const capital = props.capital;
  if (!capital || !box.value) return;
  const at = capital.start + ((event.clientX - box.value.getBoundingClientRect().left - LEFT) / plotWidth.value) * span.value;
  const inside = Math.min(capital.end, Math.max(capital.start, at));
  const point = capitalAt(capital.points, inside);
  hover.value = point && { at: inside, point };
};
const tipLeft = computed(() => (hover.value ? Math.min(Math.max(0, width.value - 210), x(hover.value.at) + 12) : 0));

/** 表格：每个刻度和最高点各一行 */
const table = computed(() => {
  const capital = props.capital;
  if (!capital) return [];
  const times = [...ticks.value.map((seconds) => capital.start + seconds * 1000), capital.peak.at, capital.end];
  return [...new Set(times)].sort((a, b) => a - b).flatMap((at) => {
    const point = capitalAt(capital.points, at);
    return point ? [{ at, point, peak: at === capital.peak.at }] : [];
  });
});
</script>

<template>
  <div class="plan-charts plan-capital">
    <div class="bp-row plan-capital-head">
      <label class="bp-field">
        <span>{{ i18n.t('plan.capital.sellDays') }}</span>
        <n-input-number
          :value="sellDays ?? null"
          :min="0"
          size="small"
          clearable
          style="width: 150px"
          :placeholder="i18n.t('plan.capital.sellNone')"
          @update:value="(value: number | null) => (sellDays = value ?? undefined)"
        />
      </label>
      <PlanBuyEvery v-if="now === undefined" v-model="buyEvery" />
      <p class="bp-note">{{ i18n.t(sellDays === undefined ? 'plan.capital.sellAsk' : 'plan.capital.sellNote') }}</p>
    </div>
    <n-skeleton v-if="loading" text :repeat="4" />
    <p v-else-if="!capital" class="bp-note">{{ i18n.t('plan.capital.unknown') }}</p>
    <dl v-if="!loading && capital" class="plan-capital-stats">
      <div>
        <dt>{{ i18n.t('plan.capital.peak') }}</dt>
        <dd><PriceText inline compact :value="capital.peak.total" /></dd>
        <small class="bp-note">{{ i18n.t('plan.capital.after', { time: since(capital.peak.at) }) }}</small>
      </div>
      <div>
        <dt>{{ i18n.t('plan.capital.average') }}</dt>
        <dd><PriceText inline compact :value="capital.average" /></dd>
      </div>
      <div>
        <dt>{{ i18n.t('plan.capital.payback') }}</dt>
        <dd>{{ capital.payback === undefined ? '—' : formatJobDuration(capital.payback) }}</dd>
        <small v-if="capital.payback !== undefined && capital.profit < 0" class="bp-note">{{ i18n.t('plan.capital.loss') }}</small>
        <small v-else-if="!Number.isFinite(capital.profit)" class="bp-note">{{ i18n.t('plan.noSell.need') }}</small>
      </div>
      <div>
        <dt>{{ i18n.t('plan.capital.yield') }}</dt>
        <dd :class="{ 'is-negative': (capital.yield ?? 0) < 0 }">{{ percent(capital.yield) }}</dd>
        <small class="bp-note">{{ i18n.t('plan.capital.perDay', { n: percent(capital.yieldPerDay, 2) }) }}</small>
      </div>
    </dl>

    <ul v-if="capital" class="plan-capital-keys">
      <li v-for="kind in kinds" :key="kind"><i :class="`is-${kind}`" />{{ label(kind) }}</li>
    </ul>
    <div ref="box" class="plan-capital-chart" @pointermove="onMove" @pointerdown="onMove" @pointerleave="hover = undefined">
      <svg v-if="capital" :width="width" :height="HEIGHT" role="img" :aria-label="i18n.t('plan.capital.chart', { peak: formatCompactPrice(capital.peak.total), time: since(capital.peak.at) })">
        <g v-for="value in rows" :key="value" class="plan-capital-grid">
          <line :x1="LEFT" :x2="LEFT + plotWidth" :y1="y(value)" :y2="y(value)" />
          <text :x="LEFT - 6" :y="y(value) + 4" text-anchor="end">{{ formatCompactPrice(value) }}</text>
        </g>
        <text v-for="tick in ticks" :key="tick" class="plan-capital-tick" :x="x(capital.start + tick * 1000)" :y="HEIGHT - 6">{{ tickLabel(tick) }}</text>
        <polygon v-for="layer in layers" :key="layer.kind" :points="layer.points" :class="`is-${layer.kind}`" />
        <g class="plan-capital-peak">
          <circle :cx="x(capital.peak.at)" :cy="y(capital.peak.total)" r="4" />
        </g>
        <line v-if="now !== undefined && now > capital.start && now < capital.end" class="plan-capital-now" :x1="x(now)" :x2="x(now)" :y1="TOP" :y2="HEIGHT - BOTTOM" />
        <text v-if="now !== undefined && now > capital.start && now < capital.end" class="plan-capital-tick" :x="x(now) + 4" :y="TOP - 5">{{ i18n.t('plan.capital.now') }}</text>
        <line v-if="hover" class="plan-capital-cross" :x1="x(hover.at)" :x2="x(hover.at)" :y1="TOP" :y2="HEIGHT - BOTTOM" />
      </svg>
      <div v-if="hover" class="plan-capital-tip" :style="{ left: `${tipLeft}px` }">
        <strong>{{ since(hover.at) }}</strong>
        <span v-for="kind in [...kinds].reverse()" :key="kind"><i :class="`is-${kind}`" />{{ label(kind) }}<b class="num">{{ formatCompactPrice(hover.point.parts[kind]) }}</b></span>
        <span class="plan-capital-sum">{{ i18n.t('plan.pile.total') }}<b class="num">{{ formatCompactPrice(hover.point.total) }}</b></span>
      </div>
    </div>
    <p v-if="capital" class="bp-note">{{ $t('help.calc') }}<HelpHint :label="$t('help.calc')"><p>{{ i18n.t('plan.capital.note') }}</p><p>{{ i18n.t(buyEvery > 0 ? 'plan.stage.noteEvery' : 'plan.stage.noteOnce', { n: buyEvery }) }}</p></HelpHint></p>
    <details v-if="capital">
      <summary class="bp-note">{{ i18n.t('plan.capital.table') }}</summary>
      <div class="bp-table-wrap">
        <table class="bp-table">
          <thead>
            <tr>
              <th>{{ i18n.t('plan.capital.time') }}</th>
              <th v-for="kind in kinds" :key="kind" class="num">{{ label(kind) }}</th>
              <th class="num">{{ i18n.t('plan.pile.total') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in table" :key="row.at">
              <td>{{ since(row.at) }}<template v-if="row.peak"> · {{ i18n.t('plan.capital.peak') }}</template></td>
              <td v-for="kind in kinds" :key="kind" class="num">{{ formatCompactPrice(row.point.parts[kind]) }}</td>
              <td class="num">{{ formatCompactPrice(row.point.total) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </div>
</template>

<style scoped>
.plan-capital {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
}
.plan-capital-head {
  align-items: flex-end;
}
.plan-capital-head .bp-note {
  flex: 1 1 220px;
  margin: 0;
}
.plan-capital-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: var(--s2) var(--s4);
  margin: 0;
}
.plan-capital-stats dt {
  color: var(--text-soft);
  font-size: var(--t-sm);
}
.plan-capital-stats dd {
  margin: 0;
  font-size: var(--t-lg, 17px);
  font-weight: 600;
}
.plan-capital-stats dd.is-negative {
  color: var(--danger);
}
.plan-capital-keys {
  display: flex;
  flex-wrap: wrap;
  gap: 2px var(--s4);
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--text-soft);
  font-size: var(--t-sm);
}
.plan-capital-keys i,
.plan-capital-tip i {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 6px;
  border-radius: 2px;
  background: var(--fill);
}
.plan-capital-chart {
  position: relative;
  min-width: 0;
  touch-action: pan-y;
}
.plan-capital-chart svg {
  display: block;
  max-width: 100%;
}
.plan-capital-chart polygon {
  fill: var(--fill);
}
.plan-capital-grid line {
  stroke: var(--line-soft);
}
.plan-capital-grid text,
.plan-capital-tick {
  fill: var(--muted);
  font-size: 11px;
}
.plan-capital-peak circle {
  fill: var(--text);
  stroke: var(--panel);
  stroke-width: 2;
}
.plan-capital-now {
  stroke: var(--text);
  stroke-dasharray: 4 3;
}
.plan-capital-cross {
  stroke: var(--text-soft);
}
.plan-capital-tip {
  position: absolute;
  top: 8px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 200px;
  box-sizing: border-box;
  padding: var(--s2);
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  background: var(--panel);
  font-size: var(--t-sm);
  pointer-events: none;
}
.plan-capital-tip span {
  display: flex;
  align-items: center;
}
.plan-capital-tip b {
  margin-left: auto;
}
.plan-capital-sum {
  border-top: 1px solid var(--line-soft);
}
summary {
  cursor: pointer;
}
</style>
