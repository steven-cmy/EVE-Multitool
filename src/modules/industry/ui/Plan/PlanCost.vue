<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import TypeImage from '@/shared/type/TypeImage.vue';
import { COST_KINDS, type CostBreakdown, type CostComponent, type PriceSteps } from '@/modules/industry/domain/plan/breakdown';
import { useCostOrder } from '@/modules/industry/store/useCostOrder';
import type { ResolvedPlan } from '@/modules/industry/domain/plan/resolve';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import './planCharts.css';
import { keepOnBack } from '@/shared/back/pageMemory';

/**
 * 成本构成：上面是从售价一步步扣到利润，下面是每种材料各花了多少（按材料、任务费、发明和拷贝分色）。
 * 点一种自己造的组件就看它自己的构成；下层的费用往上汇总时分类不变。
 */
const props = defineProps<{
  plan: ResolvedPlan;
  breakdown?: CostBreakdown;
  steps?: PriceSteps;
  nameOf: (typeID: number) => string;
}>();
const focus = defineModel<number>('focus');
const i18n = useI18n();

// ---- 售价 → 利润 ----
/** 和上面横条用同一个顺序 */
const { arrange } = useCostOrder();
const ladder = computed(() => {
  const steps = props.steps;
  if (!steps || !Number.isFinite(steps.profit)) return undefined;
  let left = steps.gross;
  const rows = [{ key: 'gross', from: 0, to: steps.gross, value: steps.gross }];
  for (const step of arrange(steps.steps)) {
    if (step.cost === 0 && step.key.startsWith('freight')) continue;
    rows.push({ key: step.key, from: left - step.cost, to: left, value: -step.cost });
    left -= step.cost;
  }
  rows.push({ key: steps.profit < 0 ? 'loss' : 'profit', from: Math.min(0, steps.profit), to: Math.max(0, steps.profit), value: steps.profit });
  const low = Math.min(0, ...rows.map((row) => row.from));
  const span = Math.max(...rows.map((row) => row.to)) - low || 1;
  return {
    zero: (-low / span) * 100,
    rows: rows.map((row) => ({
      ...row,
      left: ((row.from - low) / span) * 100,
      width: ((row.to - row.from) / span) * 100,
      share: steps.gross > 0 ? `${((row.value / steps.gross) * 100).toFixed(1)}%` : '—',
    })),
  };
});
const stepLabel = (key: string) =>
  key === 'gross'
    ? i18n.t('plan.cost.gross')
    : key === 'profit' || key === 'loss'
      ? i18n.t('plan.summary.profit')
      : i18n.t(`plan.cost.kind.${key}`);

// ---- 各组件 ----
const canOpen = (typeID: number) => (props.plan.nodes.get(typeID)?.runs ?? 0) > 0;
/** 只有自己造的才有下层；选中的是买的材料就看整份计划，并标出它那一行 */
const scope = computed(() => (focus.value !== undefined && canOpen(focus.value) ? focus.value : undefined));
const view = computed(() => props.breakdown?.of(scope.value));
/** 没有运费时图例不列 */
const kinds = computed(() => COST_KINDS.filter((kind) => !['freight', 'customs'].includes(kind) || view.value?.parts[kind] !== 0));
const showAll = ref(false);
keepOnBack('plan.costAll', showAll);
const LIMIT = 12;
const components = computed(() => view.value?.components ?? []);
const shown = computed(() => (showAll.value ? components.value : components.value.slice(0, LIMIT)));
const widest = computed(() => Math.max(0, ...components.value.map((entry) => entry.total).filter(Number.isFinite)) || 1);
const share = (cost: number) => {
  const total = view.value?.total ?? Number.NaN;
  return total > 0 && Number.isFinite(cost) ? `${((cost / total) * 100).toFixed(1)}%` : '—';
};
const label = (entry: CostComponent) =>
  entry.own && canOpen(entry.typeID) ? i18n.t('plan.cost.own', { name: props.nameOf(entry.typeID) }) : props.nameOf(entry.typeID);
const tip = (entry: CostComponent) =>
  COST_KINDS.filter((kind) => entry.parts[kind] !== 0)
    .map((kind) => `${i18n.t(`plan.cost.kind.${kind}`)} ${share(entry.parts[kind])}`)
    .join(' · ');
const pick = (entry: CostComponent) => {
  focus.value = focus.value === entry.typeID && !canOpen(entry.typeID) ? undefined : entry.typeID;
};
</script>

<template>
  <div class="plan-charts plan-cost">
    <p v-if="!breakdown || !view" class="bp-note">{{ i18n.t('plan.opt.loading') }}</p>
    <template v-else>
      <section>
        <h3>{{ i18n.t('plan.cost.ladder') }}</h3>
        <ol v-if="ladder" class="plan-ladder">
          <li v-for="row in ladder.rows" :key="row.key" :class="{ 'is-sum': row.key === 'gross' || row.key === 'profit' || row.key === 'loss' }">
            <span class="plan-ladder-name">{{ stepLabel(row.key) }}</span>
            <span class="plan-ladder-track" aria-hidden="true">
              <u :style="{ left: `${ladder.zero}%` }" />
              <i :class="`is-${row.key}`" :style="{ left: `${row.left}%`, width: `${row.width}%` }" />
            </span>
            <span class="num"><PriceText inline compact :value="row.value" /></span>
            <span class="num plan-share">{{ row.share }}</span>
          </li>
        </ol>
        <p v-else class="bp-note">{{ i18n.t(steps && !Number.isFinite(steps.gross) && Number.isFinite(view.total) ? 'plan.noSell.ladder' : 'plan.cost.unknown') }}</p>
        <p v-if="ladder" class="bp-note">{{ i18n.t('plan.cost.ladderNote') }}</p>
      </section>

      <slot />

      <section>
        <h3>{{ i18n.t('plan.cost.components') }}</h3>
        <div class="plan-cost-path">
          <button v-if="scope !== undefined" type="button" class="plan-cost-link" @click="focus = undefined">
            {{ i18n.t('plan.cost.whole') }}
          </button>
          <strong v-else>{{ i18n.t('plan.cost.whole') }}</strong>
          <template v-if="scope !== undefined">
            <span aria-hidden="true">›</span><strong><TypeLabel :type-id="scope" :name="nameOf(scope)" :icon="false" /></strong>
          </template>
          <span class="num">{{ i18n.t('plan.cost.total') }} <PriceText inline compact :value="view.total" /></span>
          <ul class="plan-cost-keys">
            <li v-for="kind in kinds" :key="kind">
              <i :class="`is-${kind}`" />{{ i18n.t(`plan.cost.kind.${kind}`) }} <small>{{ share(view.parts[kind]) }}</small>
            </li>
          </ul>
        </div>
        <ol class="plan-parts">
          <li v-for="entry in shown" :key="`${entry.own}-${entry.typeID}`" :class="{ 'is-focus': focus === entry.typeID && !entry.own }">
            <component
              :is="entry.own ? 'span' : 'button'"
              :type="entry.own ? undefined : 'button'"
              class="plan-parts-name"
              :title="label(entry)"
              @click="!entry.own && pick(entry)"
            >
              <TypeImage :typeid="entry.typeID" class="plan-parts-icon" />
              <span>{{ label(entry) }}</span>
              <em v-if="!entry.own && canOpen(entry.typeID)">{{ i18n.t('plan.tree.methodBuild') }} ›</em>
            </component>
            <span class="plan-parts-track" :title="tip(entry)">
              <template v-if="Number.isFinite(entry.total)">
                <i
                  v-for="kind in COST_KINDS.filter((name) => entry.parts[name] > 0)"
                  :key="kind"
                  :class="`is-${kind}`"
                  :style="{ width: `${(entry.parts[kind] / widest) * 100}%` }"
                />
              </template>
            </span>
            <span class="num"><PriceText v-if="Number.isFinite(entry.total)" inline compact :value="entry.total" /><template v-else>—</template></span>
            <span class="num plan-share">{{ share(entry.total) }}</span>
          </li>
        </ol>
        <button v-if="components.length > LIMIT" type="button" class="plan-cost-link" @click="showAll = !showAll">
          {{ showAll ? i18n.t('plan.cost.less') : i18n.t('plan.cost.more', { n: components.length - LIMIT }) }}
        </button>
        <p class="bp-note">{{ $t('help.calc') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.cost.note') }}</HelpHint></p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.plan-cost {
  display: flex;
  flex-direction: column;
  gap: var(--s5, 20px);
  min-width: 0;
  padding: var(--s2);
}
section {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
}
h3 {
  margin: 0;
  font-size: var(--t-md);
}
ol,
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.plan-ladder li,
.plan-parts li {
  display: grid;
  grid-template-columns: minmax(0, 260px) minmax(0, 1fr) 110px 60px;
  gap: var(--s3);
  align-items: center;
  min-height: 30px;
  padding: 2px var(--s1);
  font-size: var(--t-sm);
}
.plan-ladder li.is-sum {
  font-weight: 600;
}
.num {
  text-align: right;
  white-space: nowrap;
}
.plan-share {
  color: var(--muted);
  font-weight: 400;
}
.plan-ladder-track {
  position: relative;
  height: 14px;
}
.plan-ladder-track i {
  position: absolute;
  top: 0;
  bottom: 0;
  min-width: 2px;
  border-radius: 3px;
  background: var(--fill);
}
.plan-ladder-track u {
  position: absolute;
  top: -8px;
  bottom: -8px;
  width: 1px;
  background: var(--line-strong);
}
.plan-cost-path {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s1) var(--s3);
  font-size: var(--t-sm);
}
.plan-cost-keys {
  display: flex;
  flex-wrap: wrap;
  gap: 2px var(--s4);
  margin-left: auto;
}
.plan-cost-keys i {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 6px;
  border-radius: 2px;
  background: var(--fill);
}
.plan-cost-keys small {
  color: var(--muted);
}
.plan-cost-link {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
  font: inherit;
  font-size: var(--t-sm);
  cursor: pointer;
}
.plan-parts li {
  border-radius: 4px;
}
.plan-parts li.is-focus {
  background: var(--accent-soft);
  box-shadow: inset 2px 0 0 var(--accent);
}
.plan-parts-name {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  text-align: left;
}
button.plan-parts-name {
  cursor: pointer;
}
button.plan-parts-name:hover span {
  text-decoration: underline;
}
.plan-parts-name span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.plan-parts-name em {
  flex: none;
  color: var(--accent);
  font-style: normal;
  font-size: var(--t-xs);
}
.plan-parts-icon {
  width: 24px;
  height: 24px;
  flex: none;
}
.plan-parts-track {
  display: flex;
  gap: 2px;
  height: 14px;
}
.plan-parts-track i {
  flex: none;
  min-width: 1px;
  background: var(--fill);
}
.plan-parts-track i:last-child {
  border-radius: 0 3px 3px 0;
}
@media (max-width: 900px) {
  .plan-ladder li,
  .plan-parts li {
    grid-template-columns: minmax(0, 1fr) auto 52px;
    gap: 2px var(--s2);
    padding-block: var(--s1);
  }
  .plan-ladder-track,
  .plan-parts-track {
    grid-row: 2;
    grid-column: 1 / -1;
    max-width: 100%;
  }
  .plan-ladder-track u {
    top: -2px;
    bottom: -2px;
  }
  .plan-cost-keys {
    margin-left: 0;
  }
}
</style>
