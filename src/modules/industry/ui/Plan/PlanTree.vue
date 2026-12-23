<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import BlueprintLevels from './BlueprintLevels.vue';
import InventionRow from './InventionRow.vue';
import PlanSource from './PlanSource.vue';
import { useNodeInfo } from './useNodeInfo';
import PriceText from '@/shared/price/PriceText.vue';
import TypeImage from '@/shared/type/TypeImage.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { NodeCompare } from '@/modules/industry/domain/plan/profit';
import type { TreeRow } from '@/modules/industry/domain/plan/tree';
import type { PlanNode } from '@/modules/industry/domain/plan/resolve';
import type { PlanEnv } from '@/modules/industry/domain/plan/env';
import type { NodeEvaluation, PricedDecryptor } from '@/modules/industry/domain/plan/optimize';
import { DEFAULT_INVENTION_PREFS, type InventionPrefs } from '@/modules/industry/domain/plan/types';

/**
 * 物料树：左边是物品与用量，右边是买 / 自己造并排对比和来源选择；手机上代替树状图。
 * 同一物品在多处出现时只在第一处展开，其余标「已合并」。缺价格的节点红框。
 */
defineProps<{
  rows: TreeRow[];
  compares: Map<number, NodeCompare>;
  /** 每个物品的单价；自己造的是单位造价。价格没取完时为空 */
  units?: ReadonlyMap<number, number>;
  prices: Map<number, number>;
  nameOf: (typeID: number) => string;
  pricesLoading: boolean;
  /** 最优推荐的逐节点评估（价格没取完时为空） */
  evaluations?: ReadonlyMap<number, NodeEvaluation>;
  inventions: Record<number, InventionPrefs>;
  decryptors: PricedDecryptor[];
  env?: PlanEnv;
}>();
const emit = defineEmits<{
  method: [typeID: number, method: 'buy' | 'build'];
  toggle: [typeID: number];
  blueprint: [blueprintTypeID: number, value: { me: number; te: number } | undefined];
  invention: [typeID: number, patch: Partial<InventionPrefs>];
}>();
const i18n = useI18n();
const compact = (value: number) => value.toLocaleString(i18n.locale.value, { maximumFractionDigits: 0 });
const { sources, cheaper, taskLocation } = useNodeInfo();
/** 蓝图来源：库里的 ESI / 手填、发明产出、买的 BPC，其余是假设值 */
const originKey = (node: PlanNode): 'esi' | 'manual' | 'invented' | 'bought' | 'assumed' =>
  node.origin === 'library' ? (node.blueprint?.source ?? 'manual') : node.origin;
const ICONS = { esi: '◉', manual: '✎', invented: '⚗', bought: '$', assumed: '≈' } as const;
const originIcon = (node: PlanNode) => ICONS[originKey(node)];
const originLabel = (node: PlanNode) => i18n.t(`plan.tree.src.${originKey(node)}`);
const originTip = (node: PlanNode) => {
  const key = originKey(node);
  if (key === 'esi' || key === 'manual') {
    const bp = node.blueprint;
    const runs =
      bp && !bp.original && Number.isFinite(bp.ownedRuns)
        ? i18n.t('plan.tree.ownedRuns', { have: compact(bp.ownedRuns), need: compact(bp.neededRuns) })
        : i18n.t('plan.tree.bpoOwned');
    return i18n.t(key === 'esi' ? 'plan.tree.srcEsiTip' : 'plan.tree.srcManualTip') + ' · ' + runs;
  }
  return i18n.t(`plan.tree.srcTip.${key}`);
};
const defaultPrefs = (): InventionPrefs => ({ ...DEFAULT_INVENTION_PREFS });
</script>

<template>
  <div class="plan-tree" role="tree">
    <template v-for="row in rows" :key="row.key">
    <div
      class="plan-row"
      :class="{
        'is-missing': !pricesLoading && row.node.method === 'buy' && !row.node.self && !prices.has(row.typeID),
        'is-merged': row.merged,
      }"
      :style="{ '--depth': row.depth }"
      role="treeitem"
      :aria-expanded="row.expandable ? row.expanded : undefined"
    >
      <div class="plan-name">
        <button
          v-if="row.expandable"
          type="button"
          class="plan-toggle"
          :aria-label="row.expanded ? i18n.t('plan.tree.collapse') : i18n.t('plan.tree.expand')"
          @click="emit('toggle', row.typeID)"
        >
          {{ row.expanded ? '▾' : '▸' }}
        </button>
        <span v-else class="plan-toggle plan-toggle-empty" />
        <TypeImage :typeid="row.typeID" class="plan-icon" />
        <TypeLabel :type-id="row.typeID" :name="nameOf(row.typeID)" :icon="false" />
        <span v-if="!row.merged && row.depth > 0 && cheaper(row.node, compares.get(row.typeID), evaluations?.get(row.typeID))" class="plan-rec">
          {{ cheaper(row.node, compares.get(row.typeID), evaluations?.get(row.typeID)) }}
        </span>
        <span class="plan-badges">
          <span v-if="row.merged" class="plan-badge">{{ i18n.t('plan.tree.merged', { total: compact(row.node.demand) }) }}</span>
          <template v-else-if="row.node.method === 'build'">
            <span v-if="row.node.runs > 0" class="plan-badge plan-badge-build">
              {{ i18n.t('plan.tree.runs', { runs: compact(row.node.runs) }) }}
            </span>
            <span
              v-if="row.node.runs > 0 && row.node.recipe?.kind === 'manufacturing'"
              class="plan-badge"
              :class="{ 'plan-badge-owned': row.node.origin === 'library' }"
              :title="originTip(row.node)"
            >
              <BlueprintLevels
                :node="row.node"
                :name="nameOf(row.typeID)"
                @save="(value) => emit('blueprint', row.node.recipe!.blueprintTypeID, value)"
              />
              <em>{{ originIcon(row.node) }} {{ originLabel(row.node) }}</em>
            </span>
            <span v-if="row.node.invention" class="plan-badge" :title="i18n.t('plan.tree.inventionTip', { p: (row.node.invention.probability * 100).toFixed(1) })">
              {{ i18n.t('plan.tree.bpc', { n: row.node.invention.bpcCount }) }}
            </span>
            <span v-if="row.node.surplus > 0" class="plan-badge plan-badge-surplus">
              {{ i18n.t('plan.tree.surplus', { n: compact(row.node.surplus) }) }}
            </span>
            <span v-if="row.node.jobPlan && row.node.jobPlan.jobs.length > 1" class="plan-badge">
              {{ i18n.t('plan.tree.jobs', { n: row.node.jobPlan.jobs.length }) }}
            </span>
          </template>
          <span v-if="!row.merged && row.node.method === 'build' && units?.has(row.typeID)" class="plan-badge plan-badge-made" :title="i18n.t('plan.tree.unitCostTip')">
            {{ i18n.t('plan.tree.unitCost') }} <PriceText inline :value="units.get(row.typeID)!" />
          </span>
          <span v-else-if="row.node.self" class="plan-badge plan-badge-self">{{ i18n.t('plan.tree.self') }}</span>
          <span v-if="!row.merged && row.node.fromStock > 0" class="plan-badge plan-badge-stock" :title="i18n.t('plan.tree.fromStockTip')">
            {{ i18n.t('plan.tree.fromStock', { n: compact(row.node.fromStock) }) }}
          </span>
        </span>
      </div>

      <div class="plan-qty num">{{ compact(row.quantity) }}</div>

      <div class="plan-compare">
        <template v-if="row.node.recipe && !row.merged">
          <span class="plan-cmp" :class="{ 'is-current': row.node.method === 'buy' }">
            <small>{{ i18n.t('plan.tree.buy') }}</small>
            <PriceText v-if="compares.get(row.typeID)?.buy !== undefined" :value="compares.get(row.typeID)!.buy!" compact />
            <span v-else class="plan-dash">—</span>
          </span>
          <span class="plan-cmp" :class="{ 'is-current': row.node.method === 'build' }">
            <small>{{ i18n.t('plan.tree.build') }}</small>
            <PriceText v-if="compares.get(row.typeID)?.build !== undefined" :value="compares.get(row.typeID)!.build!" compact />
            <span v-else class="plan-dash">—</span>
          </span>
        </template>
        <span v-else-if="!row.node.recipe && !row.merged" class="plan-cmp">
          <small>{{ i18n.t('plan.tree.buy') }}</small>
          <PriceText v-if="prices.get(row.typeID) !== undefined" :value="prices.get(row.typeID)! * row.node.demand" compact />
          <span v-else class="plan-dash" :title="i18n.t('plan.tree.noPrice')">—</span>
        </span>
      </div>

      <div class="plan-method">
        <PlanSource
          v-if="row.node.recipe && row.depth > 0"
          :value="row.node.method"
          :options="sources"
          :label="i18n.t('plan.tree.method')"
          @change="(method) => emit('method', row.typeID, method)"
        />
        <span v-else-if="row.depth > 0" class="plan-badge">{{ i18n.t(row.node.self ? 'plan.tree.self' : 'plan.tree.methodBuy') }}</span>
        <router-link v-if="!row.merged && taskLocation(row.node)" :to="taskLocation(row.node)!" class="plan-open" :title="i18n.t('plan.flow.openTask')">{{
          i18n.t('plan.flow.openTaskShort')
        }}</router-link>
      </div>
    </div>
      <InventionRow
        v-if="env && row.node.method === 'build' && row.node.origin !== 'library' && row.node.runs > 0 && !row.merged && row.node.recipe?.invention"
        class="plan-inv"
        :style="{ '--depth': row.depth }"
        :source="row.node.recipe.invention"
        :prefs="inventions[row.typeID] ?? defaultPrefs()"
        :env="env"
        :decryptors="decryptors"
        :prices="prices"
        :name-of="nameOf"
        @prefs="(patch) => emit('invention', row.typeID, patch)"
      />
    </template>
    <p v-if="rows.length === 0" class="bp-note plan-empty">{{ i18n.t('plan.tree.empty') }}</p>
  </div>
</template>

<style scoped>
.plan-tree {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.plan-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 84px minmax(150px, 220px) auto;
  gap: var(--s2) var(--s3);
  align-items: center;
  padding: var(--s1) var(--s2);
  padding-left: calc(var(--s2) + var(--depth) * 18px);
  border-bottom: 1px solid var(--line);
  border-left: 2px solid transparent;
  font-size: var(--t-sm);
}
.plan-row.is-missing {
  border: 1px solid var(--danger);
  border-radius: 4px;
  background: var(--danger-soft);
}
.plan-row.is-merged {
  opacity: 0.72;
}
.plan-name {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
  min-width: 0;
}
.plan-icon {
  width: 24px;
  height: 24px;
  flex: none;
}
.plan-toggle {
  width: 20px;
  height: 20px;
  flex: none;
  padding: 0;
  border: 0;
  background: none;
  color: var(--muted);
  cursor: pointer;
}
.plan-toggle-empty {
  cursor: default;
}
.plan-badges {
  display: inline-flex;
  flex-wrap: wrap;
  gap: var(--s1);
}
.plan-badge {
  padding: 0 6px;
  border: 1px solid var(--line);
  border-radius: 10px;
  color: var(--muted);
  font-size: 0.78em;
  white-space: nowrap;
}
.plan-badge em {
  font-style: normal;
  opacity: 0.8;
}
.plan-badge-build {
  color: var(--accent);
}
.plan-badge-owned {
  border-color: var(--ok);
}
.plan-badge-stock {
  color: var(--ok);
  border-color: var(--ok);
}
.plan-badge-made {
  color: var(--text);
}
.plan-badge-self {
  color: var(--ok);
}
.plan-qty {
  text-align: right;
}
.plan-compare {
  display: flex;
  gap: var(--s3);
  min-width: 0;
}
.plan-cmp {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-width: 0;
  color: var(--muted);
}
.plan-cmp small {
  font-size: 0.72em;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.plan-cmp.is-current {
  color: var(--text);
  font-weight: 600;
}
.plan-method {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--s1) var(--s3);
}
.plan-open {
  color: var(--accent);
}
.plan-empty {
  padding: var(--s4);
}
.plan-rec {
  color: var(--ok);
  font-size: 0.86em;
}
.plan-inv {
  margin-left: calc(var(--s2) + var(--depth) * 18px + 24px);
}
@media (max-width: 760px) {
  .plan-row {
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas:
      'name qty'
      'compare method';
  }
  .plan-name {
    grid-area: name;
  }
  .plan-qty {
    grid-area: qty;
  }
  .plan-compare {
    grid-area: compare;
  }
  .plan-method {
    grid-area: method;
  }
}
</style>
