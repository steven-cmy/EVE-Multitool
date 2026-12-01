<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ i18n.t('reprocess.kicker') }}</span>
      <h1>{{ i18n.t('reprocess.title') }}</h1>
      <span class="spacer"></span>
      <MarketLocationPicker />
    </header>

    <div class="panel-body reprocess-body">
      <p class="panel-sub">{{ i18n.t('reprocess.subtitle') }}</p>

      <div class="reprocess-controls">
        <n-select
          v-model:value="selectedGroupId"
          :options="groupOptions"
          size="small"
          filterable
          class="reprocess-group"
        />

        <n-radio-group v-model:value="priceBasis" size="small" @update:value="savePriceBasis">
          <n-radio-button value="sellBest">{{ i18n.t('market.basis.sellBest') }}</n-radio-button>
          <n-radio-button value="buyBest">{{ i18n.t('market.basis.buyBest') }}</n-radio-button>
        </n-radio-group>

        <span class="reprocess-yield">
          {{ i18n.t('reprocess.yield') }}
          <b class="num">{{ (yieldRatio * 100).toFixed(2) }} %</b>
        </span>
      </div>

      <div class="reprocess-params">
        <label class="reprocess-field">
          <span>{{ i18n.t('reprocess.facility') }}</span>
          <n-select v-model:value="params.facility" :options="facilityOptions" size="small" />
        </label>
        <label class="reprocess-field">
          <span>{{ i18n.t('reprocess.rig') }}</span>
          <n-select v-model:value="params.rig" :options="rigOptions" size="small" />
        </label>
        <label class="reprocess-field">
          <span>{{ i18n.t('reprocess.security') }}</span>
          <n-select v-model:value="params.security" :options="securityOptions" size="small" />
        </label>
        <label class="reprocess-field">
          <span>{{ i18n.t('reprocess.reprocessing') }}</span>
          <n-input-number v-model:value="params.reprocessing" :min="0" :max="5" size="small" />
        </label>
        <label class="reprocess-field">
          <span>{{ i18n.t('reprocess.efficiency') }}</span>
          <n-input-number v-model:value="params.efficiency" :min="0" :max="5" size="small" />
        </label>
        <label class="reprocess-field">
          <span>{{ i18n.t('reprocess.oreProcessing') }}</span>
          <n-input-number v-model:value="params.oreProcessing" :min="0" :max="5" size="small" />
        </label>
        <label class="reprocess-field">
          <span>{{ i18n.t('reprocess.implant') }}</span>
          <n-select v-model:value="params.implant" :options="implantOptions" size="small" />
        </label>
        <label class="reprocess-field">
          <span>{{ i18n.t('reprocess.tax') }}</span>
          <n-input-number
            v-model:value="taxPercent"
            :min="0"
            :max="100"
            :precision="2"
            size="small"
          >
            <template #suffix>%</template>
          </n-input-number>
        </label>
      </div>

      <p class="reprocess-note">{{ i18n.t('reprocess.wholePortion') }}</p>

      <n-skeleton v-if="loading" text :repeat="5" />
      <n-alert v-else-if="error" type="error" :title="i18n.t('types.loadFailed')">
        {{ error }}
      </n-alert>
      <n-data-table
        v-else
        :columns="columns"
        :data="rows"
        :row-key="(row: OreRow) => row.typeID"
        size="small"
        :bordered="false"
        :single-line="false"
      />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, h, onMounted, ref, watch } from 'vue';
import TypeLabel from '@/components/Type/TypeLabel.vue';
import { useI18n } from 'vue-i18n';
import {
  getMarketStatsBatch,
  type MarketStats,
} from '@/api/market';
import {
  getType,
  getTypeMaterials,
  listGroupsByCategory,
  listTypeIdsByGroup,
  pickLocale,
  type SdeGroup,
  type SdeType,
} from '@/api/sde';
import MarketLocationPicker from '@/components/Market/MarketLocationPicker.vue';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useMarketStore } from '@/stores/MarketStore';
import {
  computeYield,
  refinedValuePerUnit,
  type FacilityType,
  type ReprocessParams,
  type RigType,
  type SecurityType,
  type TypeMaterial,
} from '@/tools/reprocess/yield';

const ORE_CATEGORY_ID = 25;
const PARAMS_STORAGE_KEY = 'reprocess-params';
const BASIS_STORAGE_KEY = 'reprocess-price-basis';

const i18n = useI18n();
const langStore = useLanguageStore();
const marketStore = useMarketStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

type PriceBasis = 'sellBest' | 'buyBest';

interface StoredParams extends ReprocessParams {
  tax: number;
}

const DEFAULT_PARAMS: StoredParams = {
  facility: 'npc',
  stationEfficiency: 0.5,
  rig: 'none',
  security: 'high',
  reprocessing: 5,
  efficiency: 5,
  oreProcessing: 5,
  implant: 0,
  tax: 0.05,
};

const readStoredParams = (): StoredParams => {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_PARAMS };
  }
  try {
    const raw = localStorage.getItem(PARAMS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_PARAMS };
    }
    const parsed = JSON.parse(raw) as Partial<StoredParams>;
    return {
      facility: ['npc', 'athanor', 'tatara', 'upwell'].includes(String(parsed.facility))
        ? (parsed.facility as FacilityType)
        : DEFAULT_PARAMS.facility,
      stationEfficiency:
        typeof parsed.stationEfficiency === 'number' ? parsed.stationEfficiency : 0.5,
      rig: ['none', 't1', 't2'].includes(String(parsed.rig))
        ? (parsed.rig as RigType)
        : DEFAULT_PARAMS.rig,
      security: ['high', 'low', 'null'].includes(String(parsed.security))
        ? (parsed.security as SecurityType)
        : DEFAULT_PARAMS.security,
      reprocessing: Number(parsed.reprocessing ?? 5),
      efficiency: Number(parsed.efficiency ?? 5),
      oreProcessing: Number(parsed.oreProcessing ?? 5),
      implant: [0, 0.01, 0.02, 0.04].includes(Number(parsed.implant))
        ? Number(parsed.implant)
        : 0,
      tax: Number.isFinite(Number(parsed.tax)) ? Number(parsed.tax) : 0.05,
    };
  } catch {
    return { ...DEFAULT_PARAMS };
  }
};

const readPriceBasis = (): PriceBasis => {
  if (typeof localStorage === 'undefined') {
    return 'sellBest';
  }
  try {
    const raw = localStorage.getItem(BASIS_STORAGE_KEY);
    return raw === 'buyBest' ? 'buyBest' : 'sellBest';
  } catch {
    return 'sellBest';
  }
};

const params = ref<StoredParams>(readStoredParams());
const priceBasis = ref<PriceBasis>(readPriceBasis());
const taxPercent = computed({
  get: () => params.value.tax * 100,
  set: (value: number | null) => {
    params.value.tax = Math.min(1, Math.max(0, (value ?? 0) / 100));
  },
});

const yieldRatio = computed(() => computeYield(params.value));

const groups = ref<SdeGroup[]>([]);
const selectedGroupId = ref<number>();
const ores = ref<SdeType[]>([]);
const materials = ref<Map<number, TypeMaterial[]>>(new Map());
const stats = ref<Map<number, MarketStats>>(new Map());
const loading = ref(true);
const error = ref<string>();

const groupName = (group: SdeGroup) => pickLocale(group.name, lang.value);

const groupOptions = computed(() =>
  [...groups.value]
    .sort((a, b) => groupName(a).localeCompare(groupName(b)))
    .map((group) => ({ value: group.groupID, label: groupName(group) })),
);

const facilityOptions = computed(() => [
  { value: 'npc', label: i18n.t('reprocess.facilityNpc') },
  { value: 'athanor', label: i18n.t('reprocess.facilityAthanor') },
  { value: 'tatara', label: i18n.t('reprocess.facilityTatara') },
  { value: 'upwell', label: i18n.t('reprocess.facilityUpwell') },
]);

const rigOptions = computed(() => [
  { value: 'none', label: i18n.t('reprocess.rigNone') },
  { value: 't1', label: i18n.t('reprocess.rigT1') },
  { value: 't2', label: i18n.t('reprocess.rigT2') },
]);

const securityOptions = computed(() => [
  { value: 'high', label: i18n.t('reprocess.securityHigh') },
  { value: 'low', label: i18n.t('reprocess.securityLow') },
  { value: 'null', label: i18n.t('reprocess.securityNull') },
]);

const implantOptions = computed(() => [
  { value: 0, label: i18n.t('reprocess.implantNone') },
  { value: 0.01, label: 'RX-801 (+1%)' },
  { value: 0.02, label: 'RX-802 (+2%)' },
  { value: 0.04, label: 'RX-804 (+4%)' },
]);

const priceOf = (typeID: number): number => {
  const entry = stats.value.get(typeID);
  if (!entry) {
    return 0;
  }
  return priceBasis.value === 'buyBest' ? entry.buy.best : entry.sell.best;
};

interface OreRow {
  typeID: number;
  name: string;
  unitPrice: number;
  refinedValue: number;
  diff: number;
  perM3: number;
}

const formatIsk = (value: number): string =>
  value.toLocaleString(lang.value, { maximumFractionDigits: 2 });

const columns = computed(() => [
  {
    title: i18n.t('reprocess.column.ore'),
    key: 'name',
    sorter: (a: OreRow, b: OreRow) => a.name.localeCompare(b.name),
    render: (row: OreRow) => h(TypeLabel, { typeId: row.typeID, name: row.name }),
  },
  {
    title: i18n.t('reprocess.column.unitPrice'),
    key: 'unitPrice',
    sorter: (a: OreRow, b: OreRow) => a.unitPrice - b.unitPrice,
    render: (row: OreRow) => formatIsk(row.unitPrice),
  },
  {
    title: i18n.t('reprocess.column.refinedValue'),
    key: 'refinedValue',
    sorter: (a: OreRow, b: OreRow) => a.refinedValue - b.refinedValue,
    render: (row: OreRow) => formatIsk(row.refinedValue),
  },
  {
    title: i18n.t('reprocess.column.diff'),
    key: 'diff',
    sorter: (a: OreRow, b: OreRow) => a.diff - b.diff,
    render: (row: OreRow) => formatIsk(row.diff),
  },
  {
    title: i18n.t('reprocess.column.perM3'),
    key: 'perM3',
    sorter: (a: OreRow, b: OreRow) => a.perM3 - b.perM3,
    render: (row: OreRow) => formatIsk(row.perM3),
  },
]);

const rows = computed<OreRow[]>(() =>
  ores.value.map((ore) => {
    const portionSize = ore.portionSize ?? 1;
    const oreMaterials = materials.value.get(ore.typeID) ?? [];
    const refinedValue = refinedValuePerUnit(
      oreMaterials,
      yieldRatio.value,
      portionSize,
      params.value.tax,
      priceOf,
    );
    const unitPrice = priceOf(ore.typeID);
    return {
      typeID: ore.typeID,
      name: pickLocale(ore.name, lang.value),
      unitPrice,
      refinedValue,
      diff: refinedValue - unitPrice,
      perM3: ore.volume && ore.volume > 0 ? refinedValue / ore.volume : 0,
    };
  }),
);

const loadPrices = async () => {
  const typeIds = new Set<number>();
  for (const ore of ores.value) {
    typeIds.add(ore.typeID);
  }
  for (const list of materials.value.values()) {
    for (const material of list) {
      typeIds.add(material.materialTypeID);
    }
  }

  if (typeIds.size === 0) {
    stats.value = new Map();
    return;
  }

  stats.value = await getMarketStatsBatch(marketStore.location, [...typeIds]).catch(
    () => new Map<number, MarketStats>(),
  );
};

const loadOres = async () => {
  loading.value = true;
  error.value = undefined;
  ores.value = [];
  materials.value = new Map();

  try {
    const groupId = selectedGroupId.value;
    if (groupId === undefined) {
      return;
    }

    const ids = await listTypeIdsByGroup(groupId, false);
    const types = (await Promise.all(ids.map((id) => getType(id)))).filter(
      (type): type is SdeType => Boolean(type) && type!.published === true,
    );

    const materialMap = new Map<number, TypeMaterial[]>();
    await Promise.all(
      types.map(async (type) => {
        const record = await getTypeMaterials(type.typeID);
        materialMap.set(type.typeID, record?.materials ?? []);
      }),
    );

    ores.value = types;
    materials.value = materialMap;
    await loadPrices();
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};

const loadGroups = async () => {
  try {
    const all = await listGroupsByCategory(ORE_CATEGORY_ID);
    groups.value = all.filter((group) => group.published);
    if (groups.value.length > 0 && selectedGroupId.value === undefined) {
      selectedGroupId.value = groups.value[0]!.groupID;
    } else {
      await loadOres();
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
    loading.value = false;
  }
};

const savePriceBasis = (next: PriceBasis) => {
  priceBasis.value = next;
  try {
    localStorage.setItem(BASIS_STORAGE_KEY, next);
  } catch {
    // 忽略存储错误
  }
};

watch(selectedGroupId, () => {
  void loadOres();
});

watch(
  () => [marketStore.mode, marketStore.hubKey, marketStore.regionId],
  () => {
    if (ores.value.length > 0) {
      void loadPrices();
    }
  },
);

watch(
  params,
  () => {
    try {
      localStorage.setItem(PARAMS_STORAGE_KEY, JSON.stringify(params.value));
    } catch {
      // 忽略存储错误
    }
  },
  { deep: true },
);

onMounted(() => {
  void loadGroups();
});
</script>

<style scoped>
.spacer {
  flex: 1;
}

.reprocess-body {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.reprocess-controls {
  display: flex;
  align-items: center;
  gap: var(--s4);
  flex-wrap: wrap;
}

.reprocess-group {
  width: 240px;
}

.reprocess-yield {
  font-size: var(--t-sm);
  color: var(--muted);
}

.reprocess-yield b {
  color: var(--text);
}

.reprocess-params {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: var(--s3) var(--s4);
}

.reprocess-field {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}

.reprocess-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}

@media (max-width: 600px) {
  .reprocess-group {
    width: 100%;
  }

  .reprocess-controls {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
