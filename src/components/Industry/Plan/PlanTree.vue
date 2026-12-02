<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import PriceText from '@/components/Price/PriceText.vue';
import TypeImage from '@/components/Type/TypeImage.vue';
import TypeLabel from '@/components/Type/TypeLabel.vue';
import type { NodeCompare } from '@/tools/industry/plan/profit';
import type { TreeRow } from '@/tools/industry/plan/tree';
import type { NodeMethod } from '@/tools/industry/plan/types';

/**
 * 物料树：左边是物品与用量，右边是买 / 造并排对比和三态按钮（买 | 造 | 自动，点选即固定）。
 * 同一物品在多处出现时只在第一处展开，其余标「已合并」。缺价格的节点红框。
 */
defineProps<{
  rows: TreeRow[];
  compares: Map<number, NodeCompare>;
  prices: Map<number, number>;
  nameOf: (typeID: number) => string;
  pricesLoading: boolean;
}>();
const emit = defineEmits<{ method: [typeID: number, method: NodeMethod]; toggle: [typeID: number] }>();
const i18n = useI18n();
const compact = (value: number) => value.toLocaleString(i18n.locale.value, { maximumFractionDigits: 0 });
const METHODS: NodeMethod[] = ['buy', 'build', 'auto'];
</script>

<template>
  <div class="plan-tree" role="tree">
    <div
      v-for="row in rows"
      :key="row.key"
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
        <span class="plan-badges">
          <span v-if="row.merged" class="plan-badge">{{ i18n.t('plan.tree.merged', { total: compact(row.node.demand) }) }}</span>
          <template v-else-if="row.node.method === 'build'">
            <span class="plan-badge plan-badge-build">
              {{ i18n.t('plan.tree.runs', { runs: compact(row.node.runs) }) }}
            </span>
            <span v-if="row.node.recipe?.kind === 'manufacturing'" class="plan-badge" :title="i18n.t(row.node.origin === 'invented' ? 'plan.tree.meInvented' : 'plan.tree.meAssumed')">
              ME{{ row.node.me }}/TE{{ row.node.te }}
              <em>{{ i18n.t(row.node.origin === 'invented' ? 'plan.tree.invented' : 'plan.tree.assumed') }}</em>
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
          <span v-else-if="row.node.self" class="plan-badge plan-badge-self">{{ i18n.t('plan.tree.self') }}</span>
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
        <template v-if="row.node.recipe">
          <div class="plan-seg" role="group" :aria-label="i18n.t('plan.tree.method')">
            <button
              v-for="method in METHODS"
              :key="method"
              type="button"
              :class="{ 'is-active': row.node.requested === method }"
              :title="i18n.t(`plan.tree.methodTip.${method}`)"
              @click="emit('method', row.typeID, method)"
            >
              {{ i18n.t(`plan.tree.method${method === 'buy' ? 'Buy' : method === 'build' ? 'Build' : 'Auto'}`) }}
            </button>
          </div>
        </template>
        <span v-else class="plan-badge">{{ i18n.t('plan.tree.methodBuy') }}</span>
      </div>
    </div>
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
.plan-seg {
  display: inline-flex;
  border: 1px solid var(--line);
  border-radius: 4px;
  overflow: hidden;
}
.plan-seg button {
  padding: 2px 10px;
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
.plan-empty {
  padding: var(--s4);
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
