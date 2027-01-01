<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
/** 行星开发：从哪一级买进来加工，还是从采集做到底，并排比花多少钱、要几颗行星 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { isShipped, planetaryNodes, type PlanetaryChoice, type PlanetaryColonies, type PlanetaryWay } from '@/modules/industry/domain/plan/planetary';
import { supplyRequestQuery } from '@/modules/industry/domain/plan/supply';
import type { usePlan } from '@/modules/industry/store/usePlan';
import PriceText from '@/shared/price/PriceText.vue';
import type { ColonyEstimate } from '@/shared/planetary/estimate';
import { tierOf } from '@/shared/planetary/graph';
import TypeLabel from '@/shared/type/TypeLabel.vue';

const props = defineProps<{ data: ReturnType<typeof usePlan>; nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const { store, planetary } = props.data;
props.data.need('planetaryWays');
const use = computed(() => props.data.planetaryUse.value);
const limit = computed(() => planetary.colonyLimit.value);

interface Row {
  key: PlanetaryWay | 'cheapest' | 'now';
  choice?: PlanetaryChoice;
  cost: number;
  customs: number;
  colonies?: PlanetaryColonies;
  current: boolean;
}
const rows = computed<Row[]>(() => {
  const ways: Row[] = (props.data.planetaryWays.value ?? []).map(({ way, choice, current, summary, colonies }) => ({
    key: way,
    choice,
    cost: summary.totalCost,
    customs: summary.customs,
    colonies,
    current,
  }));
  const now = props.data.summary.value;
  return ways.length && now && !ways.some((row) => row.current)
    ? [...ways, { key: 'now', cost: now.totalCost, customs: now.customs, colonies: use.value?.colonies, current: true }]
    : ways;
});
const lowest = computed(() => Math.min(...rows.value.map((row) => row.cost)));
const planets = (estimate: ColonyEstimate | undefined) => (!estimate ? '0' : (estimate.colonies?.toLocaleString(i18n.locale.value) ?? i18n.t('plan.planetary.unfit')));
const over = (row: Row) => (row.colonies?.total ?? 0) > limit.value;

/** 产出来还要接着加工的：要不要换一颗行星 */
const links = computed(() => {
  const plan = props.data.plan.value;
  const rules = planetary.rules.value;
  if (!plan || !rules) return [];
  const nodes = planetaryNodes(plan);
  return nodes
    .filter((node) => nodes.some((other) => other.materials.some(({ typeID }) => typeID === node.typeID)))
    .map(({ typeID }) => ({ typeID, tier: tierOf(rules.graph, typeID), shipped: isShipped(rules, typeID) }))
    .sort((a, b) => b.tier - a.tier || a.typeID - b.typeID);
});
/** 到行星开发页细算；已经选了自己产的，把每一级的选择一起带过去 */
const tools = computed(() => {
  const plan = props.data.plan.value;
  const graph = planetary.graph.value;
  if (!plan || !graph) return [];
  return (use.value?.roots ?? [])
    .filter((typeID) => graph.byOutput.has(typeID) && (plan.nodes.get(typeID)?.demand ?? 0) > 0)
    .map((typeID) => ({ typeID, to: { name: 'pi', query: supplyRequestQuery({ typeID, need: plan.nodes.get(typeID)!.demand, plan: store.activeId ?? '', make: plan.nodes.get(typeID)!.method === 'build' ? props.data.planetaryMade(typeID) : undefined }) } }));
});
</script>

<template>
  <section v-if="use" class="bp-card">
    <h3>{{ i18n.t('plan.planetary.title') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.planetary.note') }}</HelpHint></h3>
    <div class="bp-row">
      <label class="bp-field">
        <span>{{ i18n.t('plan.planetary.days') }}</span>
        <n-input-number
          size="small"
          :value="store.state.planetaryDays"
          :min="1"
          :max="365"
          :precision="0"
          style="width: 120px"
          @update:value="(value: number | null) => value && store.setPlanetaryDays(value)"
        />
      </label>
      <n-button v-if="store.previous" size="small" class="plan-planetary-undo" @click="store.undoMethods()">{{ i18n.t('plan.tools.undo') }}</n-button>
    </div>
    <p v-if="!rows.length" class="bp-note">{{ i18n.t('plan.opt.loading') }}</p>
    <ul v-else class="plan-planetary-ways">
      <li v-for="row in rows" :key="row.key" :class="{ 'is-current': row.current }">
        <div class="plan-planetary-head">
          <strong>{{ i18n.t(`plan.planetary.way.${row.key}`) }}</strong>
          <span v-if="row.current" class="bp-note">{{ i18n.t('plan.planetary.using') }}</span>
          <span v-if="rows.length > 1 && row.cost === lowest" class="plan-gain">{{ i18n.t('plan.planetary.lowest') }}</span>
          <n-button v-if="!row.current && row.choice" size="small" @click="data.usePlanetary(row.choice)">{{ i18n.t('plan.planetary.use') }}</n-button>
        </div>
        <dl>
          <div>
            <dt>{{ i18n.t('plan.planetary.cost') }}</dt>
            <dd class="num"><PriceText v-if="Number.isFinite(row.cost)" inline compact :value="row.cost" /><template v-else>—</template></dd>
          </div>
          <div>
            <dt>{{ i18n.t('plan.cost.kind.customs') }}</dt>
            <dd class="num"><PriceText v-if="Number.isFinite(row.customs)" inline compact :value="row.customs" /><template v-else>—</template></dd>
          </div>
          <div>
            <dt>{{ i18n.t('plan.planetary.mining') }}</dt>
            <dd class="num">{{ planets(row.colonies?.extraction) }}</dd>
          </div>
          <div>
            <dt>{{ i18n.t('plan.planetary.factory') }}</dt>
            <dd class="num">{{ planets(row.colonies?.factory) }}</dd>
          </div>
        </dl>
        <p v-if="over(row)" class="bp-note bp-warn">{{ i18n.t('plan.planetary.over', { n: limit }) }}</p>
      </li>
    </ul>
    <p class="bp-note">{{ i18n.t('plan.planetary.estimateShort') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.planetary.estimate', { n: limit }) }}</HelpHint></p>
    <fieldset v-if="links.length" class="plan-planetary-links">
      <legend>{{ i18n.t('plan.planetary.ships') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.planetary.shipsNote') }}</HelpHint></legend>
      <n-checkbox v-for="link in links" :key="link.typeID" size="small" :checked="link.shipped" @update:checked="(value: boolean) => planetary.setShipped(link.typeID, value)"
        >P{{ link.tier }} · {{ nameOf(link.typeID) }}</n-checkbox
      >
    </fieldset>
    <ul v-if="tools.length" class="plan-planetary-tools">
      <li v-for="tool in tools" :key="tool.typeID">
        <TypeLabel :type-id="tool.typeID" :name="nameOf(tool.typeID)" />
        <router-link :to="tool.to">{{ i18n.t('plan.supply.open.pi') }}</router-link>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.plan-gain {
  color: var(--ok);
  font-size: var(--t-sm);
}
.plan-planetary-undo {
  align-self: flex-end;
}
.plan-planetary-ways {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: var(--s3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.plan-planetary-ways li {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s3);
  border: 1px solid var(--line);
  border-radius: 6px;
}
.plan-planetary-ways li.is-current {
  border-color: var(--accent);
}
.plan-planetary-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2);
  min-height: 28px;
}
.plan-planetary-ways dl {
  margin: 0;
}
.plan-planetary-ways dl > div {
  display: flex;
  justify-content: space-between;
  gap: var(--s2);
}
.plan-planetary-ways dt {
  color: var(--muted);
  font-size: var(--t-sm);
}
.plan-planetary-ways dd {
  margin: 0;
}
.plan-planetary-links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s4);
  margin: 0;
  padding: 0;
  border: 0;
}
.plan-planetary-links legend {
  padding: 0;
  font-weight: 600;
}
.plan-planetary-links p {
  flex-basis: 100%;
  margin: 0;
}
.plan-planetary-tools {
  margin: 0;
  padding: 0;
  list-style: none;
}
.plan-planetary-tools li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2);
  padding: var(--s2) 0;
  border-top: 1px solid var(--line);
}
</style>
