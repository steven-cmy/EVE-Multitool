<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { formatJobDuration } from '@/modules/industry/ui/format';
import { relatedJobs, timeTicks, type Gantt, type GanttBar, type GanttLane } from '@/modules/industry/domain/plan/gantt';
import type { CapitalResult } from '@/modules/industry/domain/plan/capital';
import { jobItem } from '@/modules/industry/domain/plan/resolve';
import type { FreightLeg } from '@/modules/industry/domain/plan/freight';
import type { CrewMember } from '@/modules/industry/domain/plan/assign';
import { formatCompactPrice } from '@/shared/price/format';
import './planCharts.css';

/**
 * 甘特图：每行一个角色的一个槽位，横轴是从现在起的时间。
 * ◆ 是关键任务（晚了整份计划就晚），后面的细线是还能晚多久；点任务看它的前后依赖。
 */
const props = defineProps<{
  gantt?: Gantt;
  members: readonly CrewMember[];
  nameOf: (typeID: number) => string;
  /** 每一段路：运法和起止星系 */
  legs: readonly FreightLeg[];
  /** 行星上的生产从什么时候到什么时候 */
  planets?: { start: number; end: number };
  systemName: (systemID: number) => string;
  /** 占用的资金，画在同一条时间轴上 */
  capital?: CapitalResult;
  now: number;
  /** 各成品要求完工的时间，离现在多少秒 */
  dues?: readonly { typeID: number; at: number; label: string; late: boolean }[];
}>();
const focus = defineModel<number>('focus');
const i18n = useI18n();

const ROW = 34;
const AXIS = 28;
const MONEY = 46;
const BAR = 22;

// ---- 大小 ----
const scroller = ref<HTMLElement>();
const room = ref(900);
const labelWidth = computed(() => (room.value < 620 ? 96 : 190));
const zoom = ref(1);
let observer: ResizeObserver | undefined;
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    if (entry) room.value = entry.contentRect.width;
  });
  if (scroller.value) observer.observe(scroller.value);
});
onBeforeUnmount(() => observer?.disconnect());

const lanes = computed(() => props.gantt?.lanes ?? []);
const span = computed(() => Math.max(1, props.gantt?.delivered ?? 0, props.planets?.end ?? 0, ...lanes.value.map((lane) => lane.busy)));
const plotWidth = computed(() => Math.max(240, room.value - labelWidth.value - 16) * zoom.value);
const x = (seconds: number) => (seconds / span.value) * plotWidth.value;
const flags = computed(() => (props.dues ?? []).filter((due) => due.at <= span.value));
const ticks = computed(() => timeTicks(span.value, Math.floor(plotWidth.value / 90)));
const tickLabel = (seconds: number) => {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.round((seconds % 86_400) / 3600);
  return days > 0 ? `${days}D${hours > 0 ? ` ${hours}h` : ''}` : `${hours}h`;
};

// ---- 行 ----
const memberName = (id: string) => props.members.find((member) => member.id === id)?.name ?? '—';
const laneLabel = (lane: GanttLane) => `${i18n.t(`plan.crew.pool.${lane.pool}`)} ${lane.slot + 1}`;
/** 运输排在最上面，一段路一行 */
const trips = computed(() =>
  (props.gantt?.legs ?? []).flatMap((bar) => {
    const leg = props.legs.find((entry) => entry.key === bar.key);
    if (!leg) return [];
    const name = `${props.systemName(leg.from)} → ${props.systemName(leg.to)}`;
    const text = [
      `${bar.critical ? '◆ ' : ''}${i18n.t(`plan.freight.kind.${leg.kind}`)} · ${name}`,
      i18n.t(`plan.freight.mode.${leg.estimate.mode}`),
    ].join('\n');
    const parts = bar.parts.map((part) => ({ ...part, text: `${text}\n${formatJobDuration(part.start)} → ${formatJobDuration(part.end)}` }));
    return [{ ...bar, parts, leg, name, text }];
  }),
);
const HEAD = computed(() => AXIS + (money.value ? MONEY : 0));
/** 规划时从现在算起；执行中只画现在以后的 */
const money = computed(() => {
  const { capital } = props;
  if (!capital || !(capital.peak.total > 0)) return undefined;
  const from = Math.max(capital.start, props.now);
  const shown = capital.points.filter((point, index) => (capital.points[index + 1]?.at ?? Infinity) > from && (point.at - from) / 1000 <= span.value);
  if (!shown.length) return undefined;
  const peak = Math.max(...shown.map((point) => point.total));
  const level = (total: number) => AXIS + 4 + (1 - total / peak) * (MONEY - 8);
  const at = (time: number) => x(Math.min(span.value, Math.max(0, (time - from) / 1000)));
  const line = shown.flatMap((point, index) => [`${at(point.at)},${level(point.total)}`, `${at(shown[index + 1]?.at ?? Infinity)},${level(point.total)}`]);
  const base = AXIS + MONEY - 4;
  return { peak, path: `0,${base} ${line.join(' ')} ${x(span.value)},${base}` };
});
const topOf = (row: number) => HEAD.value + (trips.value.length + (props.planets ? 1 : 0) + row) * ROW;
const planetText = computed(() => props.planets && `${i18n.t('plan.supply.planetary')}\n${formatJobDuration(props.planets.start)} → ${formatJobDuration(props.planets.end)}`);
const height = computed(() => topOf(lanes.value.length));
const laneOf = computed(() => new Map(lanes.value.flatMap((lane, index) => lane.bars.map((bar) => [bar.job.key, index] as const))));
const many = computed(() => new Set(lanes.value.map((lane) => lane.memberId)).size > 1);

// ---- 选中 ----
const activeKey = ref<string>();
watch(focus, (typeID) => {
  if (activeKey.value && props.gantt?.bars.get(activeKey.value)?.job.typeID !== typeID) activeKey.value = undefined;
});
const picked = computed(() => {
  const gantt = props.gantt;
  if (!gantt || focus.value === undefined) return [];
  const all = [...gantt.bars.values()].filter((bar) => bar.job.typeID === focus.value);
  const one = activeKey.value ? all.filter((bar) => bar.job.key === activeKey.value) : [];
  return one.length ? one : all;
});
const related = computed(() =>
  picked.value.length && props.gantt
    ? relatedJobs(
        props.gantt.links,
        picked.value.map((bar) => bar.job.key),
      )
    : undefined,
);
const pick = (bar: GanttBar) => {
  if (activeKey.value === bar.job.key) {
    activeKey.value = undefined;
    focus.value = undefined;
    return;
  }
  focus.value = bar.job.typeID;
  activeKey.value = bar.job.key;
};

/** 没选中时只画关键路径，选中后画它的全部前后依赖，免得线太多看不清 */
const links = computed(() => {
  const gantt = props.gantt;
  if (!gantt) return [];
  const curve = (x1: number, y1: number, x2: number, y2: number) => {
    const bend = Math.max(14, Math.min(60, (x2 - x1) / 2));
    return `M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`;
  };
  const middle = (key: string) => topOf(laneOf.value.get(key)!) + ROW / 2;
  // 等货的任务：没选中时只画一送到就开工的关键任务
  const arrivals = trips.value.flatMap((trip, row) =>
    trip.waiting.flatMap((key) => {
      const bar = gantt.bars.get(key)!;
      const critical = trip.critical && bar.critical && trip.parts.some((part) => Math.abs(bar.start - part.end) < 1);
      // 等的是开工前最后送到的那一批
      const from = Math.max(...trip.parts.map((part) => part.end).filter((end) => end <= bar.start + 1));
      if (!Number.isFinite(from) || !(related.value ? related.value.has(key) : critical)) return [];
      return [{ key: `${trip.key}>${key}`, critical, path: curve(x(from), HEAD.value + row * ROW + ROW / 2, x(bar.start), middle(key)) }];
    }),
  );
  const between = gantt.links
    .filter((link) => (related.value ? related.value.has(link.from) && related.value.has(link.to) : link.critical))
    .map((link) => {
      const [from, to] = [gantt.bars.get(link.from)!, gantt.bars.get(link.to)!];
      return { key: `${link.from}>${link.to}`, critical: link.critical, path: curve(x(from.end), middle(link.from), x(to.start), middle(link.to)) };
    });
  return [...arrivals, ...between];
});

/** 拷贝和发明的产物和制造同名，前面加上活动 */
const barName = (bar: GanttBar) =>
  bar.job.kind === 'copying' || bar.job.kind === 'invention'
    ? `${i18n.t(`plan.activity.${bar.job.kind}`)} · ${props.nameOf(jobItem(bar.job))}`
    : props.nameOf(bar.job.typeID);
/** 拷贝任务数的是张数，其余是流程数 */
const sizeOf = ({ job }: GanttBar) => {
  const amount = job.runs.toLocaleString(i18n.locale.value);
  return job.kind === 'copying' ? i18n.t('plan.copy.n', { n: amount }) : i18n.t('plan.tree.runs', { runs: amount });
};
/** 余量的线画到同一槽位的下一个任务为止 */
const slackWidth = (lane: GanttLane, at: number) => {
  const bar = lane.bars[at]!;
  const next = lane.bars[at + 1];
  return Math.max(0, x(Math.min(bar.slack, next ? next.start - bar.end : Infinity)) - 2);
};

const title = (bar: GanttBar) =>
  [
    `${bar.critical ? '◆ ' : ''}${props.nameOf(jobItem(bar.job))}`,
    `${i18n.t(`plan.activity.${bar.job.kind}`)} · ${sizeOf(bar)}`,
    `${memberName(bar.memberId)} · ${formatJobDuration(bar.start)} → ${formatJobDuration(bar.end)}`,
    slackText(bar),
    waitText(bar),
  ]
    .filter(Boolean)
    .join('\n');
const slackText = (bar: GanttBar) =>
  bar.critical ? i18n.t('plan.gantt.critical') : i18n.t('plan.gantt.slack', { time: formatJobDuration(bar.slack) });
const waitText = (bar: GanttBar) => (bar.wait > 0 ? i18n.t('plan.gantt.wait', { time: formatJobDuration(bar.wait) }) : '');

const bars = computed(() => [...(props.gantt?.bars.values() ?? [])].sort((a, b) => a.start - b.start || a.end - b.end));
/** 下面的清单：选中时列它的任务，否则列关键任务 */
const listed = computed(() => (picked.value.length ? picked.value : bars.value.filter((bar) => bar.critical)));
const waiting = computed(() => bars.value.filter((bar) => bar.wait > 0).length);
const kinds = computed(() => (['manufacturing', 'reaction', 'science'] as const).filter((pool) => lanes.value.some((lane) => lane.pool === pool)));
</script>

<template>
  <div class="plan-charts plan-gantt">
    <div class="plan-gantt-bar">
      <span v-if="gantt && bars.length" class="plan-gantt-sum">
        {{ i18n.t('plan.gantt.sum', { time: formatJobDuration(gantt.makespan), jobs: bars.length, critical: bars.filter((bar) => bar.critical).length }) }}
        <template v-if="gantt.delivered > gantt.makespan"> {{ i18n.t('plan.freight.delivered') }} {{ formatJobDuration(gantt.delivered) }}</template>
        <template v-if="waiting"> {{ i18n.t('plan.gantt.waiting', { n: waiting }) }}</template>
      </span>
      <n-button-group size="tiny" class="plan-gantt-zoom">
        <n-button :disabled="zoom <= 1" :aria-label="i18n.t('plan.flow.zoomOut')" @click="zoom = Math.max(1, zoom / 1.5)">−</n-button>
        <n-button @click="zoom = 1">{{ i18n.t('plan.flow.fit') }}</n-button>
        <n-button :disabled="zoom >= 20" :aria-label="i18n.t('plan.flow.zoomIn')" @click="zoom = Math.min(20, zoom * 1.5)">+</n-button>
      </n-button-group>
    </div>
    <ul class="plan-gantt-keys">
      <li v-for="kind in kinds" :key="kind"><i :class="`is-${kind}`" />{{ i18n.t(`plan.crew.pool.${kind}`) }}</li>
      <li v-if="trips.length"><i class="is-freight" />{{ i18n.t('plan.tabs.freight') }}</li>
      <li v-if="planets"><i class="is-planetary" />{{ i18n.t('plan.supply.planetary') }}</li>
      <li>◆ {{ i18n.t('plan.gantt.keyCritical') }}</li>
      <li><i class="is-slack" />{{ i18n.t('plan.gantt.keySlack') }}</li>
      <li v-if="flags.length">⚑ {{ i18n.t('plan.goal.due') }}</li>
      <li v-if="lanes.some((lane) => lane.busy > 0)"><i class="is-busy" />{{ i18n.t('plan.gantt.keyBusy') }}</li>
    </ul>

    <n-alert v-if="gantt?.unassigned.length" type="warning" :bordered="false">{{
      i18n.t('plan.gantt.unassigned', { n: gantt.unassigned.length, names: [...new Set(gantt.unassigned.map((job) => nameOf(job.typeID)))].join(', ') })
    }}</n-alert>

    <div ref="scroller" class="plan-gantt-scroll">
      <div v-if="lanes.length || planets" class="plan-gantt-stage" :style="{ width: `${labelWidth + plotWidth + 16}px`, height: `${height}px` }">
        <div class="plan-gantt-labels" :style="{ width: `${labelWidth}px`, paddingTop: `${AXIS}px` }">
          <div v-if="money" :style="{ height: `${MONEY}px` }" :title="i18n.t('plan.capital.note')">
            <span>{{ i18n.t('plan.views.capital') }}</span>
            <small>{{ i18n.t('plan.capital.peak') }} {{ formatCompactPrice(money.peak) }}</small>
          </div>
          <div v-for="trip in trips" :key="trip.key" :style="{ height: `${ROW}px` }" :title="trip.text">
            <span>{{ i18n.t(`plan.freight.kind.${trip.leg.kind}`) }}</span>
            <small>{{ trip.name }}</small>
          </div>
          <div v-if="planets" :style="{ height: `${ROW}px` }" :title="planetText">
            <span>{{ i18n.t('plan.supply.planetary') }}</span>
          </div>
          <div v-for="lane in lanes" :key="lane.key" :style="{ height: `${ROW}px` }" :title="`${memberName(lane.memberId)} · ${laneLabel(lane)}`">
            <span>{{ laneLabel(lane) }}</span>
            <small v-if="many">{{ memberName(lane.memberId) }}</small>
          </div>
        </div>
        <div class="plan-gantt-plot" :style="{ left: `${labelWidth}px`, width: `${plotWidth}px` }">
          <div v-for="tick in ticks" :key="tick" class="plan-gantt-tick" :style="{ left: `${x(tick)}px` }">
            <span>{{ tickLabel(tick) }}</span>
          </div>
          <div v-for="flag in flags" :key="flag.typeID" class="plan-gantt-due" :class="{ 'is-late': flag.late }" :style="{ left: `${x(flag.at)}px` }" :title="flag.label" role="img" :aria-label="flag.label"><span>⚑</span></div>
          <div v-for="(lane, index) in lanes" :key="lane.key" class="plan-gantt-lane" :style="{ top: `${topOf(index)}px`, height: `${ROW}px` }">
            <i
              v-if="lane.busy > 0"
              class="plan-gantt-busy"
              :style="{ width: `${x(lane.busy)}px`, height: `${BAR}px` }"
              :title="i18n.t('plan.gantt.busy', { time: formatJobDuration(lane.busy) })"
            />
          </div>
          <svg v-if="money" class="plan-gantt-money" :width="plotWidth" :height="HEAD" aria-hidden="true"><polygon :points="money.path" /></svg>
          <svg class="plan-gantt-links" :width="plotWidth" :height="height" aria-hidden="true">
            <path v-for="link in links" :key="link.key" :d="link.path" :class="{ 'is-critical': link.critical }" />
          </svg>
          <div
            v-if="planets"
            class="plan-gantt-job plan-gantt-trip is-planetary"
            :style="{
              left: `${x(planets.start)}px`,
              top: `${topOf(-1) + (ROW - BAR) / 2}px`,
              width: `${Math.max(6, x(planets.end - planets.start) - 2)}px`,
              height: `${BAR}px`,
            }"
            :title="planetText"
            role="img"
            :aria-label="planetText"
          >
            <span>{{ formatJobDuration(planets.end - planets.start) }}</span>
          </div>
          <template v-for="(trip, row) in trips" :key="trip.key">
          <div
            v-for="part in trip.parts"
            :key="part.start"
            class="plan-gantt-job plan-gantt-trip is-freight"
            :class="{ 'is-critical': part.critical }"
            :style="{
              left: `${x(part.start)}px`,
              top: `${HEAD + row * ROW + (ROW - BAR) / 2}px`,
              width: `${Math.max(6, x(part.end - part.start) - 2)}px`,
              height: `${BAR}px`,
            }"
            :title="part.text"
            role="img"
            :aria-label="part.text"
          >
            <span v-if="x(part.end - part.start) > 26">{{ part.critical ? '◆ ' : '' }}{{ i18n.t(`plan.freight.mode.${trip.leg.estimate.mode}`) }}</span>
          </div>
          </template>
          <template v-for="(lane, index) in lanes" :key="lane.key">
            <template v-for="(bar, at) in lane.bars" :key="bar.job.key">
              <i
                v-if="!bar.critical"
                class="plan-gantt-slack"
                :class="{ 'is-dim': related && !related.has(bar.job.key) }"
                :style="{ left: `${x(bar.end)}px`, top: `${topOf(index) + ROW / 2 - 1}px`, width: `${slackWidth(lane, at)}px` }"
              />
              <button
                type="button"
                class="plan-gantt-job"
                :class="[
                  `is-${bar.job.kind}`,
                  { 'is-critical': bar.critical, 'is-dim': related && !related.has(bar.job.key), 'is-focus': picked.includes(bar) },
                ]"
                :style="{
                  left: `${x(bar.start)}px`,
                  top: `${topOf(index) + (ROW - BAR) / 2}px`,
                  width: `${Math.max(6, x(bar.end - bar.start) - 2)}px`,
                  height: `${BAR}px`,
                }"
                :title="title(bar)"
                :aria-label="title(bar)"
                @click="pick(bar)"
              >
                <span v-if="x(bar.end - bar.start) > 26">{{ bar.critical ? '◆ ' : '' }}{{ barName(bar) }}</span>
              </button>
            </template>
          </template>
        </div>
      </div>
      <p v-else class="bp-note">{{ i18n.t(gantt ? 'plan.jobs.empty' : 'plan.opt.loading') }}</p>
    </div>

    <section v-if="listed.length" class="plan-gantt-list">
      <strong>{{ picked.length ? nameOf(focus!) : i18n.t('plan.gantt.criticalList') }}</strong>
      <ol>
        <li v-for="bar in listed" :key="bar.job.key">
          <button type="button" @click="pick(bar)">{{ bar.critical ? '◆ ' : '' }}{{ nameOf(jobItem(bar.job)) }}</button>
          <span>{{ i18n.t(`plan.activity.${bar.job.kind}`) }} · {{ sizeOf(bar) }}</span>
          <span v-if="many">{{ memberName(bar.memberId) }}</span>
          <span class="num">{{ formatJobDuration(bar.start) }} → {{ formatJobDuration(bar.end) }}</span>
          <span v-if="picked.length">{{ slackText(bar) }}</span>
          <span v-if="bar.wait > 0" class="plan-gantt-wait">{{ waitText(bar) }}</span>
        </li>
      </ol>
    </section>
    <p v-if="gantt && focus !== undefined && !picked.length" class="bp-note">{{ i18n.t('plan.gantt.noJob', { name: nameOf(focus) }) }}</p>
  </div>
</template>

<style scoped>
.plan-gantt {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
}
.plan-gantt-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s4);
  font-size: var(--t-sm);
}
.plan-gantt-zoom {
  margin-left: auto;
}
.plan-gantt-keys {
  display: flex;
  flex-wrap: wrap;
  gap: 2px var(--s4);
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--text-soft);
  font-size: var(--t-sm);
}
.plan-gantt-keys i {
  display: inline-block;
  width: 12px;
  height: 10px;
  margin-right: 6px;
  border-radius: 2px;
  background: var(--fill);
}
.plan-gantt-keys i.is-slack {
  width: 20px;
  height: 0;
  vertical-align: middle;
  border-top: 2px dotted var(--muted);
  border-radius: 0;
}
.plan-gantt-keys i.is-busy,
.plan-gantt-busy {
  background: repeating-linear-gradient(135deg, var(--line-strong) 0 3px, transparent 3px 7px);
}
.plan-gantt-scroll {
  max-height: 72vh;
  overflow: auto;
}
.plan-gantt-stage {
  position: relative;
}
.plan-gantt-labels {
  position: sticky;
  left: 0;
  z-index: 3;
  box-sizing: border-box;
  height: 100%;
  border-right: 1px solid var(--line-strong);
  background: var(--panel);
}
.plan-gantt-labels div {
  display: flex;
  flex-direction: column;
  justify-content: center;
  overflow: hidden;
  padding-right: var(--s2);
  font-size: var(--t-sm);
  line-height: 15px;
  white-space: nowrap;
}
.plan-gantt-labels small {
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--muted);
}
.plan-gantt-plot {
  position: absolute;
  top: 0;
  bottom: 0;
}
.plan-gantt-tick {
  position: absolute;
  top: 0;
  bottom: 0;
  border-left: 1px solid var(--line-soft);
}
.plan-gantt-tick span {
  padding-left: 4px;
  color: var(--muted);
  font-size: var(--t-xs);
  white-space: nowrap;
}
.plan-gantt-due {
  position: absolute;
  z-index: 1;
  top: 12px;
  bottom: 0;
  border-left: 2px dashed var(--text);
}
.plan-gantt-due.is-late {
  border-color: var(--warn);
  color: var(--warn);
}
.plan-gantt-due span {
  padding-left: 2px;
  font-size: var(--t-xs);
  line-height: 1;
}
.plan-gantt-lane {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  border-bottom: 1px solid var(--line-soft);
}
.plan-gantt-money {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.plan-gantt-money polygon {
  fill: color-mix(in srgb, var(--accent) 35%, transparent);
  stroke: var(--accent);
}
.plan-gantt-links {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
}
.plan-gantt-links path {
  fill: none;
  stroke: var(--muted);
  stroke-width: 1.5;
}
.plan-gantt-links path.is-critical {
  stroke: var(--text);
  stroke-width: 2;
}
.plan-gantt-slack {
  position: absolute;
  border-top: 2px dotted var(--muted);
}
.plan-gantt-job {
  position: absolute;
  z-index: 2;
  overflow: hidden;
  padding: 0 5px;
  border: 1px solid var(--fill);
  border-radius: 4px;
  background: color-mix(in srgb, var(--fill) 38%, var(--panel));
  color: #fff;
  font-size: 12px;
  line-height: 18px;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}
.plan-gantt-job.is-critical {
  border: 2px solid var(--text);
  line-height: 16px;
}
.plan-gantt-trip {
  box-sizing: border-box;
  cursor: default;
}
.plan-gantt-job.is-focus {
  box-shadow: 0 0 0 2px var(--accent);
}
.is-dim {
  opacity: 0.25;
}
.plan-gantt-list {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
}
.plan-gantt-list ol {
  max-height: 260px;
  margin: 0;
  padding: 0;
  overflow: auto;
  list-style: none;
}
.plan-gantt-list li {
  display: flex;
  flex-wrap: wrap;
  gap: 2px var(--s4);
  padding: 4px 0;
  border-bottom: 1px solid var(--line-soft);
  color: var(--text-soft);
}
.plan-gantt-list button {
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
  font: inherit;
  cursor: pointer;
}
.plan-gantt-wait {
  color: var(--warn);
}
</style>
