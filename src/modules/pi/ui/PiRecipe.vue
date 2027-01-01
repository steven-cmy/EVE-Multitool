<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { filterByName } from '@/shared/names/filterByName';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import PiFlow from '@/modules/pi/ui/PiFlow.vue';
import PriceText from '@/shared/price/PriceText.vue';
import BusyArea from '@/shared/settled/BusyArea.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { usePiPrices } from '@/modules/pi/store/usePi';
import { supplyOfferLocation, type SupplyRequest } from '@/modules/industry';
import type { PriceBasis } from '@/shared/market/priceBasis';
import { defaultRate, defaultShipped, modesFromRecommendation, planChain, recommendModes, type Mode } from '@/modules/pi/domain/chain';
import { estimateColonies } from '@/shared/planetary/estimate';
import { productsOfTier, type PiGraph, type Tier } from '@/shared/planetary/graph';
import { PLANET_KEYS } from '@/shared/planetary/planets';
import { piSetup } from '@/shared/planetary/setup';
import { highsecPocoRatePercent } from '@/shared/planetary/tax';
import { ref, toRef } from 'vue';

const props = defineProps<{
  graph: PiGraph;
  nameOf: (typeID: number) => string;
  basis: PriceBasis;
  customs: number;
  ccLevel: number;
  /** 技能允许同时有几颗殖民行星 */
  colonyLimit: number;
  /** 生产计划要的数量 */
  request?: SupplyRequest;
}>();
const i18n = useI18n();
const setup = piSetup();

const products = computed(() =>
  ([1, 2, 3, 4] as Tier[]).flatMap((tier) =>
    productsOfTier(props.graph, tier)
      .map((id) => ({ id, tier, name: props.nameOf(id) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  ),
);
const options = computed(() =>
  products.value.map((p) => ({ value: p.id, label: `P${p.tier} · ${p.name}` })),
);

const target = computed(() => setup.target);
const rate = computed(() => setup.rate ?? (target.value ? defaultRate(props.graph, target.value) : 0));
const taxRate = computed(() =>
  setup.taxMode === 'highsec' ? highsecPocoRatePercent(setup.taxPercent, props.customs) : setup.taxPercent,
);
const tax = computed(() => ({ ratePercent: taxRate.value, viaCommandCenter: setup.viaCommandCenter }));

// 先按全部自产展开一遍，得到链里有哪些物品，再去取这些物品的价格
const reachableIds = computed(() =>
  target.value
    ? planChain({ graph: props.graph, target: target.value, ratePerHour: 1, prices: new Map(), tax: tax.value }).nodes.map((n) => n.typeID)
    : [],
);
const { prices, loading } = usePiPrices(reachableIds, toRef(props, 'basis'));

const shippedSet = computed(() => {
  if (!target.value) return new Set<number>();
  const set = defaultShipped(props.graph, target.value);
  for (const [id, value] of Object.entries(setup.shipped)) {
    if (value) set.add(Number(id));
    else set.delete(Number(id));
  }
  return set;
});

const recommendation = computed(() =>
  target.value
    ? recommendModes({
        graph: props.graph,
        target: target.value,
        prices: prices.value,
        tax: tax.value,
        shipped: shippedSet.value,
        rawValue: setup.rawValue === 'market' ? (id) => prices.value.get(id) ?? 0 : undefined,
      })
    : new Map(),
);

const modes = computed(() => {
  const map = target.value ? modesFromRecommendation(recommendation.value, target.value) : new Map<number, Mode>();
  for (const [id, mode] of Object.entries(setup.modes)) map.set(Number(id), mode);
  return map;
});

const plan = computed(() =>
  target.value
    ? planChain({
        graph: props.graph,
        target: target.value,
        ratePerHour: rate.value,
        modes: modes.value,
        shipped: shippedSet.value,
        prices: prices.value,
        tax: tax.value,
        exportTarget: setup.exportTarget,
      })
    : undefined,
);

const estimate = computed(() =>
  plan.value
    ? estimateColonies({
        plan: plan.value,
        ccLevel: props.ccLevel,
        extractPerHourPerEcu: setup.extractPerEcu,
        headsPerEcu: setup.headsPerEcu,
      })
    : undefined,
);
const perColony = computed(() =>
  plan.value?.profit !== undefined && estimate.value?.colonies ? plan.value.profit / estimate.value.colonies : undefined,
);

// ---- 生产计划要的材料 ----
const wanted = computed(() => (props.request?.typeID === target.value ? props.request : undefined));
const days = computed({
  get: () => (wanted.value && rate.value > 0 ? Math.round((wanted.value.need / rate.value / 24) * 10) / 10 : null),
  set: (value: number | null) => {
    if (wanted.value && value && value > 0) setup.rate = wanted.value.need / (value * 24);
  },
});
/** 每个要付的钱：海关税，加上买来的原料；有缺价格的就不给 */
const spend = computed(() => {
  const now = plan.value;
  return now && rate.value > 0 && !now.missingPrices.length && !loading.value ? (now.purchaseCost + now.taxCost) / rate.value : undefined;
});
/** 往下各级里自己产的、自己采的，带回生产计划 */
const made = computed(() => (plan.value?.nodes ?? []).filter((node) => node.typeID !== target.value && node.mode === 'make').map((node) => node.typeID));
const backToPlan = computed(() =>
  target.value ? supplyOfferLocation({ typeID: target.value, via: 'pi', perHour: rate.value, spend: spend.value, planets: estimate.value?.colonies, plan: wanted.value?.plan, make: made.value }) : undefined,
);

const setMode = (id: number, mode: Mode) => {
  setup.modes = { ...setup.modes, [id]: mode };
};
const setShipped = (id: number, value: boolean) => {
  setup.shipped = { ...setup.shipped, [id]: value };
};
const resetChoices = () => {
  setup.modes = {};
  setup.shipped = {};
};
const num = (value: number, digits = 2) => value.toLocaleString(i18n.locale.value, { maximumFractionDigits: digits });
const recommended = (id: number): Mode | undefined => recommendation.value.get(id)?.mode;
const isRaw = (tier: number) => tier === 0;

const planetNames = Object.fromEntries(PLANET_KEYS.map((key) => [key, key])) as Record<string, string>;
const coverText = computed(() =>
  estimate.value?.cover ? estimate.value.cover.map((key) => i18n.t(`pi.planet.${planetNames[key]}`)).join(' + ') : undefined,
);
const showRate = ref(false);
void showRate.value;
</script>

<template>
  <section class="pi-recipe">
    <div class="pi-form">
      <label class="pi-field pi-field-wide">
        <span>{{ $t('pi.recipe.target') }}</span>
        <n-select
          :value="setup.target"
          :options="options"
          :placeholder="$t('pi.recipe.pickTarget')"
          size="small"
          filterable
          :filter="filterByName"
          @update:value="(value: number) => (setup.target = value)"
        />
      </label>
      <label class="pi-field">
        <span>{{ $t('pi.recipe.rate') }}</span>
        <n-input-number
          :value="setup.rate ?? null"
          :min="0"
          :placeholder="num(target ? defaultRate(graph, target) : 0)"
          size="small"
          @update:value="(value: number | null) => (setup.rate = value && value > 0 ? value : undefined)"
        />
      </label>
      <label class="pi-field">
        <span>{{ $t(setup.taxMode === 'highsec' ? 'pi.tax.player' : 'pi.tax.rate') }}</span>
        <n-input-number v-model:value="setup.taxPercent" :min="0" :max="100" :precision="2" size="small" />
      </label>
      <label class="pi-field">
        <span>{{ $t('pi.tax.mode') }}</span>
        <n-radio-group v-model:value="setup.taxMode" size="small">
          <n-radio-button value="manual">{{ $t('pi.tax.manual') }}</n-radio-button>
          <n-radio-button value="highsec">{{ $t('pi.tax.highsec') }}</n-radio-button>
        </n-radio-group>
      </label>
    </div>
    <div class="pi-checks">
      <n-checkbox v-model:checked="setup.viaCommandCenter">{{ $t('pi.tax.viaCc') }}</n-checkbox>
      <n-checkbox v-model:checked="setup.exportTarget">{{ $t('pi.tax.exportTarget') }}</n-checkbox>
      <n-checkbox
        :checked="setup.rawValue === 'market'"
        @update:checked="(value: boolean) => (setup.rawValue = value ? 'market' : 'zero')"
      >
        {{ $t('pi.recipe.rawMarket') }}
      </n-checkbox>
    </div>
    <p class="pi-note">
      <template v-if="setup.taxMode === 'highsec'">
        {{ $t('pi.tax.highsecNote', { rate: taxRate, level: customs }) }}
      </template>
      {{ $t('pi.tax.short') }}
      <HelpHint :label="$t('help.calc')">{{ $t('pi.tax.note') }}</HelpHint>
    </p>

    <p v-if="!target" class="pi-note">{{ $t('pi.recipe.empty') }}</p>
    <template v-else-if="plan">
      <div class="pi-want">
        <template v-if="wanted">
          <strong>{{ $t('pi.want.need', { n: num(wanted.need, 0), name: nameOf(target) }) }}</strong>
          <label class="pi-field pi-field-days">
            <span>{{ $t('pi.want.days') }}</span>
            <n-input-number v-model:value="days" :min="0.1" :precision="1" size="small" />
          </label>
          <span v-if="estimate?.colonies" :class="{ 'pi-warn': estimate.colonies > colonyLimit }">{{
            $t(estimate.colonies > colonyLimit ? 'pi.want.tooMany' : 'pi.want.planets', { n: estimate.colonies, max: colonyLimit })
          }}</span>
        </template>
        <router-link v-if="backToPlan" :to="backToPlan">{{ $t(wanted ? 'pi.want.back' : 'pi.want.add') }}</router-link>
      </div>
      <div class="pi-stats busy-values" :class="{ 'is-busy': loading }">
        <div class="pi-stat">
          <span>{{ $t('pi.recipe.revenue') }}</span>
          <strong class="busy-num"><PriceText :value="plan.revenue" /></strong>
        </div>
        <div class="pi-stat">
          <span>{{ $t('pi.recipe.purchase') }}</span>
          <strong class="busy-num"><PriceText :value="plan.purchaseCost" /></strong>
        </div>
        <div class="pi-stat">
          <span>{{ $t('pi.recipe.taxes') }}</span>
          <strong class="busy-num"><PriceText :value="plan.taxCost" /></strong>
        </div>
        <div class="pi-stat">
          <span>{{ $t('pi.recipe.profit') }}</span>
          <strong class="busy-num"><PriceText :value="plan.profit" /></strong>
        </div>
        <div class="pi-stat">
          <span>{{ $t('pi.recipe.profitDay') }}</span>
          <strong class="busy-num"><PriceText :value="plan.profit === undefined ? undefined : plan.profit * 24" /></strong>
        </div>
        <div class="pi-stat">
          <span>{{ $t('pi.recipe.perColony') }}</span>
          <strong class="busy-num"><PriceText :value="perColony" /></strong>
        </div>
      </div>
      <p v-if="!loading && (plan.missingPrices.length || plan.revenue === undefined)" class="pi-note pi-warn">
        {{ $t('pi.recipe.missingPrice') }}
      </p>

      <p class="pi-note">
        <n-tag size="small" type="warning" :bordered="false">{{ $t('pi.estimate') }}</n-tag>
        {{
          $t('pi.recipe.facilities', {
            basic: plan.facilities.basic,
            advanced: plan.facilities.advanced,
            highTech: plan.facilities.highTech,
            ecus: estimate?.ecus ?? 0,
          })
        }}
        <template v-if="estimate">
          {{ $t('pi.recipe.load', { cpu: Math.round(estimate.cpu).toLocaleString(), power: Math.round(estimate.power).toLocaleString() }) }}
          <template v-if="coverText">{{ $t('pi.recipe.cover', { planets: coverText }) }}</template>
          <template v-if="estimate.colonies">{{ $t('pi.recipe.colonies', { count: estimate.colonies }) }}</template>
          <template v-else>{{ $t('pi.recipe.coloniesImpossible') }}</template>
        </template>
      </p>
      <div class="pi-estimate-inputs">
        <label class="pi-field">
          <span>{{ $t('pi.recipe.extractPerEcu') }}</span>
          <n-input-number v-model:value="setup.extractPerEcu" :min="1" :precision="0" size="small" />
        </label>
        <label class="pi-field">
          <span>{{ $t('pi.recipe.heads') }}</span>
          <n-input-number v-model:value="setup.headsPerEcu" :min="1" :max="10" :precision="0" size="small" />
        </label>
        <n-button size="small" @click="resetChoices">{{ $t('pi.recipe.reset') }}</n-button>
      </div>

      <n-radio-group v-model:value="setup.recipeView" size="small" class="pi-view">
        <n-radio-button value="flow">{{ $t('pi.flow.viewFlow') }}</n-radio-button>
        <n-radio-button value="table">{{ $t('pi.flow.viewTable') }}</n-radio-button>
      </n-radio-group>

      <BusyArea :busy="loading">
      <PiFlow
        v-if="setup.recipeView === 'flow'"
        :plan="plan"
        :target="target!"
        :name-of="nameOf"
        :prices="prices"
        :recommended="recommended"
        :shipped="shippedSet"
        @mode="setMode"
        @shipped="setShipped"
      />
      <div v-else class="pi-table-wrap">
        <table class="pi-table">
          <thead>
            <tr>
              <th>{{ $t('pi.recipe.item') }}</th>
              <th>{{ $t('pi.recipe.tier') }}</th>
              <th class="num">{{ $t('pi.recipe.perHour') }}</th>
              <th>{{ $t('pi.recipe.mode') }}</th>
              <th class="num">{{ $t('pi.recipe.factories') }}</th>
              <th class="num">{{ $t('pi.recipe.price') }}</th>
              <th class="num">{{ $t('pi.recipe.buyCost') }}</th>
              <th class="num">{{ $t('pi.recipe.taxCol') }}</th>
              <th>{{ $t('pi.recipe.shipped') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="node in plan.nodes" :key="node.typeID">
              <td><TypeLabel :type-id="node.typeID" :name="nameOf(node.typeID)" /></td>
              <td>P{{ node.tier }}</td>
              <td class="num">{{ num(node.perHour) }}</td>
              <td>
                <span v-if="node.typeID === target" class="pi-muted">{{ $t('pi.recipe.make') }}</span>
                <n-radio-group
                  v-else
                  size="tiny"
                  :value="node.mode"
                  @update:value="(value: Mode) => setMode(node.typeID, value)"
                >
                  <n-radio-button value="make">
                    {{ isRaw(node.tier) ? $t('pi.recipe.extract') : $t('pi.recipe.make') }}<template v-if="recommended(node.typeID) === 'make'"> ★</template>
                  </n-radio-button>
                  <n-radio-button value="buy">
                    {{ $t('pi.recipe.buy') }}<template v-if="recommended(node.typeID) === 'buy'"> ★</template>
                  </n-radio-button>
                </n-radio-group>
              </td>
              <td class="num">
                <template v-if="node.mode === 'make' && node.schematic">
                  {{ num(node.factories) }} → {{ node.factoriesCeil }}
                </template>
                <template v-else-if="node.mode === 'make'">{{ $t('pi.recipe.extractNote') }}</template>
                <template v-else>—</template>
              </td>
              <td class="num"><PriceText :value="prices.get(node.typeID)" /></td>
              <td class="num"><PriceText :value="node.mode === 'buy' ? node.purchaseCost : null" /></td>
              <td class="num"><PriceText :value="node.taxCost || null" /></td>
              <td>
                <n-checkbox
                  v-if="node.mode === 'make' && node.tier > 0 && node.typeID !== target"
                  :checked="shippedSet.has(node.typeID)"
                  @update:checked="(value: boolean) => setShipped(node.typeID, value)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      </BusyArea>
      <p class="pi-note">
        {{ $t('pi.recipe.starShort') }}
        <HelpHint :label="$t('help.calc')">{{ $t('pi.recipe.star') }}</HelpHint>
      </p>
    </template>
  </section>
</template>

<style scoped>
.pi-recipe {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  min-width: 0;
}
.pi-form,
.pi-estimate-inputs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3) var(--s4);
  align-items: flex-end;
}
.pi-field {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
  min-width: 150px;
}
.pi-field-wide {
  flex: 1 1 280px;
}
.pi-want {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--s2) var(--s4);
  font-size: var(--t-sm);
}
.pi-field-days {
  min-width: 0;
  width: 140px;
}
.pi-checks {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s4);
}
.pi-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
.pi-warn {
  color: var(--warn, var(--muted));
}
.pi-muted {
  color: var(--muted);
}
.pi-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: var(--s3);
}
.pi-stat {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}
.pi-stat strong {
  color: var(--text);
  font-size: var(--t-md, 1rem);
}
.pi-view {
  align-self: flex-start;
}
.pi-table-wrap {
  overflow-x: auto;
  max-width: 100%;
}
.pi-table {
  border-collapse: collapse;
  width: 100%;
  min-width: 760px;
  font-size: var(--t-sm);
}
.pi-table th,
.pi-table td {
  padding: var(--s2) var(--s3);
  text-align: left;
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
}
.pi-table .num {
  text-align: right;
}
</style>
