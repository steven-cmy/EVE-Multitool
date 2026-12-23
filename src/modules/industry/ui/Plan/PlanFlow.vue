<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import BlueprintLevels from './BlueprintLevels.vue';
import InventionRow from './InventionRow.vue';
import PriceText from '@/shared/price/PriceText.vue';
import TypeImage from '@/shared/type/TypeImage.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { buildPlanFlow, layoutPlanFlow, relatedFlowNodes, type FlowKind } from '@/modules/industry/domain/plan/flow';
import type { NodeCompare } from '@/modules/industry/domain/plan/profit';
import type { PlanEnv } from '@/modules/industry/domain/plan/env';
import type { NodeEvaluation, PricedDecryptor } from '@/modules/industry/domain/plan/optimize';
import type { ResolvedPlan } from '@/modules/industry/domain/plan/resolve';
import { DEFAULT_INVENTION_PREFS, type InventionPrefs, type NodeMethod } from '@/modules/industry/domain/plan/types';

/**
 * 计划流程图：从左到右，最左是采购的原料，最右是目标成品。
 * 每个物品一张卡：用量、买 / 造并排成本、买 | 造 | 自动三态（点选即固定）、推荐；点卡片高亮整条上下游，
 * 卡片左上的 ◂ 折叠它的上游。T2 的发明设置在图下方的详情条里（点选该卡后出现）。
 * 数量与价格都来自计划本身，这里只负责摆放。
 */
const props = defineProps<{
  plan: ResolvedPlan;
  collapsed: ReadonlySet<number>;
  compares: Map<number, NodeCompare>;
  /** 每个物品的单价；自己造的是单位造价。价格没取完时为空 */
  units?: ReadonlyMap<number, number>;
  prices: Map<number, number>;
  nameOf: (typeID: number) => string;
  pricesLoading: boolean;
  evaluations?: ReadonlyMap<number, NodeEvaluation>;
  inventions: Record<number, InventionPrefs>;
  decryptors: PricedDecryptor[];
  env?: PlanEnv;
  /** 只看分歧项：给出集合时，集合外的节点淡化 */
  only?: ReadonlySet<number>;
}>();
const emit = defineEmits<{
  method: [typeID: number, method: NodeMethod];
  toggle: [typeID: number];
  blueprint: [blueprintTypeID: number, value: { me: number; te: number } | undefined];
  invention: [typeID: number, patch: Partial<InventionPrefs>];
}>();
const i18n = useI18n();

const GEOMETRY = { cardWidth: 248, cardHeight: 148, compactHeight: 64, gapX: 64, gapY: 12, headerHeight: 28 };
const flow = computed(() => buildPlanFlow(props.plan, props.collapsed));
const layout = computed(() => layoutPlanFlow(flow.value, GEOMETRY));

const focus = ref<number>();
const related = computed(() => (focus.value !== undefined ? relatedFlowNodes(flow.value.edges, focus.value) : undefined));
const dimmed = (typeID: number) =>
  (related.value !== undefined && !related.value.has(typeID)) || (props.only !== undefined && !props.only.has(typeID));
const edgeLit = (from: number, to: number) => related.value?.has(from) === true && related.value.has(to);
const toggleFocus = (typeID: number) => {
  focus.value = focus.value === typeID ? undefined : typeID;
};

const focusNode = computed(() => (focus.value !== undefined ? props.plan.nodes.get(focus.value) : undefined));
const showInvention = computed(() => {
  const node = focusNode.value;
  return !!(props.env && node && node.method === 'build' && node.origin !== 'library' && node.runs > 0 && node.recipe?.invention);
});

const compact = (value: number) => value.toLocaleString(i18n.locale.value, { maximumFractionDigits: 0 });
const columnLabel = (kinds: FlowKind[], hasTarget: boolean) =>
  [hasTarget ? i18n.t('plan.flow.target') : '', ...kinds.map((kind) => i18n.t(`plan.flow.kind.${kind}`))].filter(Boolean).join(' · ');
const METHODS: NodeMethod[] = ['buy', 'build', 'auto'];
const defaultPrefs = (): InventionPrefs => ({ ...DEFAULT_INVENTION_PREFS });
const recLabel = (typeID: number): string | undefined => {
  const evaluation = props.evaluations?.get(typeID);
  return evaluation ? i18n.t(evaluation.recommended === 'build' ? 'plan.opt.rec.build' : 'plan.opt.rec.buy') : undefined;
};
const recTitle = (typeID: number): string =>
  props.evaluations?.get(typeID)?.reasons.map((reason) => i18n.t(`plan.opt.reason.${reason}`)).join(' · ') ?? '';
const edgeTitle = (edge: { from: number; to: number; quantity: number }) =>
  `${props.nameOf(edge.from)} → ${props.nameOf(edge.to)}: ${compact(edge.quantity)}`;
</script>

<template>
  <div class="plan-flow" role="group" :aria-label="i18n.t('plan.flow.label')">
    <p class="plan-flow-hint">{{ i18n.t('plan.flow.hint') }}</p>
    <div class="plan-flow-scroll">
      <div class="plan-flow-stage" :style="{ width: `${layout.width}px`, height: `${layout.height}px` }">
        <div
          v-for="(column, c) in flow.columns"
          :key="column.index"
          class="plan-flow-colhead"
          :style="{ left: `${c * (GEOMETRY.cardWidth + GEOMETRY.gapX)}px`, width: `${GEOMETRY.cardWidth}px` }"
        >
          {{ columnLabel(column.kinds, column.hasTarget) }}
        </div>
        <svg class="plan-flow-edges" :width="layout.width" :height="layout.height" aria-hidden="true">
          <path
            v-for="edge in layout.edges"
            :key="`${edge.from}-${edge.to}`"
            :d="edge.path"
            class="plan-flow-edge"
            :class="{ 'is-lit': edgeLit(edge.from, edge.to), 'is-dim': related && !edgeLit(edge.from, edge.to) }"
          >
            <title>{{ edgeTitle(edge) }}</title>
          </path>
        </svg>
        <template v-for="column in flow.columns" :key="column.index">
          <div
            v-for="entry in column.nodes"
            :key="entry.typeID"
            class="plan-flow-card"
            :class="{
              'is-dim': dimmed(entry.typeID),
              'is-focus': focus === entry.typeID,
              'is-buy': entry.kind === 'buy',
              'is-root': entry.root,
              'is-missing': !pricesLoading && entry.node.method === 'buy' && !entry.node.self && !prices.has(entry.typeID),
            }"
            :style="{
              left: `${layout.nodes.get(entry.typeID)!.x}px`,
              top: `${layout.nodes.get(entry.typeID)!.y}px`,
              width: `${GEOMETRY.cardWidth}px`,
              height: `${layout.nodes.get(entry.typeID)!.h}px`,
            }"
            tabindex="0"
            :aria-pressed="focus === entry.typeID"
            @click="toggleFocus(entry.typeID)"
            @keydown.enter.self="toggleFocus(entry.typeID)"
            @keydown.space.self.prevent="toggleFocus(entry.typeID)"
          >
            <div class="plan-flow-title">
              <button
                v-if="entry.expandable"
                type="button"
                class="plan-flow-fold"
                :aria-label="entry.expanded ? i18n.t('plan.tree.collapse') : i18n.t('plan.tree.expand')"
                :title="entry.expanded ? i18n.t('plan.flow.fold') : i18n.t('plan.flow.unfold')"
                @click.stop="emit('toggle', entry.typeID)"
              >
                {{ entry.expanded ? '◂' : '▸' }}
              </button>
              <TypeImage :typeid="entry.typeID" class="plan-flow-icon" />
              <span class="plan-flow-name" @click.stop><TypeLabel :type-id="entry.typeID" :name="nameOf(entry.typeID)" :icon="false" /></span>
            </div>
            <div class="plan-flow-line">
              <b class="num">×{{ compact(entry.node.demand) }}</b>
              <span v-if="entry.node.method === 'build' && entry.node.runs > 0" class="plan-flow-badge">
                {{ i18n.t('plan.tree.runs', { runs: compact(entry.node.runs) }) }}
              </span>
              <span v-if="entry.node.method === 'build' && entry.node.runs > 0 && entry.node.recipe?.kind === 'manufacturing'" class="plan-flow-badge" @click.stop>
                <BlueprintLevels
                  :node="entry.node"
                  :name="nameOf(entry.typeID)"
                  @save="(value) => emit('blueprint', entry.node.recipe!.blueprintTypeID, value)"
                />
              </span>
              <span v-if="entry.node.fromStock > 0" class="plan-flow-badge plan-flow-stock">
                {{ i18n.t('plan.tree.fromStock', { n: compact(entry.node.fromStock) }) }}
              </span>
              <span v-else-if="entry.node.self" class="plan-flow-badge">{{ i18n.t('plan.tree.self') }}</span>
            </div>
            <div class="plan-flow-line plan-flow-compare">
              <template v-if="entry.node.recipe">
                <span class="plan-flow-cmp" :class="{ 'is-current': entry.node.method === 'buy' }">
                  <small>{{ i18n.t('plan.tree.buy') }}</small>
                  <PriceText v-if="compares.get(entry.typeID)?.buy !== undefined" :value="compares.get(entry.typeID)!.buy!" compact />
                  <span v-else>—</span>
                </span>
                <span class="plan-flow-cmp" :class="{ 'is-current': entry.node.method === 'build' }">
                  <small>{{ i18n.t('plan.tree.build') }}</small>
                  <PriceText v-if="compares.get(entry.typeID)?.build !== undefined" :value="compares.get(entry.typeID)!.build!" compact />
                  <span v-else>—</span>
                </span>
              </template>
              <span v-else class="plan-flow-cmp">
                <small>{{ i18n.t('plan.tree.buy') }}</small>
                <PriceText v-if="prices.get(entry.typeID) !== undefined" :value="prices.get(entry.typeID)! * entry.node.demand" compact />
                <span v-else :title="i18n.t('plan.tree.noPrice')">—</span>
              </span>
            </div>
            <div class="plan-flow-method" @click.stop>
              <div v-if="entry.node.recipe" class="plan-seg" role="group" :aria-label="i18n.t('plan.tree.method')">
                <button
                  v-for="method in METHODS"
                  :key="method"
                  type="button"
                  :class="{ 'is-active': entry.node.requested === method }"
                  :title="i18n.t(`plan.tree.methodTip.${method}`)"
                  @click="emit('method', entry.typeID, method)"
                >
                  {{ i18n.t(`plan.tree.method${method === 'buy' ? 'Buy' : method === 'build' ? 'Build' : 'Auto'}`) }}
                </button>
              </div>
              <span v-else class="plan-flow-badge">{{ i18n.t('plan.tree.methodBuy') }}</span>
              <span v-if="entry.node.recipe && recLabel(entry.typeID)" class="plan-flow-rec" :title="recTitle(entry.typeID)">
                ★ {{ recLabel(entry.typeID) }}
              </span>
            </div>
          </div>
        </template>
      </div>
    </div>
    <div v-if="focus !== undefined && focusNode" class="plan-flow-detail">
      <strong>{{ nameOf(focus) }}</strong>
      <InventionRow
        v-if="showInvention && env && focusNode.recipe?.invention"
        :source="focusNode.recipe.invention"
        :prefs="inventions[focus] ?? defaultPrefs()"
        :env="env"
        :decryptors="decryptors"
        :prices="prices"
        :name-of="nameOf"
        @prefs="(patch) => emit('invention', focus!, patch)"
      />
      <span v-else class="plan-flow-detail-note">{{ i18n.t('plan.flow.noInvention') }}</span>
    </div>
  </div>
</template>

<style scoped>
.plan-flow {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
}
.plan-flow-hint {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
.plan-flow-scroll {
  overflow: auto;
  max-height: 80vh;
  max-width: 100%;
  padding-bottom: var(--s2);
}
.plan-flow-stage {
  position: relative;
}
.plan-flow-colhead {
  position: absolute;
  top: 0;
  text-align: center;
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--muted);
}
.plan-flow-edges {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.plan-flow-edge {
  fill: none;
  stroke: var(--line);
  stroke-width: 1.5;
  pointer-events: stroke;
}
.plan-flow-edge.is-lit {
  stroke: var(--accent);
  stroke-width: 2.5;
}
.plan-flow-edge.is-dim {
  opacity: 0.2;
}
.plan-flow-card {
  position: absolute;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: var(--s2);
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--panel-inset, transparent);
  font-size: var(--t-sm);
  cursor: pointer;
  overflow: hidden;
}
.plan-flow-card.is-buy {
  border-style: dashed;
}
.plan-flow-card.is-root {
  border-color: var(--accent);
}
.plan-flow-card.is-focus {
  box-shadow: 0 0 0 2px var(--accent);
}
.plan-flow-card.is-dim {
  opacity: 0.35;
}
.plan-flow-card.is-missing {
  border: 1px solid var(--danger);
  background: var(--danger-soft);
}
.plan-flow-title {
  display: flex;
  align-items: center;
  gap: var(--s1);
  min-width: 0;
  font-weight: 600;
}
.plan-flow-icon {
  width: 24px;
  height: 24px;
  flex: none;
}
.plan-flow-name {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.plan-flow-fold {
  flex: none;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--muted);
  cursor: pointer;
}
.plan-flow-line {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1) var(--s2);
  align-items: baseline;
}
.plan-flow-badge {
  padding: 0 6px;
  border: 1px solid var(--line);
  border-radius: 10px;
  color: var(--muted);
  font-size: 0.78em;
  white-space: nowrap;
}
.plan-flow-stock {
  color: var(--ok);
}
.plan-flow-compare {
  gap: var(--s3);
}
.plan-flow-cmp {
  display: inline-flex;
  gap: var(--s1);
  align-items: baseline;
  color: var(--muted);
}
.plan-flow-cmp.is-current {
  color: var(--text);
  font-weight: 600;
}
.plan-flow-method {
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin-top: auto;
}
.plan-flow-rec {
  color: var(--accent);
  font-size: 0.85em;
  white-space: nowrap;
}
.plan-seg {
  display: inline-flex;
  border: 1px solid var(--line);
  border-radius: 4px;
  overflow: hidden;
}
.plan-seg button {
  padding: 2px 8px;
  border: 0;
  border-right: 1px solid var(--line);
  background: none;
  color: var(--muted);
  font: inherit;
  cursor: pointer;
}
.plan-seg button:last-child {
  border-right: 0;
}
.plan-seg button.is-active {
  background: var(--accent-soft);
  color: var(--text);
}
.plan-flow-detail {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s2);
  border: 1px solid var(--line);
  border-radius: 6px;
}
.plan-flow-detail-note {
  color: var(--muted);
  font-size: var(--t-sm);
}
</style>
