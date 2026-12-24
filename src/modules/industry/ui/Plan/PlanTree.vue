<script setup lang="ts">
import { refinedShare, type RefiningMix } from '@/modules/industry/domain/plan/refining';
import { useI18n } from 'vue-i18n';
import BlueprintLevels from './BlueprintLevels.vue';
import BlueprintRow from './BlueprintRow.vue';
import InventionRow from './InventionRow.vue';
import { blueprintWays } from '@/modules/industry/domain/plan/blueprints';
import type { LibraryEntry } from '@/modules/industry/domain/plan/library';
import PlanRefineRows from './PlanRefineRows.vue';
import PlanSource from './PlanSource.vue';
import { useRefineInfo } from './useRefineInfo';
import type { SupplyTool } from '@/modules/industry/domain/plan/types';
import { useNodeInfo } from './useNodeInfo';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';
import TypeImage from '@/shared/type/TypeImage.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { NodeCompare } from '@/modules/industry/domain/plan/profit';
import { rowAmounts, type PlanSort } from '@/modules/industry/domain/plan/tableRow';
import type { TreeRow } from '@/modules/industry/domain/plan/tree';
import type { PlanNode } from '@/modules/industry/domain/plan/resolve';
import type { PlanEnv } from '@/modules/industry/domain/plan/env';
import type { NodeEvaluation, PricedDecryptor } from '@/modules/industry/domain/plan/optimize';
import { DEFAULT_INVENTION_PREFS, type BlueprintPrefs, type InventionPrefs } from '@/modules/industry/domain/plan/types';

/**
 * 成本表：一行一个物品，按层缩进；买价、造价、差额、来源和占总成本的比例。
 * 金额都按这一行的用量算。同一物品在多处出现时只在第一处展开，其余标「已合并」。缺价格的节点红框。
 * 手机上每个物品排成几行，内容和操作一样。
 */
const props = defineProps<{
  rows: TreeRow[];
  compares: Map<number, NodeCompare>;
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
  /** 最优推荐的逐节点评估（价格没取完时为空） */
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
  /** 每种物品在路上的运费和时间；没选运法时没有 */
  freight?: ReadonlyMap<number, { cost: number; seconds: number }>;
  /** 这么多用量占总成本的比例；价格不全时为 undefined */
  shareOf: (typeID: number, quantity: number) => number | undefined;
}>();
const focus = defineModel<number>('focus');
const sort = defineModel<PlanSort | undefined>('sort');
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
const compact = (value: number) => value.toLocaleString(i18n.locale.value, { maximumFractionDigits: 0 });
/** 分摊到这一行的用量可能不足一个，小数保留一位 */
const amount = (value: number) => value.toLocaleString(i18n.locale.value, { maximumFractionDigits: value < 10 ? 1 : 0 });
const { amountText, sourcesOf, supplySources, cheaper, taskLocation, scienceLocations } = useNodeInfo();
const { refineSources, refineHint } = useRefineInfo();
const hintOf = (typeID: number) => (props.isRefined(typeID) && !props.pricesLoading ? refineHint(props.refined, typeID, props.market?.get(typeID)) : undefined);
/** 蓝图来源：库里的 ESI / 手填、发明产出、买的 BPC，其余是假设值 */
const originKey = (node: PlanNode): 'esi' | 'manual' | 'invented' | 'bought' | 'assumed' | 'copied' | 'original' =>
  node.origin === 'library' ? (node.blueprint?.source ?? 'manual') : node.origin;
const ICONS = { esi: '◉', manual: '✎', invented: '⚗', bought: '$', copied: '⎘', original: '★', assumed: '≈' } as const;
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
const amounts = (row: TreeRow) => rowAmounts(row.node, row.quantity, props.compares.get(row.typeID), props.prices.get(row.typeID));
const percent = (row: TreeRow) => {
  const share = props.shareOf(row.typeID, row.quantity);
  return share === undefined ? '—' : `${(share * 100).toFixed(1)}%`;
};
const canInvent = (row: TreeRow) =>
  !!(props.env && !row.merged && row.node.method === 'build' && row.node.origin !== 'library' && row.node.runs > 0 && row.node.recipe?.invention);
const hasBlueprint = (row: TreeRow) =>
  !row.merged && row.node.method === 'build' && row.node.runs > 0 && !!row.node.recipe && (row.node.recipe.kind === 'blueprint' || blueprintWays(row.node.recipe).length > 0);
const toggleSort = (key: PlanSort) => (sort.value = sort.value === key ? undefined : key);
/** 点一行就选中它；点里面的按钮和链接不算 */
const pick = (event: MouseEvent, typeID: number) => {
  if ((event.target as Element).closest('button, a, input')) return;
  focus.value = focus.value === typeID ? undefined : typeID;
};
const defaultPrefs = (): InventionPrefs => ({ ...DEFAULT_INVENTION_PREFS });
</script>

<template>
  <div class="plan-tree" role="treegrid">
    <div class="plan-tree-head" role="row">
      <span role="columnheader">{{ i18n.t('plan.tree.colItem') }}</span>
      <span role="columnheader" class="num">{{ i18n.t('plan.tree.colQty') }}</span>
      <span role="columnheader" class="num">{{ i18n.t('plan.table.buy') }}</span>
      <span role="columnheader" class="num">{{ i18n.t('plan.table.build') }}</span>
      <button
        v-for="column in [{ key: 'diff' as const, label: i18n.t('plan.table.diff') }, { key: 'share' as const, label: i18n.t('plan.table.share') }]"
        :key="column.key"
        type="button"
        class="plan-sort"
        :class="[`plan-sort-${column.key}`, { 'is-active': sort === column.key }]"
        :aria-pressed="sort === column.key"
        :title="i18n.t('plan.table.sort')"
        @click="toggleSort(column.key)"
      >
        {{ column.label }} {{ sort === column.key ? '▼' : '↕' }}
      </button>
      <span role="columnheader">{{ i18n.t('plan.tree.colMethod') }}</span>
    </div>
    <template v-for="row in rows" :key="row.key">
    <div
      class="plan-row"
      :class="{
        'is-missing': !pricesLoading && row.node.method === 'buy' && !row.node.self && !prices.has(row.typeID),
        'is-merged': row.merged,
        'is-focus': focus === row.typeID,
      }"
      :style="{ '--depth': row.depth }"
      role="row"
      :aria-level="row.depth + 1"
      :aria-selected="focus === row.typeID"
      :aria-expanded="row.expandable ? row.expanded : undefined"
      @click="pick($event, row.typeID)"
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
        <span v-if="!row.merged && !row.root && cheaper(row.node, compares.get(row.typeID), evaluations?.get(row.typeID))" class="plan-rec">
          {{ cheaper(row.node, compares.get(row.typeID), evaluations?.get(row.typeID)) }}
        </span>
        <span class="plan-badges">
          <span v-if="row.merged" class="plan-badge">{{ i18n.t('plan.tree.merged', { total: compact(row.node.demand) }) }}</span>
          <span v-else-if="row.node.demand - row.quantity >= 0.5" class="plan-badge">{{ i18n.t('plan.table.need', { total: compact(row.node.demand) }) }}</span>
          <template v-if="!row.merged && row.node.method === 'build'">
            <span v-if="row.node.runs > 0" class="plan-badge plan-badge-build">
              {{ amountText(row.node, compact) }}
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
            <span v-if="row.node.invention && row.node.recipe?.kind !== 'blueprint'" class="plan-badge" :title="i18n.t('plan.tree.inventionTip', { p: (row.node.invention.probability * 100).toFixed(1) })">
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
          <span v-if="!row.merged && freight?.has(row.typeID)" class="plan-badge">
            {{ freight.get(row.typeID)!.cost === 0 ? i18n.t('plan.freight.chipTime', { time: formatJobDuration(freight.get(row.typeID)!.seconds) }) : i18n.t('plan.cost.kind.freight') }}
            <PriceText v-if="freight.get(row.typeID)!.cost > 0" inline compact :value="freight.get(row.typeID)!.cost" />
          </span>
          <span v-if="!row.merged && refinedShare(refined, row.typeID) > 0" class="plan-badge">{{ i18n.t('plan.refine.chip', { n: Math.round(refinedShare(refined, row.typeID) * 100) }) }}</span>
          <span v-if="!row.merged && row.node.fromStock > 0" class="plan-badge plan-badge-stock" :title="i18n.t('plan.tree.fromStockTip')">
            {{ i18n.t('plan.tree.fromStock', { n: compact(row.node.fromStock) }) }}
          </span>
        </span>
      </div>

      <div class="plan-qty num">{{ amount(row.quantity) }}</div>

      <div v-for="side in ['buy', 'build'] as const" :key="side" class="plan-cmp num" :class="[`plan-${side}`, { 'is-current': row.node.recipe && row.node.method === side }]">
        <small>{{ i18n.t(`plan.table.${side}`) }}</small>
        <PriceText v-if="amounts(row)[side] !== undefined" inline compact currency="" :value="amounts(row)[side]!" />
        <span v-else class="plan-dash">{{ pricesLoading ? '…' : '—' }}</span>
      </div>
      <div class="plan-cmp num plan-diff" :class="{ 'is-saving': (amounts(row).diff ?? 0) < 0 }">
        <small>{{ i18n.t('plan.table.diff') }}</small>
        <template v-if="amounts(row).diff !== undefined"
          >{{ amounts(row).diff! > 0 ? '+' : '' }}<PriceText inline compact currency="" :value="amounts(row).diff!"
        /></template>
        <span v-else class="plan-dash">—</span>
      </div>
      <div class="plan-cmp num plan-share">
        <small>{{ i18n.t('plan.table.share') }}</small>
        <span>{{ percent(row) }}</span>
      </div>

      <div class="plan-method">
        <PlanSource
          v-if="row.node.recipe && !row.root"
          :value="row.node.method"
          :options="sourcesOf(row.node)"
          :label="i18n.t('plan.tree.method')"
          @change="(method) => emit('method', row.typeID, method)"
        />
        <PlanSource
          v-else-if="!row.root && supplies.has(row.typeID)"
          :value="row.node.self ? 'own' : 'buy'"
          :options="supplySources(supplies.get(row.typeID)!)"
          :label="i18n.t('plan.tree.method')"
          @change="(value) => emit('supply', row.typeID, value === 'own')"
        />
        <PlanSource
          v-else-if="!row.root && refinable.has(row.typeID)"
          :value="isRefined(row.typeID) ? 'refine' : 'buy'"
          :options="refineSources"
          :label="i18n.t('plan.tree.method')"
          @change="(value) => emit('refine', row.typeID, value === 'refine')"
        />
        <span v-else-if="!row.root" class="plan-badge">{{ i18n.t(row.node.self ? 'plan.tree.self' : 'plan.tree.methodBuy') }}</span>
        <small v-if="!row.merged && refinable.has(row.typeID) && hintOf(row.typeID)" :class="hintOf(row.typeID)!.good ? 'plan-rec' : 'plan-dash'">{{ hintOf(row.typeID)!.text }}</small>
        <button v-if="hasBlueprint(row)" type="button" class="plan-link" :aria-expanded="focus === row.typeID" @click="focus = focus === row.typeID ? undefined : row.typeID">
          {{ i18n.t(canInvent(row) ? 'plan.flow.invention' : row.node.recipe!.kind === 'blueprint' ? 'plan.copy.title' : 'plan.bp.title') }}
        </button>
        <router-link v-if="!row.merged && taskLocation(row.node)" :to="taskLocation(row.node)!" class="plan-open" :title="i18n.t('plan.flow.openTask')">{{
          i18n.t('plan.flow.openTaskShort')
        }}</router-link>
      </div>
    </div>
      <BlueprintRow
        v-if="focus === row.typeID && hasBlueprint(row)"
        class="plan-inv"
        :style="{ '--depth': row.depth }"
        :node="row.node"
        :prefs="blueprints[row.typeID]"
        :owned="ownedOf(row.node.recipe!.blueprintTypeID)"
        :prices-loading="pricesLoading"
        @change="(patch) => emit('source', row.typeID, patch)"
      />
      <InventionRow
        v-if="env && focus === row.typeID && canInvent(row)"
        class="plan-inv"
        :style="{ '--depth': row.depth }"
        :source="row.node.recipe!.invention!"
        :goal="row.node.recipe!.kind === 'blueprint'"
        :used-relic="row.node.invention?.source.relic ? row.node.invention.source.t1BlueprintTypeID : undefined"
        :prefs="inventions[row.typeID] ?? defaultPrefs()"
        :priced="priced[row.typeID]"
        :links="scienceLocations(row.node, inventions[row.typeID] ?? defaultPrefs())"
        :env="env"
        :decryptors="decryptors"
        :prices="prices"
        :name-of="nameOf"
        @prefs="(patch) => emit('invention', row.typeID, patch)"
      />
    </template>
    <p v-if="rows.length === 0" class="bp-note plan-empty">{{ i18n.t('plan.tree.empty') }}</p>
    <PlanRefineRows v-if="refined && rows.some((row) => refinedShare(refined, row.typeID) > 0)" :mix="refined" :name-of="nameOf" @details="emit('details')" />
  </div>
</template>

<style scoped>
.plan-tree {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.plan-row,
.plan-tree-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 84px 92px 92px 104px 92px 210px;
  gap: var(--s2) var(--s3);
  align-items: center;
  padding: var(--s1) var(--s2);
  padding-left: calc(var(--s2) + var(--depth) * 18px);
  border-bottom: 1px solid var(--line);
  border-left: 2px solid transparent;
  font-size: var(--t-sm);
}
.plan-tree-head {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: var(--s1) var(--s2);
  border-bottom: 1px solid var(--line-strong);
  background: var(--panel);
  color: var(--muted);
  font-size: var(--t-xs);
}
.plan-sort {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: right;
  cursor: pointer;
}
.plan-sort:hover,
.plan-sort.is-active {
  color: var(--text);
}
.plan-row {
  cursor: pointer;
}
.plan-row.is-focus {
  border-left-color: var(--accent);
  background: var(--accent-soft);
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
.plan-cmp {
  min-width: 0;
  color: var(--muted);
  text-align: right;
}
.plan-cmp small {
  display: none;
  font-size: 0.8em;
}
.plan-diff.is-saving {
  color: var(--ok);
}
.plan-share {
  color: var(--text);
}
.plan-cmp.is-current {
  color: var(--text);
  font-weight: 600;
}
.plan-method {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s1) var(--s3);
}
.plan-open,
.plan-link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
  font: inherit;
  cursor: pointer;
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
@media (max-width: 1100px) {
  .plan-tree-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  .plan-tree-head > span {
    display: none;
  }
  .plan-row {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    grid-template-areas:
      'name name name qty'
      'buy build diff share'
      'method method method method';
    padding-left: calc(var(--s2) + min(var(--depth), 5) * 12px);
  }
  .plan-name {
    grid-area: name;
  }
  .plan-qty {
    grid-area: qty;
  }
  .plan-buy {
    grid-area: buy;
  }
  .plan-build {
    grid-area: build;
  }
  .plan-diff {
    grid-area: diff;
  }
  .plan-share {
    grid-area: share;
  }
  .plan-method {
    grid-area: method;
  }
  .plan-cmp {
    text-align: left;
  }
  .plan-cmp small {
    display: block;
    color: var(--muted);
  }
}
</style>
