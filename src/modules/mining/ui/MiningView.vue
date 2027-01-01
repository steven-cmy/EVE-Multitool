<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import GasHarvest from '@/modules/mining/ui/harvest/GasHarvest.vue';
import MarketOptions from '@/shared/market/MarketOptions.vue';
import MiningOres, { type OreMode } from '@/modules/mining/ui/MiningOres.vue';
import MiningFleet from '@/modules/mining/ui/MiningFleet.vue';
import { usePriceBasis } from '@/shared/market/usePriceBasis';
import { TRADE_HUBS } from '@/core/capabilities/prices/hubs';
import { parseSupplyRequest, type SupplyRequest } from '@/modules/industry';
import { miningEntryKind } from '@/modules/mining/domain/entry';
import {
  getGroup,
  getSolarSystem,
  getType,
  listRegions,
  pickLocale,
  type SdeRegion,
  type SdeSolarSystem,
} from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useMarketStore } from '@/shared/market/MarketStore';
import type { FleetGasRate, FleetOreRate } from '@/modules/mining/domain/fleet';

const i18n = useI18n();
const route = useRoute();
const langStore = useLanguageStore();
const marketStore = useMarketStore();
const lang = computed(() => langStore.getNameLang());

const basis = usePriceBasis('mining-price-basis', 'buyFivePercent');
const rate = ref<FleetOreRate>();
const gasRate = ref<FleetGasRate>();

const MODE_KEY = 'mining-mode-v1';
const REFINE_KEY = 'mining-refine-v1';

type ViewMode = OreMode | 'gas';
const isMode = (value: unknown): value is ViewMode =>
  value === 'ore' || value === 'ice' || value === 'moon' || value === 'gas';

// 页签：链接里的 ?mode= 优先（旧的采集链接会跳到 ?mode=gas），其次是上次选的
const readMode = (): ViewMode => {
  const fromQuery = route.query.mode;
  if (isMode(fromQuery)) return fromQuery;
  try {
    const value = localStorage.getItem(MODE_KEY);
    return isMode(value) ? value : 'ore';
  } catch {
    return 'ore';
  }
};
const mode = ref<ViewMode>(readMode());
watch(
  () => route.query.mode,
  (value) => {
    if (isMode(value)) mode.value = value;
  },
);
// 从物品详情页跳来时的定位目标；只在进入页面时用一次
// 生产计划带来的矿或气：先看是哪一类，切到对应页签再显示表格
const request: SupplyRequest | undefined = parseSupplyRequest(route.query);
const placed = ref(!request);
const placeRequest = async ({ typeID }: SupplyRequest) => {
  try {
    const type = await getType(typeID);
    const group = type && (await getGroup(type.groupID));
    const found = type && miningEntryKind(group?.categoryID, type.groupID);
    if (found) mode.value = found;
  } finally {
    placed.value = true;
  }
};
if (request) void placeRequest(request);
const focusTypeId = (() => {
  if (request) return request.typeID;
  const value = Number(route.query.type);
  return Number.isInteger(value) && value > 0 ? value : undefined;
})();
const isGas = computed(() => mode.value === 'gas');
const oreMode = computed<OreMode>(() => (mode.value === 'gas' ? 'ore' : mode.value));
watch(mode, (value) => {
  try {
    localStorage.setItem(MODE_KEY, value);
  } catch {
    // 忽略存储错误
  }
});
const kind = computed(() => (mode.value === 'ice' ? 'ice' : 'ore'));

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
        <h1>
          {{ i18n.t('mining.title') }}
          <HelpHint :label="$t('help.about')">{{ i18n.t('mining.subtitle') }}</HelpHint>
        </h1>
      </div>
    </header>
    <div class="panel-body mining-body">
      <n-radio-group v-model:value="mode" size="small" class="mining-mode">
        <n-radio-button value="ore">{{ i18n.t('mining.mode.ore') }}</n-radio-button>
        <n-radio-button value="ice">{{ i18n.t('mining.mode.ice') }}</n-radio-button>
        <n-radio-button value="moon">{{ i18n.t('mining.mode.moon') }}</n-radio-button>
        <n-radio-button value="gas">{{ i18n.t('mining.mode.gas') }}</n-radio-button>
      </n-radio-group>
      <MiningFleet v-model:rate="rate" v-model:gas-rate="gasRate" :kind="isGas ? 'gas' : kind" />
      <MarketOptions v-model="basis" />
      <div v-if="!isGas" class="mining-refine">
        <label class="mining-refine-field">
          <span>{{ i18n.t('mining.refine.yield') }}</span>
          <n-input-number
            v-model:value="refine.yieldPercent"
            :min="0"
            :max="100"
            :precision="2"
            size="small"
          />
        </label>
        <label class="mining-refine-field">
          <span>{{ i18n.t('mining.refine.tax') }}</span>
          <n-input-number
            v-model:value="refine.taxPercent"
            :min="0"
            :max="100"
            :precision="2"
            size="small"
          />
        </label>
      </div>
      <p class="mining-price-note">
        {{ priceNote
        }}<HelpHint :label="$t('help.calc')">{{ i18n.t('market.fivePercentNote') }}</HelpHint>
      </p>
      <div v-if="placed" class="mining-table">
        <GasHarvest
          v-if="isGas"
          :request="request"
          :region-id="marketStore.location.regionId"
          :station-id="marketStore.location.stationId"
          :price-basis="basis"
          :rate="gasRate"
          :focus-type-id="focusTypeId"
        />
        <MiningOres
          v-else
          :request="request"
          :mode="oreMode"
          :focus-type-id="focusTypeId"
          :region-id="marketStore.location.regionId"
          :station-id="marketStore.location.stationId"
          :price-basis="basis"
          :rate="rate"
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
