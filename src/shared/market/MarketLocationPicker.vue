<template>
  <div class="market-location">
    <n-radio-group :value="shownMode" size="small" @update:value="onMode">
      <n-radio-button value="hub">
        {{ i18n.t('market.scope.system') }}
      </n-radio-button>
      <n-radio-button value="region">
        {{ i18n.t('market.scope.region') }}
      </n-radio-button>
      <n-radio-button v-if="universe" value="universe">
        {{ i18n.t('market.scope.universe') }}
      </n-radio-button>
    </n-radio-group>

    <n-radio-group
      v-if="universe && marketStore.mode === 'universe'"
      :value="marketStore.universeTab"
      size="small"
      @update:value="marketStore.setUniverseTab"
    >
      <n-radio-button value="hubs">
        {{ i18n.t('market.universeHubs') }}
      </n-radio-button>
      <n-radio-button value="all">
        {{ i18n.t('market.universeAll') }}
      </n-radio-button>
    </n-radio-group>

    <n-select
      v-else-if="shownMode === 'hub'"
      :value="marketStore.hubKey"
      :options="hubOptions"
      size="small"
      class="market-location-select"
      @update:value="onHub"
    />
    <n-select
      v-else
      :value="marketStore.regionId"
      :options="regionOptions"
      size="small"
      filterable
      class="market-location-select"
      @update:value="onRegion"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { TRADE_HUBS, type TradeHub } from '@/core/capabilities/prices/hubs';
import { getSolarSystem, listRegions, pickLocale } from '@/core/sde';
import type { SdeRegion, SdeSolarSystem } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useMarketStore, type MarketMode } from '@/shared/market/MarketStore';

/** 市场浏览器才有「全宇宙市场」；其它页面传 false，选了全宇宙时按交易中心显示 */
const props = withDefaults(defineProps<{ universe?: boolean }>(), { universe: false });

const i18n = useI18n();
const langStore = useLanguageStore();
const marketStore = useMarketStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const regions = ref<SdeRegion[]>([]);
const hubSystems = ref<SdeSolarSystem[]>([]);

const regionName = (regionId: number): string => {
  const region = regions.value.find((item) => item.regionID === regionId);
  return region ? pickLocale(region.name, lang.value) : '';
};

const hubSystemName = (hub: TradeHub): string => {
  const system = hubSystems.value.find((item) => item.solarSystemID === hub.systemId);
  return system ? pickLocale(system.name, lang.value) : hub.nameEn;
};

const hubOptions = computed(() =>
  TRADE_HUBS.map((hub) => {
    const system = hubSystemName(hub);
    const region = regionName(hub.regionId);
    return { value: hub.key, label: region ? `${system} · ${region}` : system };
  }),
);

const regionOptions = computed(() =>
  regions.value
    .filter((region) => region.regionID >= 10000000 && region.regionID < 11000000)
    .map((region) => ({ value: region.regionID, label: pickLocale(region.name, lang.value) }))
    .sort((a, b) => a.label.localeCompare(b.label)),
);

const shownMode = computed<MarketMode>(() =>
  marketStore.mode === 'universe' && !props.universe ? 'hub' : marketStore.mode,
);

const onMode = (next: MarketMode) => {
  marketStore.setMode(next);
};

const onHub = (next: string) => {
  marketStore.setHub(next);
};

const onRegion = (next: number) => {
  marketStore.setRegion(next);
};

onMounted(async () => {
  try {
    const [regionRows, systems] = await Promise.all([
      listRegions(),
      Promise.all(TRADE_HUBS.map((hub) => getSolarSystem(hub.systemId))),
    ]);
    regions.value = regionRows;
    hubSystems.value = systems.filter((system): system is SdeSolarSystem => Boolean(system));
  } catch (error) {
    console.warn('[market] failed to load regions/systems:', error);
  }
});
</script>

<style scoped>
.market-location {
  display: flex;
  align-items: center;
  gap: var(--s3);
  flex-wrap: wrap;
  min-width: 0;
}

.market-location-select {
  min-width: 180px;
  max-width: 320px;
}

@media (max-width: 600px) {
  .market-location {
    width: 100%;
    flex-direction: column;
    align-items: stretch;
  }

  .market-location-select {
    width: 100%;
    max-width: none;
    min-width: 0;
  }
}
</style>
