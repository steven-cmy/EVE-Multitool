<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { Mode, Plan } from '@/modules/pi/domain/chain';
import { buildFlow, layoutFlow, relatedNodes } from '@/modules/pi/domain/flow';

/**
 * PI 配方流程图：从左到右，原材料（P0）在最左，目标产物在最右。
 * 每个物品一张卡，卡里有买 / 自产切换、推荐星标和“是否在别的星球做”；点一张卡高亮它的全部上下游。
 * 数量全部来自 `planChain` 的结果，这里只负责摆放。
 */
const props = defineProps<{
  plan: Plan;
  target: number;
  nameOf: (typeID: number) => string;
  prices: ReadonlyMap<number, number>;
  recommended: (typeID: number) => Mode | undefined;
  shipped: ReadonlySet<number>;
}>();
const emit = defineEmits<{
  mode: [typeID: number, mode: Mode];
  shipped: [typeID: number, value: boolean];
}>();
const i18n = useI18n();

const GEOMETRY = { cardWidth: 212, cardHeight: 118, gapX: 64, gapY: 12, headerHeight: 28 };
const flow = computed(() => buildFlow(props.plan));
const layout = computed(() => layoutFlow(flow.value, GEOMETRY));

const focus = ref<number>();
const related = computed(() => (focus.value ? relatedNodes(flow.value.edges, focus.value) : undefined));
const dimmed = (typeID: number) => related.value !== undefined && !related.value.has(typeID);
const edgeLit = (from: number, to: number) => related.value?.has(from) === true && related.value.has(to);
const toggleFocus = (typeID: number) => {
  focus.value = focus.value === typeID ? undefined : typeID;
};

const num = (value: number, digits = 2) => value.toLocaleString(i18n.locale.value, { maximumFractionDigits: digits });
const columnLabel = (tier: number) => (tier === 0 ? i18n.t('pi.flow.raw') : `P${tier}`);
const edgeTitle = (edge: { from: number; to: number; perHour: number }) =>
  `${props.nameOf(edge.from)} → ${props.nameOf(edge.to)}: ${num(edge.perHour)}/h`;
</script>

<template>
  <div class="pi-flow" role="group" :aria-label="$t('pi.flow.label')">
    <p class="pi-flow-hint">{{ $t('pi.flow.hint') }}</p>
    <div class="pi-flow-scroll">
      <div class="pi-flow-stage" :style="{ width: `${layout.width}px`, height: `${layout.height}px` }">
        <div
          v-for="(column, c) in flow.columns"
          :key="column.tier"
          class="pi-flow-colhead"
          :style="{ left: `${c * (GEOMETRY.cardWidth + GEOMETRY.gapX)}px`, width: `${GEOMETRY.cardWidth}px` }"
        >
          {{ columnLabel(column.tier) }}
        </div>
        <svg class="pi-flow-edges" :width="layout.width" :height="layout.height" aria-hidden="true">
          <path
            v-for="edge in layout.edges"
            :key="`${edge.from}-${edge.to}`"
            :d="edge.path"
            class="pi-flow-edge"
            :class="{ 'is-lit': edgeLit(edge.from, edge.to), 'is-dim': related && !edgeLit(edge.from, edge.to) }"
          >
            <title>{{ edgeTitle(edge) }}</title>
          </path>
        </svg>
        <template v-for="column in flow.columns" :key="column.tier">
          <div
            v-for="node in column.nodes"
            :key="node.typeID"
            class="pi-flow-card"
            :class="{ 'is-dim': dimmed(node.typeID), 'is-focus': focus === node.typeID, 'is-buy': node.mode === 'buy', 'is-target': node.typeID === target }"
            :style="{
              left: `${layout.nodes.get(node.typeID)!.x}px`,
              top: `${layout.nodes.get(node.typeID)!.y}px`,
              width: `${GEOMETRY.cardWidth}px`,
              height: `${GEOMETRY.cardHeight}px`,
            }"
            tabindex="0"
            :aria-pressed="focus === node.typeID"
            @click="toggleFocus(node.typeID)"
            @keydown.enter.self="toggleFocus(node.typeID)"
            @keydown.space.self.prevent="toggleFocus(node.typeID)"
          >
            <div class="pi-flow-name" @click.stop>
              <TypeLabel :type-id="node.typeID" :name="nameOf(node.typeID)" />
            </div>
            <div class="pi-flow-meta">
              <span class="pi-flow-tier">P{{ node.tier }}</span>
              <span class="num">{{ num(node.perHour) }}/h</span>
              <span v-if="node.mode === 'make' && node.schematic" class="num pi-flow-fac">
                {{ num(node.factories) }} → {{ node.factoriesCeil }}
              </span>
              <span v-else-if="node.mode === 'make'" class="pi-flow-fac">{{ $t('pi.recipe.extractNote') }}</span>
            </div>
            <div class="pi-flow-meta">
              <span class="pi-flow-price"><PriceText :value="prices.get(node.typeID)" /></span>
              <span v-if="node.mode === 'buy' && node.purchaseCost" class="num pi-flow-buy">
                −<PriceText :value="node.purchaseCost" />
              </span>
            </div>
            <div class="pi-flow-actions" @click.stop>
              <span v-if="node.typeID === target" class="pi-flow-target">{{ $t('pi.recipe.make') }}</span>
              <n-radio-group
                v-else
                size="tiny"
                :value="node.mode"
                @update:value="(value: Mode) => emit('mode', node.typeID, value)"
              >
                <n-radio-button value="make">
                  {{ node.tier === 0 ? $t('pi.recipe.extract') : $t('pi.recipe.make') }}<template v-if="recommended(node.typeID) === 'make'"> ★</template>
                </n-radio-button>
                <n-radio-button value="buy">
                  {{ $t('pi.recipe.buy') }}<template v-if="recommended(node.typeID) === 'buy'"> ★</template>
                </n-radio-button>
              </n-radio-group>
              <n-checkbox
                v-if="node.mode === 'make' && node.tier > 0 && node.typeID !== target"
                size="small"
                :checked="shipped.has(node.typeID)"
                :title="$t('pi.recipe.shipped')"
                @update:checked="(value: boolean) => emit('shipped', node.typeID, value)"
              >
                {{ $t('pi.flow.shippedShort') }}
              </n-checkbox>
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pi-flow {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
}
.pi-flow-hint {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
.pi-flow-scroll {
  overflow: auto;
  max-width: 100%;
  padding-bottom: var(--s2);
}
.pi-flow-stage {
  position: relative;
}
.pi-flow-colhead {
  position: absolute;
  top: 0;
  text-align: center;
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--muted);
  letter-spacing: 0.04em;
}
.pi-flow-edges {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.pi-flow-edge {
  fill: none;
  stroke: var(--border, rgba(128, 128, 128, 0.45));
  stroke-width: 1.5;
  pointer-events: stroke;
}
.pi-flow-edge.is-lit {
  stroke: var(--accent, #ff9900);
  stroke-width: 2.5;
}
.pi-flow-edge.is-dim {
  opacity: 0.2;
}
.pi-flow-card {
  position: absolute;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--s2);
  border: 1px solid var(--border, rgba(128, 128, 128, 0.35));
  border-radius: 6px;
  background: var(--panel-inset, var(--panel, transparent));
  font-size: var(--t-sm);
  cursor: pointer;
  overflow: hidden;
}
.pi-flow-card.is-buy {
  border-style: dashed;
}
.pi-flow-card.is-target {
  border-color: var(--accent, #ff9900);
}
.pi-flow-card.is-focus {
  box-shadow: 0 0 0 2px var(--accent, #ff9900);
}
.pi-flow-card.is-dim {
  opacity: 0.35;
}
.pi-flow-name {
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pi-flow-meta {
  display: flex;
  gap: var(--s2);
  align-items: baseline;
  white-space: nowrap;
  color: var(--muted);
}
.pi-flow-tier {
  padding: 0 4px;
  border-radius: 3px;
  border: 1px solid var(--border, rgba(128, 128, 128, 0.35));
  font-size: 0.75em;
}
.pi-flow-actions {
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin-top: auto;
}
.pi-flow-target {
  color: var(--muted);
}
</style>
