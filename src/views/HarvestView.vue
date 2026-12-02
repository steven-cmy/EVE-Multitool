<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import GasHarvest from '@/components/Harvest/GasHarvest.vue';
import HarvestCalculator, { type HarvestRate } from '@/components/Harvest/HarvestCalculator.vue';
import MarketOptions from '@/components/Harvest/MarketOptions.vue';
import { readPriceBasis, type PriceBasis } from '@/components/Harvest/priceBasis';
import { TRADE_HUBS } from '@/api/market/hubs';
import { getSolarSystem, listRegions, pickLocale, type SdeRegion, type SdeSolarSystem } from '@/api/sde';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useMarketStore } from '@/stores/MarketStore';

const i18n = useI18n();
const langStore = useLanguageStore();
const marketStore = useMarketStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const basis = ref<PriceBasis>(readPriceBasis());
const rate = ref<HarvestRate>();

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
  i18n.t('harvest.priceAt', {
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
    console.warn('[harvest] failed to load region names:', error);
  }
});
</script>

<template>
  <section class="panel">
    <header class="panel-head">
      <div class="harvest-titles">
        <span class="panel-kicker">{{ i18n.t('harvest.kicker') }}</span>
        <h1>{{ i18n.t('harvest.title') }}</h1>
        <p class="panel-sub">{{ i18n.t('harvest.subtitle') }}</p>
      </div>
    </header>
    <div class="panel-body harvest-body">
      <HarvestCalculator v-model:rate="rate" />
      <MarketOptions v-model="basis" />
      <p class="harvest-price-note">{{ priceNote }}</p>
      <p class="harvest-price-note">{{ i18n.t('market.fivePercentNote') }}</p>
      <div class="harvest-table">
        <GasHarvest
          :region-id="marketStore.location.regionId"
          :station-id="marketStore.location.stationId"
          :price-basis="basis"
          :rate="rate"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.harvest-titles {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
}

.harvest-titles h1 {
  font-size: var(--t-xl);
}

.panel-sub {
  max-width: 80ch;
}

.harvest-body {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.harvest-price-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}

.harvest-table {
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
}
</style>
