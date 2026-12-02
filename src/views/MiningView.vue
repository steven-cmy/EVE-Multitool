<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import GasHarvest from '@/components/Harvest/GasHarvest.vue';
import HarvestCalculator, { type HarvestRate } from '@/components/Harvest/HarvestCalculator.vue';
import MarketOptions from '@/components/Harvest/MarketOptions.vue';
import MiningOres from '@/components/Mining/MiningOres.vue';
import MiningSetup, { type MiningRate } from '@/components/Mining/MiningSetup.vue';
import { usePriceBasis } from '@/composables/usePriceBasis';
import { TRADE_HUBS } from '@/api/market/hubs';
import { getSolarSystem, listRegions, pickLocale, type SdeRegion, type SdeSolarSystem } from '@/api/sde';
import { CATEGORIES, isCategory, readFilter, writeFilter, type Category } from '@/tools/mining/filter';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useMarketStore } from '@/stores/MarketStore';

const i18n = useI18n();
const route = useRoute();
const langStore = useLanguageStore();
const marketStore = useMarketStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const basis = usePriceBasis('mining-price-basis', 'buyFivePercent');
const oreRate = ref<MiningRate>();
const iceRate = ref<MiningRate>();
const gasRate = ref<HarvestRate>();

const REFINE_KEY = 'mining-refine-v1';

const selected = ref<Category[]>(readFilter(route.query.mode));
// 不允许一个都不选：清空时回到全选
watch(selected, (value) => {
  if (value.length === 0) {
    selected.value = [...CATEGORIES];
    return;
  }
  writeFilter(value);
});
watch(
  () => route.query.mode,
  (value) => {
    if (isCategory(value)) selected.value = [value];
  },
);
const has = (item: Category) => selected.value.includes(item);
const showOre = computed(() => has('ore') || has('moon'));
const hasRefinable = computed(() => has('ore') || has('ice') || has('moon'));

// 精炼口径：默认 NPC 空间站、全 V 技能、无植入体的产率 69.57%（见精炼工具），税率 0；可手改
const readRefine = (): { yieldPercent: number; taxPercent: number } => {
  const fallback = { yieldPercent: 69.57, taxPercent: 0 };
  try {
    const parsed = JSON.parse(localStorage.getItem(REFINE_KEY) ?? 'null') as typeof fallback | null;
    if (!parsed) return fallback;
    const clamp = (value: unknown, max: number, alt: number) =>
      Number.isFinite(Number(value)) ? Math.min(max, Math.max(0, Number(value))) : alt;
    return {
      yieldPercent: clamp(parsed.yieldPercent, 100, fallback.yieldPercent),
      taxPercent: clamp(parsed.taxPercent, 100, fallback.taxPercent),
    };
  } catch {
    return fallback;
  }
};
const refine = ref(readRefine());
watch(
  refine,
  (value) => {
    try {
      localStorage.setItem(REFINE_KEY, JSON.stringify(value));
    } catch {
      // 忽略存储错误
    }
  },
  { deep: true },
);

const regions = ref<SdeRegion[]>([]);
const hubSystems = ref<SdeSolarSystem[]>([]);

const regionName = (regionId: number): string => {
  const region = regions.value.find((item) => item.regionID === regionId);
  return region ? pickLocale(region.name, lang.value) : String(regionId);
};

const locationLabel = computed(() => {
  if (marketStore.mode === 'region') {
    return regionName(marketStore.location.regionId);
  }
  const hub = TRADE_HUBS.find((item) => item.key === marketStore.hubKey);
  if (!hub) {
    return regionName(marketStore.location.regionId);
  }
  const system = hubSystems.value.find((item) => item.solarSystemID === hub.systemId);
  const systemLabel = system ? pickLocale(system.name, lang.value) : hub.nameEn;
  return `${systemLabel} · ${regionName(hub.regionId)}`;
});

const priceNote = computed(() =>
  i18n.t('mining.priceAt', {
    location: locationLabel.value,
    basis: i18n.t(`market.basis.${basis.value}`),
  }),
);

onMounted(async () => {
  try {
    const [regionRows, systems] = await Promise.all([
      listRegions(),
      Promise.all(TRADE_HUBS.map((hub) => getSolarSystem(hub.systemId))),
    ]);
    regions.value = regionRows;
    hubSystems.value = systems.filter((system): system is SdeSolarSystem => Boolean(system));
  } catch (error) {
    console.warn('[mining] failed to load region names:', error);
  }
});
</script>

<template>
  <section class="panel">
    <header class="panel-head">
      <div class="mining-titles">
        <span class="panel-kicker">{{ i18n.t('mining.kicker') }}</span>
        <h1>{{ i18n.t('mining.title') }}</h1>
        <p class="panel-sub">{{ i18n.t('mining.subtitle') }}</p>
      </div>
    </header>
    <div class="panel-body mining-body">
      <div class="mining-filter">
        <span class="mining-filter-label">{{ i18n.t('mining.filter') }}</span>
        <n-checkbox-group v-model:value="selected">
          <n-space>
            <n-checkbox v-for="item in CATEGORIES" :key="item" :value="item">
              {{ i18n.t(`mining.mode.${item}`) }}
            </n-checkbox>
          </n-space>
        </n-checkbox-group>
      </div>
      <MiningSetup v-if="showOre" v-model:rate="oreRate" kind="ore" />
      <MiningSetup v-if="has('ice')" v-model:rate="iceRate" kind="ice" />
      <HarvestCalculator v-if="has('gas')" v-model:rate="gasRate" />
      <MarketOptions v-model="basis" />
      <div v-if="hasRefinable" class="mining-refine">
        <label class="mining-refine-field">
          <span>{{ i18n.t('mining.refine.yield') }}</span>
          <n-input-number v-model:value="refine.yieldPercent" :min="0" :max="100" :precision="2" size="small" />
        </label>
        <label class="mining-refine-field">
          <span>{{ i18n.t('mining.refine.tax') }}</span>
          <n-input-number v-model:value="refine.taxPercent" :min="0" :max="100" :precision="2" size="small" />
        </label>
      </div>
      <p class="mining-price-note">{{ priceNote }}</p>
      <p class="mining-price-note">{{ i18n.t('market.fivePercentNote') }}</p>
      <div v-for="item in CATEGORIES.filter(has)" :key="item" class="mining-table">
        <h2 class="mining-section">{{ i18n.t(`mining.mode.${item}`) }}</h2>
        <GasHarvest
          v-if="item === 'gas'"
          :region-id="marketStore.location.regionId"
          :station-id="marketStore.location.stationId"
          :price-basis="basis"
          :rate="gasRate"
        />
        <MiningOres
          v-else
          :mode="item"
          :region-id="marketStore.location.regionId"
          :station-id="marketStore.location.stationId"
          :price-basis="basis"
          :rate="item === 'ice' ? iceRate : oreRate"
          :yield-percent="refine.yieldPercent ?? 0"
          :tax-percent="refine.taxPercent ?? 0"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.mining-titles {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
}

.mining-titles h1 {
  font-size: var(--t-xl);
}

.panel-sub {
  max-width: 80ch;
}

.mining-body {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.mining-refine {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 240px));
  gap: var(--s3) var(--s4);
}

.mining-refine-field {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}

.mining-filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s4);
}

.mining-filter-label {
  font-size: var(--t-sm);
  color: var(--muted);
}

.mining-section {
  margin: 0 0 var(--s2);
  font-size: var(--t-lg);
}

.mining-price-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}

.mining-table {
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
}
</style>
