<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import { compareSteps, COST_KINDS, type PriceStepKey, type PriceSteps } from '@/modules/industry/domain/plan/breakdown';
import { useCostOrder } from '@/modules/industry/store/useCostOrder';
import './planCharts.css';

/** 一条横条看完售价花到了哪里：材料、任务费、发明和拷贝、税费，剩下的是利润；竖线是保本线，整条超过它就是亏。点选几项，它们排到最后，看合计超出多少；也可以拖动换顺序 */
const props = defineProps<{ steps: PriceSteps }>();
const emit = defineEmits<{ open: [] }>();
const i18n = useI18n();

/** 没有售价时只看成本：各项占总成本多少 */
const costOnly = computed(() => !Number.isFinite(props.steps.gross));
const parts = computed(() => (costOnly.value ? props.steps.steps.filter((step) => (COST_KINDS as readonly string[]).includes(step.key)) : props.steps.steps));
const spent = computed(() => parts.value.reduce((sum, step) => sum + step.cost, 0));
const base = computed(() => (costOnly.value ? spent.value : props.steps.gross));
const known = computed(() => Number.isFinite(spent.value) && base.value > 0);
const full = computed(() => Math.max(base.value, spent.value));
const order = useCostOrder();
const costs = computed(() => order.arrange(parts.value.filter((step) => step.cost !== 0 || !step.key.startsWith('freight'))));
const chosen = ref<ReadonlySet<PriceStepKey>>(new Set());
/** 换了计划可能没有这一项了 */
const picked = computed(() => new Set(costs.value.map((step) => step.key).filter((key) => chosen.value.has(key))));
const toggle = (key: PriceStepKey) => {
  const next = new Set(picked.value);
  if (!next.delete(key)) next.add(key);
  chosen.value = next;
};
const result = computed(() => (picked.value.size ? compareSteps(props.steps.gross, costs.value, picked.value) : undefined));
/** 条上选中的排到最后；下面的标签不跟着动，方便接着点 */
const drawn = computed(() => [...costs.value.filter((step) => !picked.value.has(step.key)), ...costs.value.filter((step) => picked.value.has(step.key))]);
/** 每段从哪里开始，占多宽 */
const segments = computed(() => {
  const list = [...drawn.value, ...(props.steps.profit > 0 ? [{ key: 'profit', cost: props.steps.profit }] : [])];
  return list.map((step, index) => ({
    ...step,
    left: (list.slice(0, index).reduce((sum, before) => sum + before.cost, 0) / full.value) * 100,
    width: (step.cost / full.value) * 100,
  }));
});

// ---- 换顺序 ----
const list = ref<HTMLElement>();
const dragging = ref<PriceStepKey>();
let start: { x: number; y: number; moved: boolean } | undefined;
const onDown = (event: PointerEvent, key: PriceStepKey) => {
  if (event.button !== 0) return;
  start = { x: event.clientX, y: event.clientY, moved: false };
  dragging.value = key;
  // 换位置时按钮本身会被挪动，捕获会丢，所以听整个窗口
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
};
const onMove = (event: PointerEvent) => {
  const key = dragging.value;
  if (!key || !start) return;
  if (!start.moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 5) return;
  start.moved = true;
  const items = [...(list.value?.querySelectorAll<HTMLElement>('li[data-key]') ?? [])];
  const mine = items.findIndex((item) => item.dataset.key === key);
  const over = items.findIndex((item) => {
    const box = item.getBoundingClientRect();
    return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
  });
  if (over < 0 || over === mine) return;
  // 过了对方一半才换，宽窄不同时不会来回跳
  const box = items[over]!.getBoundingClientRect();
  const middle = box.left + box.width / 2;
  if (over > mine ? event.clientX > middle : event.clientX < middle) order.move(key, items[over]!.dataset.key as PriceStepKey);
};
const onUp = () => {
  // 没拖动就是点了一下
  if (dragging.value && start && !start.moved) toggle(dragging.value);
  onCancel();
};
const onCancel = () => {
  window.removeEventListener('pointermove', onMove);
  window.removeEventListener('pointerup', onUp);
  window.removeEventListener('pointercancel', onCancel);
  dragging.value = undefined;
  start = undefined;
};
onBeforeUnmount(onCancel);
const onKey = (event: KeyboardEvent, index: number) => {
  const { key } = costs.value[index]!;
  if (event.key === 'Enter' || event.key === ' ') toggle(key);
  else {
    const next = costs.value[index + ({ ArrowLeft: -1, ArrowRight: 1 }[event.key] ?? 0)];
    if (!next || next.key === key) return;
    order.move(key, next.key);
  }
  event.preventDefault();
};
const percent = (cost: number) => `${((cost / base.value) * 100).toFixed(1)}%`;
const label = (key: string) => (key === 'profit' ? i18n.t('plan.summary.profit') : i18n.t(`plan.cost.kind.${key}`));
</script>

<template>
  <div class="plan-charts plan-cost-bar">
    <template v-if="known">
      <div class="plan-cost-track" aria-hidden="true">
        <i
          v-for="segment in segments"
          :key="segment.key"
          :class="[`is-${segment.key}`, { 'is-rest': result && !(picked as Set<string>).has(segment.key) }]"
          :style="{ left: `${segment.left}%`, width: `calc(${segment.width}% - 2px)` }"
          :title="`${label(segment.key)} ${percent(segment.cost)}`"
        />
        <b v-if="!costOnly" class="plan-cost-mark" :style="{ left: `calc(${(steps.gross / full) * 100}% - 2px)` }" />
      </div>
      <ul ref="list" class="plan-cost-legend">
        <li v-for="(step, index) in costs" :key="step.key" :data-key="step.key">
          <button
            type="button"
            class="plan-cost-item"
            :class="{ 'is-dragging': dragging === step.key, 'is-picked': picked.has(step.key) }"
            :aria-pressed="picked.has(step.key)"
            @pointerdown="onDown($event, step.key)"
            @keydown="onKey($event, index)"
          >
            <i :class="`is-${step.key}`" />{{ label(step.key) }}
            <PriceText inline compact currency="" :value="step.cost" />
            <small>{{ percent(step.cost) }}</small>
          </button>
        </li>
        <li v-if="steps.profit > 0">
          <i class="is-profit" />{{ label('profit') }}
          <PriceText inline compact currency="" :value="steps.profit" />
          <small>{{ percent(steps.profit) }}</small>
        </li>
        <li v-if="!costOnly" :title="i18n.t('plan.cost.lineTip')">
          <i class="is-mark" />{{ i18n.t('plan.cost.line') }} <PriceText inline compact currency="" :value="steps.gross" />
        </li>
      </ul>
    </template>
    <span v-else class="bp-note">{{ i18n.t('plan.cost.unknown') }}</span>
    <div v-if="known" class="plan-cost-tip" role="status">
      <template v-if="result">
        <span>{{ i18n.t('plan.cost.picked') }} <strong><PriceText inline compact currency="" :value="result.total" /></strong><template v-if="costOnly"> {{ percent(result.total) }}</template></span>
        <template v-if="!costOnly">
          <span>{{ i18n.t('plan.cost.room') }} <strong><PriceText inline compact currency="" :value="result.room" /></strong></span>
          <span :class="result.over > 0 ? 'is-over' : 'is-left'">{{ i18n.t(result.over > 0 ? 'plan.cost.over' : 'plan.cost.left') }} <strong><PriceText inline compact currency="" :value="Math.abs(result.over)" /></strong></span>
          <span v-if="result.restOver > 0" class="is-over">{{ i18n.t('plan.cost.restOver') }} <strong><PriceText inline compact currency="" :value="result.restOver" /></strong></span>
        </template>
        <button type="button" class="plan-cost-open" @click="chosen = new Set()">{{ i18n.t('plan.cost.clear') }}</button>
      </template>
      <span v-else>{{ i18n.t(costOnly ? 'plan.cost.pickTotal' : 'plan.cost.pick') }}</span>
      <button type="button" class="plan-cost-open" :disabled="!order.changed.value" @click="order.reset">{{ i18n.t('plan.cost.resetOrder') }}</button>
    </div>
    <button type="button" class="plan-cost-open" @click="emit('open')">{{ i18n.t('plan.cost.open') }}</button>
  </div>
</template>

<style scoped>
.plan-cost-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s4);
}
.plan-cost-track {
  position: relative;
  flex: 1 1 100%;
  height: 12px;
}
.plan-cost-track i {
  position: absolute;
  top: 0;
  bottom: 0;
  min-width: 2px;
  background: var(--fill);
}
.plan-cost-track i:first-child {
  border-radius: 3px 0 0 3px;
}
.plan-cost-track i:last-of-type {
  border-radius: 0 3px 3px 0;
}
.plan-cost-mark {
  position: absolute;
  top: -4px;
  bottom: -4px;
  width: 2px;
  background: var(--text);
}
/* 整个标签都能按住拖；手机上从标签开始的手势用来拖，不滚动页面 */
.plan-cost-item {
  padding: 2px 6px;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: none;
  color: inherit;
  font: inherit;
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.plan-cost-item:hover,
.plan-cost-item.is-dragging {
  border-color: var(--accent);
  background: var(--accent-soft);
}
.plan-cost-item.is-picked {
  border-color: var(--accent);
  background: var(--accent-soft);
  box-shadow: inset 0 -2px 0 var(--accent);
}
.plan-cost-item.is-dragging {
  cursor: grabbing;
}
.plan-cost-tip {
  display: flex;
  flex: 1 1 0;
  flex-wrap: wrap;
  gap: 2px var(--s4);
  min-width: 220px;
  color: var(--muted);
  font-size: var(--t-sm);
}
.plan-cost-tip strong {
  color: var(--text);
}
.plan-cost-tip .is-over strong {
  color: var(--danger);
}
.plan-cost-tip .is-left strong {
  color: var(--ok);
}
.plan-cost-track i.is-rest {
  opacity: 0.35;
}
.plan-cost-open:disabled {
  visibility: hidden;
}
@media (pointer: coarse) {
  .plan-cost-item {
    padding-block: 8px;
  }
}
.plan-cost-legend {
  display: flex;
  flex: 1 1 100%;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--s1) var(--s2);
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--t-sm);
}
.plan-cost-legend i {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 6px;
  border-radius: 2px;
  background: var(--fill);
}
.plan-cost-legend i.is-mark {
  width: 2px;
  height: 14px;
  vertical-align: -2px;
  border-radius: 0;
  background: var(--text);
}
.plan-cost-legend small {
  margin-left: 4px;
  color: var(--muted);
}
.plan-cost-open {
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
  font: inherit;
  font-size: var(--t-sm);
  cursor: pointer;
}
</style>
