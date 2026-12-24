<template>
  <n-alert v-if="error" type="error" :title="$t('types.loadFailed')" style="margin-bottom: 1rem">
    {{ error }}
  </n-alert>
  <template v-else>
    <div class="harvest-filter">
      <span class="harvest-filter-label">{{ $t('harvest.gas.filter') }}</span>
      <n-select
        v-model:value="gasGroup"
        :options="filterOptions"
        clearable
        size="small"
        :placeholder="$t('harvest.gas.allGroups')"
        class="harvest-filter-select"
      />
    </div>
    <PlanRequest v-if="request && wanted" :request="request" :name="wanted.name" :per-hour="wanted.unitsPerHour" :ore="false" />
    <BusyArea :busy="loading">
    <n-data-table
      :single-line="false"
      :columns="columns"
      :data="visibleGases"
      :scroll-x="rate ? 1080 : 630"
      :row-key="(row: Gas) => row.typeId"
      :row-class-name="(row: Gas) => (row.typeId === focusTypeId ? 'row-focus' : '')"
    ><template v-if="loading" #empty><span /></template></n-data-table>
    </BusyArea>
  </template>
</template>

<script setup lang="ts">
import {
  getMarketGroup,
  getType,
  listTypeIdsByGroup,
  pickLocale,
  type Localized,
  type SdeMarketGroup,
} from '@/core/sde';
import { getMarketStatsBatch, type MarketStats } from '@/core/capabilities/prices';
import i18n from '@/core/i18n';
import { useLanguageStore } from '@/core/settings/LanguageStore.ts';
import type { DataTableBaseColumn, DataTableColumns } from 'naive-ui';
import { computed, h, nextTick, onMounted, reactive, ref, watch, type PropType } from 'vue';
import PriceText from '@/shared/price/PriceText.vue';
import BusyArea from '@/shared/settled/BusyArea.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { basisPrice, type PriceBasis } from '@/shared/market/priceBasis';
import type { SupplyRequest } from '@/modules/industry';
import PlanRequest from '@/modules/mining/ui/PlanRequest.vue';
import MinerBreakdown from '@/modules/mining/ui/MinerBreakdown.vue';
import type { FleetGasRate } from '@/modules/mining/domain/fleet';

const props = defineProps({
  regionId: {
    type: Number,
    required: true,
  },
  stationId: {
    type: Number,
    required: false,
  },
  priceBasis: {
    type: String as PropType<PriceBasis>,
    required: true,
  },
  /** 生产计划要的数量 */
  request: { type: Object as PropType<SupplyRequest | undefined>, required: false, default: undefined },
  /** 从物品详情页跳来时要定位的气云 typeID */
  focusTypeId: { type: Number, required: false, default: undefined },
  /** 采集配置算出的每小时采集量；没有时只显示价格列 */
  rate: {
    type: Object as PropType<FleetGasRate | undefined>,
    required: false,
    default: undefined,
  },
});

const gasCloudGroup = 711;
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const loading = ref(true);
const error = ref<string>();
const showUnpublish = ref<boolean>(false);

interface GasSource {
  typeId: number;
  marketGroup: number;
  volume: number;
  published: boolean;
  name: Localized;
}

interface Gas {
  typeId: number;
  marketGroup: number;
  name: string;
  volume: number;
  published: boolean;
  unitPrice: number;
  pricePerVolume: number;
  unitsPerHour: number;
  iskPerHour: number;
  /** 装满一舱的价值 */
  holdValue: number | undefined;
}

// SDE 里的静态数据，只请求一次
const gasSources = ref<GasSource[]>([]);
// 单价，来自 ESI 市场统计；与语言无关，切换语言不重新请求
const marketStats = ref<Map<number, MarketStats>>(new Map());
// 市场分组记录（用于筛选项文案）
const marketGroupRecords = ref<Map<number, SdeMarketGroup>>(new Map());

const gases = computed<Gas[]>(() =>
  gasSources.value.map((source) => {
    const unitPrice = basisPrice(marketStats.value.get(source.typeId), props.priceBasis);
    return {
      typeId: source.typeId,
      marketGroup: source.marketGroup,
      name: pickLocale(source.name, lang.value),
      volume: source.volume,
      published: source.published,
      unitPrice,
      pricePerVolume: source.volume > 0 ? unitPrice / source.volume : 0,
      unitsPerHour:
        props.rate && source.volume > 0 ? props.rate.m3PerHour / source.volume : 0,
      iskPerHour:
        props.rate && source.volume > 0 ? (props.rate.m3PerHour / source.volume) * unitPrice : 0,
      holdValue:
        props.rate?.holdCapacity && source.volume > 0
          ? (props.rate.holdCapacity / source.volume) * unitPrice
          : undefined,
    };
  }),
);

const wanted = computed(() => gases.value.find((gas) => gas.typeId === props.request?.typeID));

const visibleGases = computed(() =>
  gases.value.filter(
    (row) =>
      (showUnpublish.value || row.published) &&
      (gasGroup.value === null || row.marketGroup === gasGroup.value),
  ),
);

const STORAGE_KEY = 'harvest-gas-filter';
const gasGroup = ref<number | null>(null);
const filterOptions = ref<{ label: string; value: number }[]>([]);

const restoreFilter = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return;
    }
    const value = Number(raw);
    if (Number.isFinite(value) && value > 0) {
      gasGroup.value = value;
    }
  } catch {
    // ignore storage errors
  }
};

const refreshFilterOptions = () => {
  const options = [...marketGroupRecords.value.values()]
    .sort((a, b) => a.marketGroupID - b.marketGroupID)
    .map((record) => ({
      label: pickLocale(record.name, lang.value),
      value: record.marketGroupID,
    }));
  filterOptions.value = options;
  if (gasGroup.value !== null && !options.some((option) => option.value === gasGroup.value)) {
    gasGroup.value = null;
  }
};

const loadStaticData = async () => {
  // 分组 711 是气云；界面上用 showUnpublish 过滤，所以这里连未发布一起取
  const typeIds = await listTypeIdsByGroup(gasCloudGroup, true);
  const types = await Promise.all(typeIds.map((typeId) => getType(typeId)));

  gasSources.value = types
    .filter((type): type is NonNullable<typeof type> => Boolean(type))
    .map((type) => ({
      typeId: type.typeID,
      marketGroup: type.marketGroupID ?? 0,
      volume: type.volume ?? 0,
      published: type.published,
      name: type.name,
    }));

  const groupIds = [
    ...new Set(gasSources.value.map((gas) => gas.marketGroup).filter((id) => id > 0)),
  ];
  const records = await Promise.all(groupIds.map((id) => getMarketGroup(id)));
  marketGroupRecords.value = new Map(
    records
      .filter((record): record is SdeMarketGroup => Boolean(record))
      .map((record) => [record.marketGroupID, record]),
  );

  refreshFilterOptions();
};

const loadPrices = async () => {
  const typeIds = gasSources.value.map((gas) => gas.typeId);
  if (typeIds.length === 0) {
    return;
  }

  const result = await getMarketStatsBatch(
    { regionId: props.regionId, stationId: props.stationId },
    typeIds,
  ).catch(() => new Map<number, MarketStats>());

  marketStats.value = result;
};

// 定位：清掉过滤器、必要时显示未发布，再滚动到该行
const focusRow = async () => {
  const id = props.focusTypeId;
  const source = id === undefined ? undefined : gasSources.value.find((gas) => gas.typeId === id);
  if (!source) return;
  gasGroup.value = null;
  if (!source.published) showUnpublish.value = true;
  await nextTick();
  document.querySelector('.row-focus')?.scrollIntoView({ block: 'center' });
};

onMounted(async () => {
  restoreFilter();
  try {
    await loadStaticData();
    await loadPrices();
    await focusRow();
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
});

watch(lang, () => refreshFilterOptions());

// 市场位置变化：只重新请求价格，不动 SDE 静态数据
watch(
  () => [props.regionId, props.stationId],
  () => {
    if (gasSources.value.length > 0) {
      void loadPrices();
    }
  },
);

// 价格口径变化不发请求：gases 是 computed，会直接用已有的 marketStats 重算

// 语言切换只更新名称与筛选项文案，不重新请求任何数据
watch(gasGroup, (value) => {
  try {
    if (value === null) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, String(value));
    }
  } catch {
    // ignore storage errors
  }
});

const gasColumn = reactive<DataTableBaseColumn<Gas>>({
  title: () => i18n.global.t('harvest.gas.gasType'),
  key: 'name',
  width: 200,
  sorter: 'default',
  render: (row) => h(TypeLabel, { typeId: row.typeId, name: row.name }),
});

const price = (value: number | undefined) => h(PriceText, { value });

/** 各矿工在这种气云上的份额 */
const breakdownOf = (row: Gas) =>
  (props.rate?.labels ?? []).map((label, index) => {
    const m3 = props.rate?.perMiner[index] ?? 0;
    const share = props.rate && props.rate.m3PerHour > 0 ? m3 / props.rate.m3PerHour : 0;
    return {
      label,
      m3PerHour: m3,
      unitsPerHour: row.unitsPerHour * share,
      iskPerHour: row.iskPerHour * share,
    };
  });

const columns = computed<DataTableColumns<Gas>>(() => [
  ...((props.rate?.labels.length ?? 0) > 1
    ? ([
        {
          type: 'expand',
          renderExpand: (row: Gas) => h(MinerBreakdown, { lines: breakdownOf(row) }),
        },
      ] as DataTableColumns<Gas>)
    : []),
  gasColumn,
  {
    title: () => i18n.global.t('harvest.gas.unitPrice'),
    key: 'unitPrice',
    sorter: (row1, row2) => row1.unitPrice - row2.unitPrice,
    align: 'right',
    width: 170,
    render(row) {
      return price(row.unitPrice);
    },
  },
  {
    title: () => i18n.global.t('harvest.gas.volume'),
    key: 'volume',
    width: 90,
    sorter: (row1, row2) => row1.volume - row2.volume,
    className: 'volume',
  },
  {
    title: () => i18n.global.t('harvest.gas.pricePerVolume'),
    key: 'pricePerVolume',
    sorter: (row1, row2) => row1.pricePerVolume - row2.pricePerVolume,
    align: 'right',
    width: 170,
    render(row) {
      return price(row.pricePerVolume);
    },
  },
  ...(props.rate
    ? ([
        {
          title: () => i18n.global.t('harvest.gas.unitsPerHour'),
          key: 'unitsPerHour',
          width: 110,
          sorter: (row1: Gas, row2: Gas) => row1.unitsPerHour - row2.unitsPerHour,
          render: (row: Gas) => Math.round(row.unitsPerHour).toLocaleString(),
        },
        {
          title: () => i18n.global.t('harvest.gas.iskPerHour'),
          key: 'iskPerHour',
          sorter: (row1: Gas, row2: Gas) => row1.iskPerHour - row2.iskPerHour,
          align: 'right',
          width: 170,
          render: (row: Gas) => price(row.iskPerHour),
        },
        {
          title: () => i18n.global.t('harvest.gas.holdValue'),
          key: 'holdValue',
          sorter: (row1: Gas, row2: Gas) => (row1.holdValue ?? 0) - (row2.holdValue ?? 0),
          align: 'right',
          width: 170,
          render: (row: Gas) => price(row.holdValue),
        },
      ] as DataTableColumns<Gas>)
    : []),
]);

</script>

<style lang="css">
.row-focus td {
  background: var(--accent-soft, rgba(80, 140, 255, 0.16)) !important;
}

.harvest-filter {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  color: var(--muted);
  font-size: var(--t-sm);
}

.harvest-filter-select {
  width: 260px;
}

td.volume::after {
  content: ' m³';
}
td.volume {
  text-align: end !important;
}
</style>
