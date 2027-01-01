<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { filterByName } from '@/shared/names/filterByName';
/** 买矿物还是买压缩矿自己精炼：算出最省钱的搭配，启用后整份计划按它算 */
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { REFINING_PLACES, refinedShare, refiningSite, type RefiningPlace } from '@/modules/industry/domain/plan/refining';
import type { usePlan } from '@/modules/industry/store/usePlan';
import PriceText from '@/shared/price/PriceText.vue';
import RefiningFacilityForm from '@/shared/refining/RefiningFacilityForm.vue';
import { sendToRefining } from '@/shared/refining/queue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import PlanSource from './PlanSource.vue';
import { useRefineInfo } from './useRefineInfo';
import { supplyRequestQuery } from '@/modules/industry/domain/plan/supply';
import { formatJobDuration } from '@/modules/industry/ui/format';
import { useSystemNames } from './useSystemNames';

const props = defineProps<{ data: ReturnType<typeof usePlan>; nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const router = useRouter();
const { store, refinery, freightSites } = props.data;
onMounted(() => (refinery.open.value = true));
onBeforeUnmount(() => (refinery.open.value = false));

const siteOf = (place: RefiningPlace) => refiningSite(freightSites.value, place);
const systemName = useSystemNames(() => REFINING_PLACES.map(siteOf).filter((id) => id > 0));
/** 三个地方可能是同一个星系，只列不一样的 */
const placeOptions = computed(() =>
  REFINING_PLACES.map((value) => ({ value, site: siteOf(value) }))
    .filter((entry, index, all) => entry.value === store.state.refining.place || all.findIndex((other) => other.site === entry.site) === index)
    .map(({ value, site }) => ({ value, label: `${i18n.t(`plan.refine.place.${value}`)}${site > 0 ? ` · ${systemName(site)}` : ''}` })),
);

const offer = computed(() => props.data.refiningOffer.value);
const saving = computed(() => (offer.value ? offer.value.direct - offer.value.total : 0));
const percent = computed(() => (offer.value ? `${((Math.abs(saving.value) / offer.value.direct) * 100).toFixed(1)}%` : ''));
/** 精炼得到的，和计划里要用、也能精炼的 */
const minerals = computed(() => [...(offer.value?.minerals.values() ?? [])].filter((entry) => entry.refined > 0 || refinery.refinable.value.has(entry.typeID)).sort((a, b) => b.need - a.need || a.typeID - b.typeID));
const left = computed(() => minerals.value.reduce((sum, entry) => sum + entry.left * entry.unitCost, 0));
const excluded = computed(() => store.state.refining.exclude);
const exclude = (typeID: number) => store.setRefining({ exclude: [...excluded.value, typeID] });
const allow = (typeID: number) => store.setRefining({ exclude: excluded.value.filter((id) => id !== typeID) });
const { amount, refineSources, oreSources, setOreSource } = useRefineInfo();
const scopes = computed(() => [
  { value: 'cheapest' as const, label: i18n.t('plan.refine.scopeCheapest') },
  { value: 'picked' as const, label: i18n.t('plan.refine.scopePicked') },
]);
/** 从“哪种省就用哪种”改成“只精炼选中的”：先选上现在靠精炼得到的 */
const setScope = (scope: 'cheapest' | 'picked') => {
  if (scope === 'cheapest') return store.setRefining({ items: undefined });
  const items = minerals.value.filter((entry) => entry.need > 0 && refinedShare(offer.value, entry.typeID) >= 0.5).map((entry) => entry.typeID);
  if (items.length) store.setRefining({ items });
};
/** 自己采的矿，这次没用上的也列出来 */
const mined = computed(() =>
  Object.entries(store.state.refining.mine).map(([id, perHour]) => {
    const ore = offer.value?.ores.find((entry) => entry.typeID === Number(id));
    return { typeID: Number(id), perHour, quantity: ore ? ore.quantity - ore.owned : 0, seconds: ore?.seconds ?? 0 };
  }),
);
/** 能精炼出这份计划要的东西的矿，还没选的 */
const oreOptions = computed(() =>
  refinery.ores.value
    .filter((ore) => store.state.refining.mine[ore.typeID] === undefined && ore.materials.some((material) => (offer.value?.minerals.get(material.materialTypeID)?.need ?? 0) > 0))
    .map((ore) => ({ value: ore.typeID, label: props.nameOf(ore.typeID) })),
);
const miningLink = (typeID: number, quantity: number) => ({ name: 'mining', query: supplyRequestQuery({ typeID, need: Math.max(1, quantity), plan: store.activeId }) });

const openTool = () => {
  sendToRefining((offer.value?.ores ?? []).map((ore) => ({ name: props.nameOf(ore.typeID), quantity: ore.quantity })));
  void router.push('/reprocess');
};
</script>

<template>
  <div class="bp-body">
    <section class="bp-card">
      <h3>{{ i18n.t('plan.refine.title') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.refine.note') }}</HelpHint></h3>
      <div class="bp-row plan-refine-set">
        <label class="bp-field">
          <span>{{ i18n.t('plan.refine.use') }}</span>
          <n-switch :value="store.state.refining.enabled" size="small" @update:value="(enabled: boolean) => store.setRefining({ enabled })" />
        </label>
        <label class="bp-field plan-refine-place">
          <span>{{ i18n.t('plan.refine.where') }}</span>
          <n-select :value="store.state.refining.place" :options="placeOptions" size="small" @update:value="(place: RefiningPlace) => store.setRefining({ place })" />
        </label>
        <div class="bp-field">
          <span>{{ i18n.t('plan.refine.scope') }}</span>
          <PlanSource :value="store.state.refining.items ? 'picked' : 'cheapest'" :options="scopes" :label="i18n.t('plan.refine.scope')" @change="setScope" />
        </div>
      </div>
      <RefiningFacilityForm />
      <p class="bp-note">{{ i18n.t('plan.refine.shared') }}</p>
    </section>

    <n-skeleton v-if="!refinery.ready.value || data.unpriced.value" text :repeat="4" />
    <n-alert v-else-if="!refinery.ores.value.length" type="warning" :bordered="false">{{ i18n.t('plan.refine.noData') }}</n-alert>
    <p v-else-if="!offer" class="bp-note">{{ i18n.t('plan.refine.nothing') }}</p>
    <template v-else>
      <section class="bp-card">
        <p v-if="!offer.ores.length" class="plan-refine-lead">{{ i18n.t(store.state.refining.items ? 'plan.refine.none' : 'plan.refine.direct') }}</p>
        <template v-else>
          <dl class="plan-refine-totals">
            <div>
              <dt>{{ i18n.t('plan.refine.costDirect') }}</dt>
              <dd><PriceText inline compact :value="offer.direct" /></dd>
            </div>
            <div>
              <dt>{{ i18n.t('plan.refine.costMix') }}</dt>
              <dd><PriceText inline compact :value="offer.total" /></dd>
            </div>
            <div>
              <dt>{{ i18n.t(saving < 0 ? 'plan.refine.costsMore' : 'plan.refine.saves') }}</dt>
              <dd :class="{ 'is-good': saving >= 0 }"><PriceText inline compact :value="Math.abs(saving)" /> · {{ percent }}</dd>
            </div>
          </dl>
          <p class="bp-note">
            {{ i18n.t('plan.refine.count') }}
            <template v-if="left >= 1"> {{ i18n.t('plan.refine.leftWorth') }} <PriceText inline compact :value="left" />{{ i18n.t('plan.refine.leftEnd') }}</template>
          </p>
          <div class="bp-table-wrap">
            <table class="bp-table">
              <thead>
                <tr>
                  <th>{{ i18n.t('plan.refine.ore') }}</th>
                  <th class="num">{{ i18n.t('plan.shopping.quantity') }}</th>
                  <th class="num">{{ i18n.t('reprocess.yield') }}</th>
                  <th class="num">{{ i18n.t('plan.shopping.unit') }}</th>
                  <th class="num">{{ i18n.t('plan.shopping.cost') }}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                <tr v-for="ore in offer.ores" :key="ore.typeID">
                  <td>
                    <TypeLabel :type-id="ore.typeID" :name="nameOf(ore.typeID)" />
                    <small v-if="ore.owned" class="bp-note"> · {{ i18n.t('plan.refine.owned', { n: amount(ore.owned) }) }}</small>
                  </td>
                  <td class="num">{{ amount(ore.quantity) }}</td>
                  <td class="num">{{ (ore.yieldRatio * 100).toFixed(1) }}%</td>
                  <td class="num"><PriceText v-if="Number.isFinite(ore.unitPrice)" inline :value="ore.unitPrice" /><template v-else>—</template></td>
                  <td class="num"><PriceText inline compact :value="ore.cost" /></td>
                  <td>
                    <PlanSource
                      :value="ore.mined ? 'mine' : 'buy'"
                      :options="oreSources"
                      :label="i18n.t('plan.tree.method')"
                      @change="(value) => setOreSource(ore.typeID, value)"
                    />
                    <n-button v-if="!ore.mined" size="tiny" quaternary @click="exclude(ore.typeID)">{{ i18n.t('plan.refine.skip') }}</n-button>
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr>
                  <td colspan="4">{{ i18n.t('plan.refine.tax') }}</td>
                  <td class="num"><PriceText inline compact :value="offer.tax" /></td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </template>
        <p v-if="excluded.length" class="bp-note plan-refine-skipped">
          {{ i18n.t('plan.refine.skipped') }}
          <n-button v-for="typeID in excluded" :key="typeID" size="tiny" @click="allow(typeID)">{{ nameOf(typeID) }} ✕</n-button>
        </p>
        <div v-if="offer.ores.length">
          <n-button size="small" @click="openTool">{{ i18n.t('plan.refine.open') }}</n-button>
        </div>
      </section>

      <section class="bp-card">
        <h3>{{ i18n.t('plan.refine.mined') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.refine.minedNote') }}</HelpHint></h3>
        <n-select
          :value="null"
          :options="oreOptions"
          :placeholder="i18n.t('plan.refine.addMined')"
          filterable
          :filter="filterByName"
          size="small"
          class="plan-refine-pick"
          @update:value="(typeID: number) => store.setMinedOre(typeID, 0)"
        />
        <div v-for="ore in mined" :key="ore.typeID" class="bp-row plan-refine-mined">
          <TypeLabel :type-id="ore.typeID" :name="nameOf(ore.typeID)" />
          <span class="num">{{ ore.quantity > 0 ? `× ${amount(ore.quantity)}` : i18n.t('plan.refine.unused') }}</span>
          <label class="bp-field">
            <span>{{ i18n.t('plan.shopping.selfRate') }}</span>
            <n-input-number
              size="small"
              :value="ore.perHour ? Math.round(ore.perHour * 100) / 100 : null"
              :min="0"
              :show-button="false"
              :placeholder="i18n.t('plan.supply.noRate')"
              @update:value="(value: number | null) => store.setMinedOre(ore.typeID, value ?? 0)"
            />
          </label>
          <span v-if="ore.seconds" class="bp-note">{{ i18n.t('plan.refine.mineTime', { time: formatJobDuration(ore.seconds) }) }}</span>
          <router-link :to="miningLink(ore.typeID, ore.quantity)">{{ i18n.t('plan.supply.open.mining') }}</router-link>
          <n-button size="tiny" quaternary @click="store.setMinedOre(ore.typeID, undefined)">{{ i18n.t('plan.refine.buyInstead') }}</n-button>
        </div>
      </section>

      <section v-if="minerals.length" class="bp-card">
        <h3>{{ i18n.t('plan.refine.minerals') }}</h3>
        <div class="bp-table-wrap">
          <table class="bp-table">
            <thead>
              <tr>
                <th>{{ i18n.t('plan.shopping.item') }}</th>
                <th class="num">{{ i18n.t('plan.refine.need') }}</th>
                <th class="num">{{ i18n.t('plan.refine.refined') }}</th>
                <th class="num">{{ i18n.t('plan.refine.buy') }}</th>
                <th class="num">{{ i18n.t('plan.refine.left') }}</th>
                <th>{{ i18n.t('plan.tree.method') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="entry in minerals" :key="entry.typeID">
                <td><TypeLabel :type-id="entry.typeID" :name="nameOf(entry.typeID)" /></td>
                <td class="num">{{ amount(entry.need) }}</td>
                <td class="num">{{ amount(entry.refined) }}</td>
                <td class="num">{{ entry.need > entry.used ? amount(entry.need - entry.used) : '—' }}</td>
                <td class="num">{{ entry.left > 0 ? amount(entry.left) : '—' }}</td>
                <td>
                  <PlanSource
                    v-if="entry.need > 0"
                    :value="data.isRefined(entry.typeID) ? 'refine' : 'buy'"
                    :options="refineSources"
                    :label="i18n.t('plan.tree.method')"
                    @change="(value) => data.setRefined(entry.typeID, value === 'refine')"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.plan-refine-set {
  align-items: flex-start;
}
.plan-refine-place {
  flex: 1 1 240px;
  max-width: 380px;
}
.plan-refine-pick {
  max-width: 320px;
}
.plan-refine-mined {
  align-items: center;
}
.plan-refine-lead {
  margin: 0;
}
.plan-refine-totals {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: var(--s3);
  margin: 0;
}
.plan-refine-totals dt {
  font-size: var(--t-sm);
  color: var(--muted);
}
.plan-refine-totals dd {
  margin: 0;
  font-size: var(--t-lg);
  font-variant-numeric: tabular-nums;
}
.plan-refine-skipped {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
}
.is-good {
  color: var(--ok);
}
</style>
