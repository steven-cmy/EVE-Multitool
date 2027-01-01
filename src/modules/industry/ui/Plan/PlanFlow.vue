<script lang="ts">
import { ref as shared } from 'vue';

/** 图上要不要画图纸；换个视图再回来还是一样 */
const showBlueprints = shared(true);
</script>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { refinedShare, type RefiningMix } from '@/modules/industry/domain/plan/refining';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import BlueprintLevels from './BlueprintLevels.vue';
import BlueprintRow from './BlueprintRow.vue';
import InventionRow from './InventionRow.vue';
import { usesCopy } from '@/modules/industry/domain/plan/blueprintIcons';
import { blueprintWays } from '@/modules/industry/domain/plan/blueprints';
import type { LibraryEntry } from '@/modules/industry/domain/plan/library';
import PlanRefineCard from './PlanRefineCard.vue';
import PlanSource from './PlanSource.vue';
import { useRefineInfo } from './useRefineInfo';
import type { SupplyTool } from '@/modules/industry/domain/plan/types';
import { useNodeInfo } from './useNodeInfo';
import { formatJobDuration } from '@/modules/industry/ui/format';
import type { FreightLeg } from '@/modules/industry/domain/plan/freight';
import PriceText from '@/shared/price/PriceText.vue';
import TypeImage from '@/shared/type/TypeImage.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { buildPlanFlow, layoutPlanFlow, blueprintProduct, REFINERY, relatedFlowNodes, type FlowBlueprint, type FlowInput, type FlowNode, type FlowRefining } from '@/modules/industry/domain/plan/flow';
import type { PlanEnv } from '@/modules/industry/domain/plan/env';
import type { NodeEvaluation, PricedDecryptor } from '@/modules/industry/domain/plan/optimize';
import type { NodeCompare } from '@/modules/industry/domain/plan/profit';
import type { PlanNode, ResolvedPlan } from '@/modules/industry/domain/plan/resolve';
import { DEFAULT_INVENTION_PREFS, type BlueprintPrefs, type InventionPrefs } from '@/modules/industry/domain/plan/types';

/**
 * 计划树状图：成品在最右边，材料从左边汇入。每个物品一张卡：用量、单价、金额和来源；
 * 来源选「自己造」就往左展开它的材料。同一物品只有一张卡，被几处用到会标出来。
 * 点卡片高亮整条上下游；T2 的发明设置在图下方的详情条里。
 * 数量与价格都来自计划本身，这里只负责摆放。
 */
const props = defineProps<{
  plan: ResolvedPlan;
  collapsed: ReadonlySet<number>;
  /** 每个物品的单价；自己造的是单位造价。价格没取完时为空 */
  units?: ReadonlyMap<number, number>;
  prices: ReadonlyMap<number, number>;
  /** 买压缩矿自己精炼的部分 */
  refined?: RefiningMix;
  /** 直接买的单价，和精炼比较用；要算运费时不给 */
  market?: ReadonlyMap<number, number>;
  /** 能靠精炼得到的材料 */
  refinable: ReadonlySet<number>;
  /** 这种材料现在选的是不是精炼 */
  isRefined: (typeID: number) => boolean;
  /** 不用配方也能自己产的物品，和算它的工具 */
  supplies: ReadonlyMap<number, SupplyTool>;
  nameOf: (typeID: number) => string;
  pricesLoading: boolean;
  compares: ReadonlyMap<number, NodeCompare>;
  evaluations?: ReadonlyMap<number, NodeEvaluation>;
  inventions: Record<number, InventionPrefs>;
  /** 补上合同价以后的发明设置 */
  priced: Record<number, InventionPrefs>;
  /** 选定的图纸来源 */
  blueprints: Record<number, BlueprintPrefs>;
  /** 蓝图库里有的 */
  ownedOf: (blueprintTypeID: number) => LibraryEntry | undefined;
  decryptors: PricedDecryptor[];
  env?: PlanEnv;
  /** 正在用库存抵扣：库存不够的材料画成橙色虚线 */
  stockOn: boolean;
  /** 每种物品在路上的运费和时间；没选运法时没有 */
  freight?: ReadonlyMap<number, { cost: number; seconds: number }>;
  /** 这条连线要走哪一段路 */
  legOf: (from: number, to: number) => FreightLeg | undefined;
  systemName: (systemID: number) => string;
  /** 只看分歧项：给出集合时，集合外的节点淡化 */
  only?: ReadonlySet<number>;
}>();
const emit = defineEmits<{
  method: [typeID: number, method: 'buy' | 'build'];
  supply: [typeID: number, own: boolean];
  refine: [typeID: number, on: boolean];
  /** 打开精炼标签页看搭配明细 */
  details: [];
  toggle: [typeID: number];
  blueprint: [blueprintTypeID: number, value: { me: number; te: number } | undefined];
  invention: [typeID: number, patch: Partial<InventionPrefs>];
  source: [typeID: number, patch: Partial<BlueprintPrefs>];
}>();
const i18n = useI18n();
const { amountText, sourcesOf, supplySources, cheaper, taskLocation, scienceLocations } = useNodeInfo();
const { refineSources, refineHint } = useRefineInfo();
const hintOf = (typeID: number) => (props.isRefined(typeID) && !props.pricesLoading ? refineHint(props.refined, typeID, props.market?.get(typeID)) : undefined);

const GEOMETRY = { cardWidth: 268, cardHeight: 130, choiceHeight: 106, compactHeight: 76, gapX: 72, gapY: 20, headerHeight: 14 };
const STEP = GEOMETRY.cardWidth + GEOMETRY.gapX;
const flow = computed(() => buildPlanFlow(props.plan, props.collapsed, props.refined, showBlueprints.value));
const layout = computed(() => layoutPlanFlow(flow.value, GEOMETRY, { has: (typeID) => props.supplies.has(typeID) || props.refinable.has(typeID) }));
const all = computed(() => flow.value.columns.flatMap((column) => column.nodes));
const cards = computed(() => all.value.filter((entry): entry is FlowNode => entry.node !== undefined));
const refineCards = computed(() => all.value.filter((entry): entry is FlowRefining => entry.kind === 'refine' || entry.kind === 'ore'));
const inputCards = computed(() => all.value.filter((entry): entry is FlowInput => entry.kind === 'input'));
/** 发明材料的花费：T1 拷贝自己拷的是任务费，其余按材料价格 */
const inputCost = ({ input }: FlowInput) => input.copy?.cost ?? (props.prices.get(input.typeID) ?? Number.NaN) * input.quantity;
const blueprintCards = computed(() => all.value.filter((entry): entry is FlowBlueprint => entry.kind === 'blueprint'));
/** 连线两端的名字：矿用物品名，精炼节点就叫精炼，图纸用蓝图的名字 */
const labelOf = (id: number) => {
  const input = inputCards.value.find((entry) => entry.typeID === id);
  if (input) return props.nameOf(input.input.typeID);
  const product = blueprintProduct(id);
  if (product !== undefined) return props.nameOf(props.plan.nodes.get(product)?.recipe?.blueprintTypeID ?? 0);
  return id === REFINERY ? i18n.t('plan.refine.source') : props.nameOf(Math.abs(id));
};
const share = (typeID: number) => Math.round(refinedShare(props.refined, typeID) * 100);

// ---- 高亮 ----
const focus = defineModel<number>('focus');
const related = computed(() =>
  focus.value !== undefined && layout.value.nodes.has(focus.value) ? relatedFlowNodes(flow.value.edges, focus.value) : undefined,
);
const dimmed = (typeID: number) =>
  (related.value !== undefined && !related.value.has(typeID)) || (props.only !== undefined && !props.only.has(typeID));
const edgeLit = (from: number, to: number) => related.value?.has(from) === true && related.value.has(to);
const toggleFocus = (typeID: number) => {
  focus.value = focus.value === typeID ? undefined : typeID;
};
/** 点图纸和点用它的物品，下面显示的设置是同一份 */
const focusNode = computed(() => (focus.value !== undefined ? props.plan.nodes.get(blueprintProduct(focus.value) ?? focus.value) : undefined));
const hasBlueprint = (node: PlanNode) => node.method === 'build' && node.runs > 0 && !!node.recipe && (node.recipe.kind === 'blueprint' || blueprintWays(node.recipe).length > 0);
const canInvent = (node: PlanNode | undefined) =>
  !!(props.env && node && node.method === 'build' && node.origin !== 'library' && node.runs > 0 && node.recipe?.invention);
const defaultPrefs = (): InventionPrefs => ({ ...DEFAULT_INVENTION_PREFS });

// ---- 数字 ----
const whole = (value: number) => value.toLocaleString(i18n.locale.value, { maximumFractionDigits: 0 });
const needed = (node: PlanNode) => node.demand - node.fromStock;
const unitOf = (node: PlanNode) =>
  node.self
    ? Number.isFinite(node.self.unitCost)
      ? node.self.unitCost
      : undefined
    : (props.units?.get(node.typeID) ?? (node.method === 'buy' ? props.prices.get(node.typeID) : undefined));
const noPrice = (node: PlanNode) =>
  !props.pricesLoading && node.method === 'buy' && !node.self && needed(node) > 0 && !props.prices.has(node.typeID);
const isShort = (typeID: number) => {
  const node = props.plan.nodes.get(typeID);
  return props.stockOn && node?.method === 'buy' && !node.self && needed(node) > 0;
};
const legText = (leg: FreightLeg) =>
  [
    i18n.t(`plan.freight.mode.${leg.estimate.mode}`),
    `${props.systemName(leg.from)} → ${props.systemName(leg.to)}`,
    formatJobDuration(leg.estimate.seconds ?? 0),
  ].join(' · ');
const edgeTitle = (edge: { from: number; to: number; quantity: number }) => {
  const leg = props.legOf(edge.from, edge.to);
  return `${labelOf(edge.from)} → ${labelOf(edge.to)}: ${whole(edge.quantity)}${leg ? `\n${legText(leg)}` : ''}`;
};
/** 要运输的连线，在起点旁画一个标记 */
const marks = computed(() =>
  layout.value.edges.flatMap((edge) => {
    const leg = props.legOf(edge.from, edge.to);
    const card = layout.value.nodes.get(edge.from);
    if (!leg || !card) return [];
    return [{ ...edge, key: `${edge.from}-${edge.to}`, x: card.x + GEOMETRY.cardWidth + 14, y: card.y + card.h / 2, text: legText(leg) }];
  }),
);

// ---- 缩放和拖动 ----
const viewport = ref<HTMLElement>();
const scale = ref(1);
const MIN_SCALE = 0.3;
const zoomTo = async (value: number, at?: { x: number; y: number }) => {
  const el = viewport.value;
  const next = Math.min(1.5, Math.max(MIN_SCALE, value));
  if (!el || next === scale.value) return;
  const point = at ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 };
  const ratio = next / scale.value;
  const left = (el.scrollLeft + point.x) * ratio - point.x;
  const top = (el.scrollTop + point.y) * ratio - point.y;
  scale.value = next;
  await nextTick();
  el.scrollTo(left, top);
};
const onWheel = (event: WheelEvent) => {
  if (!event.ctrlKey || !viewport.value) return;
  event.preventDefault();
  const box = viewport.value.getBoundingClientRect();
  void zoomTo(scale.value * (event.deltaY < 0 ? 1.1 : 1 / 1.1), { x: event.clientX - box.left, y: event.clientY - box.top });
};
const fit = () => {
  const el = viewport.value;
  if (el) void zoomTo(Math.min(1, (el.clientWidth - 24) / layout.value.width, (window.innerHeight * 0.72) / layout.value.height));
};
const drag = ref<{ x: number; y: number; left: number; top: number }>();
const onDown = (event: PointerEvent) => {
  const el = viewport.value;
  if (!el || event.button !== 0 || event.pointerType === 'touch' || (event.target as Element).closest('.plan-flow-card')) return;
  drag.value = { x: event.clientX, y: event.clientY, left: el.scrollLeft, top: el.scrollTop };
  el.setPointerCapture(event.pointerId);
};
const onMove = (event: PointerEvent) => {
  const from = drag.value;
  if (from) viewport.value?.scrollTo(from.left - event.clientX + from.x, from.top - event.clientY + from.y);
};
const onUp = () => (drag.value = undefined);

/** 成品靠右、上下居中 */
const showTarget = () => {
  const el = viewport.value;
  const placed = layout.value.nodes.get(props.plan.targets[0]?.typeID ?? 0);
  if (el && placed) el.scrollTo(el.scrollWidth, (placed.y + placed.h / 2) * scale.value - el.clientHeight / 2);
};
onMounted(showTarget);
watch(
  () => props.plan.targets.map((target) => target.typeID).join(),
  () => nextTick(showTarget),
);
/** 展开或收起后，刚点的那张卡留在原处；左边放不下它的材料时，往右让出一列 */
let anchor: number | undefined;
watch(layout, async (next, previous) => {
  const el = viewport.value;
  const id = anchor;
  anchor = undefined;
  const before = id === undefined ? undefined : previous.nodes.get(id);
  const after = id === undefined ? undefined : next.nodes.get(id);
  if (!el || !before || !after) return;
  const x = before.x * scale.value - el.scrollLeft;
  const y = before.y * scale.value - el.scrollTop;
  await nextTick();
  const room = after.x > 0 ? Math.min(STEP * scale.value, Math.max(0, el.clientWidth - 24 - GEOMETRY.cardWidth * scale.value)) : 0;
  el.scrollTo(after.x * scale.value - Math.max(x, room), after.y * scale.value - y);
});
const setRefined = (typeID: number, on: boolean) => {
  anchor = typeID;
  emit('refine', typeID, on);
};
const setMethod = (typeID: number, method: 'buy' | 'build') => {
  anchor = typeID;
  emit('method', typeID, method);
};
const toggle = (typeID: number) => {
  anchor = typeID;
  emit('toggle', typeID);
};
</script>

<template>
  <div class="plan-flow" role="group" :aria-label="i18n.t('plan.flow.label')">
    <div class="plan-flow-bar">
      <span class="plan-flow-hint">{{ $t('help.controls') }}<HelpHint :label="$t('help.controls')">{{ i18n.t('plan.flow.hint') }}</HelpHint></span>
      <span v-if="stockOn" class="plan-flow-hint"><i class="plan-flow-key" />{{ i18n.t('plan.flow.short') }}</span>
      <n-checkbox v-model:checked="showBlueprints" size="small" class="plan-flow-show">{{ i18n.t('plan.bp.show') }}</n-checkbox>
      <n-button-group size="tiny" class="plan-flow-zoom">
        <n-button :aria-label="i18n.t('plan.flow.zoomOut')" :title="i18n.t('plan.flow.zoomOut')" @click="zoomTo(scale / 1.2)">−</n-button>
        <n-button :title="i18n.t('plan.flow.zoomReset')" @click="zoomTo(1)">{{ Math.round(scale * 100) }}%</n-button>
        <n-button :aria-label="i18n.t('plan.flow.zoomIn')" :title="i18n.t('plan.flow.zoomIn')" @click="zoomTo(scale * 1.2)">+</n-button>
        <n-button @click="fit">{{ i18n.t('plan.flow.fit') }}</n-button>
      </n-button-group>
    </div>
    <div
      ref="viewport"
      class="plan-flow-scroll"
      :class="{ 'is-dragging': drag }"
      @wheel="onWheel"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
      @pointercancel="onUp"
    >
      <div class="plan-flow-size" :style="{ width: `${layout.width * scale}px`, height: `${layout.height * scale}px` }">
        <div
          class="plan-flow-stage"
          :style="{ width: `${layout.width}px`, height: `${layout.height}px`, transform: `scale(${scale})` }"
        >
          <svg class="plan-flow-edges" :width="layout.width" :height="layout.height" aria-hidden="true">
            <path
              v-for="edge in layout.edges"
              :key="`${edge.from}-${edge.to}`"
              :d="edge.path"
              class="plan-flow-edge"
              :class="{
                'is-short': isShort(edge.from),
                'is-lit': edgeLit(edge.from, edge.to),
                'is-dim': related && !edgeLit(edge.from, edge.to),
              }"
            >
              <title>{{ edgeTitle(edge) }}</title>
            </path>
          </svg>
          <span
            v-for="mark in marks"
            :key="mark.key"
            class="plan-flow-truck"
            :class="{ 'is-dim': related && !edgeLit(mark.from, mark.to) }"
            :style="{ left: `${mark.x}px`, top: `${mark.y}px` }"
            :title="mark.text"
            role="img"
            :aria-label="mark.text"
          >
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
              <path d="M1 3h8v7H1zM10 5h3l2 3v2h-5zM2.500 12a1.500 1.500 0 1 0 3 0 1.500 1.500 0 1 0-3 0zM10.500 12a1.500 1.500 0 1 0 3 0 1.500 1.500 0 1 0-3 0z" />
            </svg>
          </span>
          <div
            v-for="entry in cards"
            :key="entry.typeID"
            class="plan-flow-card"
            :class="{
              'is-dim': dimmed(entry.typeID),
              'is-focus': focus === entry.typeID,
              'is-root': entry.root,
              'is-missing': noPrice(entry.node),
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
            <div v-if="entry.uses > 1 || entry.node.fromStock > 0 || share(entry.typeID) > 0 || freight?.has(entry.typeID)" class="plan-flow-chips">
              <span v-if="freight?.has(entry.typeID)" class="plan-flow-chip is-freight"
                >{{ freight.get(entry.typeID)!.cost === 0 ? i18n.t('plan.freight.chipTime', { time: formatJobDuration(freight.get(entry.typeID)!.seconds) }) : i18n.t('plan.cost.kind.freight') }}
                <PriceText v-if="freight.get(entry.typeID)!.cost > 0" inline compact currency="" :value="freight.get(entry.typeID)!.cost"
              /></span>
              <span v-if="entry.node.fromStock > 0" class="plan-flow-chip is-stock">{{
                i18n.t('plan.tree.fromStock', { n: whole(entry.node.fromStock) })
              }}</span>
              <span v-if="share(entry.typeID) > 0" class="plan-flow-chip">{{ i18n.t('plan.refine.chip', { n: share(entry.typeID) }) }}</span>
              <span v-if="entry.uses > 1" class="plan-flow-chip">{{ i18n.t('plan.flow.uses', { n: entry.uses }) }}</span>
            </div>
            <button
              v-if="entry.expandable"
              type="button"
              class="plan-flow-fold"
              :aria-label="entry.expanded ? i18n.t('plan.flow.fold') : i18n.t('plan.flow.unfold')"
              :title="entry.expanded ? i18n.t('plan.flow.fold') : i18n.t('plan.flow.unfold')"
              @click.stop="toggle(entry.typeID)"
            >
              {{ entry.expanded ? '−' : '+' }}
            </button>
            <div class="plan-flow-title" :title="nameOf(entry.typeID)">
              <TypeImage :typeid="entry.typeID" class="plan-flow-icon" />
              <span class="plan-flow-name" @click.stop
                ><TypeLabel :type-id="entry.typeID" :name="nameOf(entry.typeID)" :icon="false"
              /></span>
            </div>
            <div class="plan-flow-line">
              <span class="num">
                {{ whole(entry.node.demand) }}
                <template v-if="unitOf(entry.node) !== undefined">
                  × <PriceText inline compact currency="" :value="unitOf(entry.node)!" />
                </template>
              </span>
              <b v-if="unitOf(entry.node) !== undefined" class="num">
                <PriceText inline compact :value="unitOf(entry.node)! * needed(entry.node)" />
              </b>
              <span v-else-if="noPrice(entry.node)" class="plan-flow-none">{{ i18n.t('prices.none') }}</span>
              <span v-else>{{ entry.node.self ? i18n.t('plan.tree.self') : pricesLoading ? '…' : '—' }}</span>
            </div>
            <div v-if="entry.node.recipe" class="plan-flow-line" @click.stop>
              <span v-if="entry.root" class="plan-flow-note">{{ i18n.t('plan.flow.target') }}</span>
              <PlanSource
                v-else
                :value="entry.node.method"
                :options="sourcesOf(entry.node)"
                :label="i18n.t('plan.tree.method')"
                @change="(method) => setMethod(entry.typeID, method)"
              />
              <span class="plan-flow-save" :title="cheaper(entry.node, compares.get(entry.typeID), evaluations?.get(entry.typeID))">{{
                cheaper(entry.node, compares.get(entry.typeID), evaluations?.get(entry.typeID))
              }}</span>
            </div>
            <div v-else-if="supplies.has(entry.typeID)" class="plan-flow-line" @click.stop>
              <PlanSource
                :value="entry.node.self ? 'own' : 'buy'"
                :options="supplySources(supplies.get(entry.typeID)!)"
                :label="i18n.t('plan.tree.method')"
                @change="(value) => emit('supply', entry.typeID, value === 'own')"
              />
            </div>
            <div v-else-if="refinable.has(entry.typeID)" class="plan-flow-line" @click.stop>
              <PlanSource
                :value="isRefined(entry.typeID) ? 'refine' : 'buy'"
                :options="refineSources"
                :label="i18n.t('plan.tree.method')"
                @change="(value) => setRefined(entry.typeID, value === 'refine')"
              />
              <span v-if="hintOf(entry.typeID)" class="plan-flow-save" :class="{ 'is-none': !hintOf(entry.typeID)!.good }" :title="hintOf(entry.typeID)!.text">{{ hintOf(entry.typeID)!.text }}</span>
            </div>
            <div v-if="taskLocation(entry.node)" class="plan-flow-line plan-flow-task" @click.stop>
              <span class="num">{{ amountText(entry.node, whole) }}</span>
              <BlueprintLevels
                v-if="entry.node.recipe?.kind === 'manufacturing'"
                :node="entry.node"
                :name="nameOf(entry.typeID)"
                @save="(value) => emit('blueprint', entry.node.recipe!.blueprintTypeID, value)"
              />
              <button v-if="canInvent(entry.node)" type="button" class="plan-flow-link" @click="focus = entry.typeID">
                {{ i18n.t('plan.flow.invention') }}
              </button>
              <button v-else-if="entry.node.recipe?.kind === 'blueprint'" type="button" class="plan-flow-link" @click="focus = entry.typeID">
                {{ i18n.t('plan.copy.title') }}
              </button>
              <router-link :to="taskLocation(entry.node)!" class="plan-flow-link" :title="i18n.t('plan.flow.openTask')">{{
                i18n.t('plan.flow.openTaskShort')
              }}</router-link>
            </div>
          </div>
          <div
            v-for="entry in refineCards"
            :key="entry.typeID"
            class="plan-flow-card is-refine"
            :class="{ 'is-dim': dimmed(entry.typeID), 'is-focus': focus === entry.typeID }"
            :style="{
              left: `${layout.nodes.get(entry.typeID)!.x}px`,
              top: `${layout.nodes.get(entry.typeID)!.y}px`,
              width: `${GEOMETRY.cardWidth}px`,
              height: `${layout.nodes.get(entry.typeID)!.h}px`,
            }"
            tabindex="0"
            :aria-label="labelOf(entry.typeID)"
            :aria-pressed="focus === entry.typeID"
            @click="toggleFocus(entry.typeID)"
            @keydown.enter.self="toggleFocus(entry.typeID)"
            @keydown.space.self.prevent="toggleFocus(entry.typeID)"
          >
            <button
              v-if="entry.expandable"
              type="button"
              class="plan-flow-fold"
              :aria-label="entry.expanded ? i18n.t('plan.flow.fold') : i18n.t('plan.flow.unfold')"
              :title="entry.expanded ? i18n.t('plan.flow.fold') : i18n.t('plan.flow.unfold')"
              @click.stop="toggle(entry.typeID)"
            >
              {{ entry.expanded ? '−' : '+' }}
            </button>
            <PlanRefineCard :mix="refined!" :ore="entry.ore" :name-of="nameOf" :system-name="systemName" @details="emit('details')" />
          </div>
          <div
            v-for="entry in inputCards"
            :key="entry.typeID"
            class="plan-flow-card is-refine"
            :class="{ 'is-dim': dimmed(entry.typeID), 'is-focus': focus === entry.typeID }"
            :style="{
              left: `${layout.nodes.get(entry.typeID)!.x}px`,
              top: `${layout.nodes.get(entry.typeID)!.y}px`,
              width: `${GEOMETRY.cardWidth}px`,
              height: `${layout.nodes.get(entry.typeID)!.h}px`,
            }"
            tabindex="0"
            :aria-label="labelOf(entry.typeID)"
            :aria-pressed="focus === entry.typeID"
            @click="toggleFocus(entry.typeID)"
            @keydown.enter.self="toggleFocus(entry.typeID)"
            @keydown.space.self.prevent="toggleFocus(entry.typeID)"
          >
            <div class="plan-flow-title" :title="labelOf(entry.typeID)">
              <TypeImage :typeid="entry.input.typeID" :variation="entry.input.copy ? 'bpc' : undefined" class="plan-flow-icon" />
              <span class="plan-flow-name" @click.stop><TypeLabel :type-id="entry.input.typeID" :name="labelOf(entry.typeID)" :icon="false" /></span>
            </div>
            <div class="plan-flow-line">
              <span class="num">{{ entry.input.copy ? i18n.t(entry.input.copy.own ? 'plan.copy.t1Own' : 'plan.copy.t1Buy', { n: whole(Math.ceil(entry.input.quantity - 1e-6)) }) : whole(entry.input.quantity) }}</span>
              <b v-if="Number.isFinite(inputCost(entry))" class="num"><PriceText inline compact :value="inputCost(entry)" /></b>
              <span v-else>{{ pricesLoading ? '…' : '—' }}</span>
            </div>
          </div>
          <div
            v-for="entry in blueprintCards"
            :key="entry.typeID"
            class="plan-flow-card is-refine"
            :class="{ 'is-dim': dimmed(entry.typeID), 'is-focus': focus === entry.typeID }"
            :style="{
              left: `${layout.nodes.get(entry.typeID)!.x}px`,
              top: `${layout.nodes.get(entry.typeID)!.y}px`,
              width: `${GEOMETRY.cardWidth}px`,
              height: `${layout.nodes.get(entry.typeID)!.h}px`,
            }"
            tabindex="0"
            :aria-label="labelOf(entry.typeID)"
            :aria-pressed="focus === entry.typeID"
            @click="toggleFocus(entry.typeID)"
            @keydown.enter.self="toggleFocus(entry.typeID)"
            @keydown.space.self.prevent="toggleFocus(entry.typeID)"
          >
            <div class="plan-flow-title" :title="labelOf(entry.typeID)">
              <TypeImage :typeid="entry.product.recipe!.blueprintTypeID" :variation="usesCopy(entry.product) ? 'bpc' : 'bp'" class="plan-flow-icon" />
              <span class="plan-flow-name" @click.stop><TypeLabel :type-id="entry.product.recipe!.blueprintTypeID" :name="labelOf(entry.typeID)" :icon="false" /></span>
            </div>
            <BlueprintRow
              compact
              :node="entry.product"
              :prefs="blueprints[entry.product.typeID]"
              :owned="ownedOf(entry.product.recipe!.blueprintTypeID)"
              :prices-loading="pricesLoading"
              @change="(patch) => emit('source', entry.product.typeID, patch)"
            />
          </div>
        </div>
      </div>
    </div>
    <div v-if="focusNode && hasBlueprint(focusNode)" class="plan-flow-detail">
      <strong><TypeLabel :type-id="focusNode.typeID" :name="nameOf(focusNode.typeID)" :icon="false" /> · {{ i18n.t(focusNode.recipe!.kind === 'blueprint' ? 'plan.copy.title' : 'plan.bp.title') }}</strong>
      <BlueprintRow
        :node="focusNode"
        :prefs="blueprints[focusNode.typeID]"
        :owned="ownedOf(focusNode.recipe!.blueprintTypeID)"
        :prices-loading="pricesLoading"
        @change="(patch) => emit('source', focusNode!.typeID, patch)"
      />
      <InventionRow
        v-if="env && canInvent(focusNode)"
        :source="focusNode.recipe!.invention!"
        :goal="focusNode.recipe!.kind === 'blueprint'"
        :used-relic="focusNode.invention?.source.relic ? focusNode.invention.source.t1BlueprintTypeID : undefined"
        :prefs="inventions[focusNode.typeID] ?? defaultPrefs()"
        :priced="priced[focusNode.typeID]"
        :links="scienceLocations(focusNode, inventions[focusNode.typeID] ?? defaultPrefs())"
        :env="env"
        :decryptors="decryptors"
        :prices="prices"
        :name-of="nameOf"
        @prefs="(patch) => emit('invention', focusNode!.typeID, patch)"
      />
    </div>
  </div>
</template>

<style scoped>
.plan-flow {
  --plan-blue: #3f78c4;
  --plan-orange: #e2571c;
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
}
.plan-flow-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s4);
}
.plan-flow-hint {
  font-size: var(--t-sm);
  color: var(--muted);
}
.plan-flow-key {
  display: inline-block;
  width: 22px;
  margin-right: 6px;
  vertical-align: middle;
  border-top: 2px dashed var(--plan-orange);
}
.plan-flow-zoom {
  margin-left: auto;
}
.plan-flow-scroll {
  overflow: auto;
  max-height: 72vh;
  max-width: 100%;
  padding: 0 12px;
  cursor: grab;
}
.plan-flow-scroll.is-dragging {
  cursor: grabbing;
  user-select: none;
}
.plan-flow-size {
  margin-inline: auto;
}
.plan-flow-stage {
  position: relative;
  transform-origin: 0 0;
}
.plan-flow-edges {
  position: absolute;
  inset: 0;
  overflow: visible;
  pointer-events: none;
}
.plan-flow-edge {
  fill: none;
  stroke: var(--plan-blue);
  stroke-width: 2;
  pointer-events: stroke;
}
.plan-flow-edge.is-short {
  stroke: var(--plan-orange);
  stroke-dasharray: 8 5;
}
.plan-flow-edge.is-lit {
  stroke-width: 3.5;
}
.plan-flow-edge.is-dim {
  opacity: 0.2;
}
/* 卡片高度由布局算好，行高用固定像素，内容正好放下 */
.plan-flow-card {
  position: absolute;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  border: 1px solid var(--line-strong, var(--line));
  border-radius: 6px;
  background: var(--panel);
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}
.plan-flow-card.is-root {
  border-color: var(--accent);
}
.plan-flow-card.is-refine {
  border-style: dashed;
}
.plan-flow-save.is-none {
  color: var(--muted);
}
.plan-flow-card.is-focus {
  box-shadow: 0 0 0 2px var(--accent);
}
.plan-flow-card.is-dim {
  opacity: 0.35;
}
.plan-flow-card.is-missing {
  border-color: var(--danger);
}
.plan-flow-chips {
  position: absolute;
  top: -10px;
  right: 8px;
  display: flex;
  gap: 4px;
}
.plan-flow-chip {
  padding: 0 6px;
  border: 1px solid var(--line-strong, var(--line));
  border-radius: 9px;
  background: var(--panel);
  color: var(--text-soft, var(--muted));
  font-size: 11px;
  line-height: 16px;
  white-space: nowrap;
}
.plan-flow-chip.is-freight {
  border-color: #9a7bea;
}
.plan-flow-truck {
  position: absolute;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  margin: -10px 0 0 -10px;
  border: 1px solid #9a7bea;
  border-radius: 50%;
  background: var(--panel);
}
.plan-flow-truck path {
  fill: var(--text);
}
.plan-flow-truck.is-dim {
  opacity: 0.2;
}
.plan-flow-chip.is-stock {
  border-color: var(--ok);
  color: var(--ok);
}
.plan-flow-title {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  height: 34px;
  font-size: 13px;
  font-weight: 600;
  line-height: 17px;
}
.plan-flow-icon {
  width: 32px;
  height: 32px;
  flex: none;
}
.plan-flow-name {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
}
.plan-flow-name :deep(*) {
  white-space: normal;
}
.plan-flow-fold {
  position: absolute;
  top: 50%;
  left: -11px;
  width: 22px;
  height: 22px;
  margin-top: -11px;
  padding: 0;
  border: 1px solid var(--plan-blue);
  border-radius: 50%;
  background: var(--panel);
  color: var(--text);
  font-size: 15px;
  line-height: 18px;
  cursor: pointer;
}
.plan-flow-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  white-space: nowrap;
}
.plan-flow-none {
  color: var(--danger);
}
.plan-flow-note {
  color: var(--accent);
}
.plan-flow-save {
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--ok);
}
.plan-flow-task {
  color: var(--muted);
}
.plan-flow-link {
  min-width: 0;
  padding: 0;
  border: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  background: none;
  color: var(--accent);
  font: inherit;
  text-decoration: none;
  cursor: pointer;
}
.plan-flow-link:hover {
  text-decoration: underline;
}
.plan-flow-detail {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s2);
  border: 1px solid var(--line);
  border-radius: 6px;
}
</style>
