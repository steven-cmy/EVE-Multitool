<template>
  <n-alert v-if="error" type="error" :title="$t('types.loadFailed')" style="margin-bottom: 1rem">
    {{ error }}
  </n-alert>
  <template v-else>
    <div class="mining-filter">
      <span class="mining-filter-label">{{ $t('mining.table.group') }}</span>
      <n-select
        v-model:value="groupId"
        :options="groupOptions"
        :placeholder="$t('mining.table.allGroups')"
        size="small"
        class="mining-filter-select"
        clearable
        filterable
        :filter="filterByName"
      />
      <n-checkbox v-model:checked="onlyPriced">{{ $t('mining.table.onlyPriced') }}</n-checkbox>
    </div>
    <p v-if="mode === 'moon'" class="mining-table-note">{{ $t('mining.table.moonNote') }}</p>
    <p class="mining-table-note">
      {{ $t('mining.table.refineShort', { yield: yieldPercent, tax: taxPercent }) }}
      <HelpHint :label="$t('help.calc')">{{ $t('mining.table.refineNote', { yield: yieldPercent, tax: taxPercent }) }}</HelpHint>
      <router-link to="/reprocess">{{ $t('mining.table.openReprocess') }}</router-link>
    </p>
    <PlanRequest v-if="request && wanted" :request="request" :name="wanted.name" :per-hour="wanted.perHour" ore />
    <BusyArea :busy="loading">
    <n-data-table
      :single-line="false"
      :columns="columns"
      :data="visibleRows"
      :scroll-x="scrollX"
      :row-key="(row: Row) => row.typeId"
      :row-class-name="(row: Row) => (isFocusRow(row) ? 'row-focus' : '')"
    ><template v-if="loading" #empty><span /></template></n-data-table>
    </BusyArea>
  </template>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { filterByName } from '@/shared/names/filterByName';
import { computed, h, nextTick, onMounted, ref, watch, type PropType } from 'vue';
import type { DataTableColumns } from 'naive-ui';
import { NTag } from 'naive-ui';
import { pickLocale } from '@/core/sde';
import { getMarketStatsBatch, type MarketStats } from '@/core/capabilities/prices';
import i18n from '@/core/i18n';
import { useLanguageStore } from '@/core/settings/LanguageStore.ts';
import PriceText from '@/shared/price/PriceText.vue';
import BusyArea from '@/shared/settled/BusyArea.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import MinerBreakdown from '@/modules/mining/ui/MinerBreakdown.vue';
import type { FleetCrystal, FleetOreRate } from '@/modules/mining/domain/fleet';
import { basisPrice, type PriceBasis } from '@/shared/market/priceBasis';
import { loadOreRows, type OreRow } from '@/modules/mining/domain/data';
import { computeOreValue, haulTripsPerHour, type OreValue } from '@/modules/mining/domain/engine';
import type { SupplyRequest } from '@/modules/industry';
import PlanRequest from '@/modules/mining/ui/PlanRequest.vue';
import { listOreGroups } from '@/modules/reprocess';
import { refinedValuePerUnit } from '@/modules/reprocess';
import { keepOnBack } from '@/shared/back/pageMemory';

export type OreMode = 'ore' | 'ice' | 'moon';

const props = defineProps({
  mode: { type: String as PropType<OreMode>, required: true },
  regionId: { type: Number, required: true },
  stationId: { type: Number, required: false, default: undefined },
  priceBasis: { type: String as PropType<PriceBasis>, required: true },
  rate: { type: Object as PropType<FleetOreRate | undefined>, required: false, default: undefined },
  /** 生产计划要的数量 */
  request: { type: Object as PropType<SupplyRequest | undefined>, required: false, default: undefined },
  /** 从物品详情页跳来时要定位的矿石 typeID（压缩矿会映射到原矿那一行） */
  focusTypeId: { type: Number, required: false, default: undefined },
  /** 精炼产率与税率（百分数） */
  yieldPercent: { type: Number, required: true },
  taxPercent: { type: Number, required: true },
});

const langStore = useLanguageStore();
const lang = computed(() => langStore.getNameLang());

const loading = ref(true);
const error = ref<string>();
const onlyPriced = ref(true);
keepOnBack('mining.onlyPriced', onlyPriced);

const allGroups = ref<Awaited<ReturnType<typeof listOreGroups>>>([]);
const groupOptions = computed(() =>
  allGroups.value
    .filter((group) => group.kind === props.mode)
    .map((group) => ({ value: group.groupID, label: pickLocale(group.name, lang.value) })),
);

// 分组是过滤器（同气云）：不选＝显示该类别下的全部矿；每个类别各记一份选择
const STORAGE_KEY = 'mining-group-v3';
const readStored = (): Record<string, number> => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, value]) => typeof value === 'number')) as Record<
      string,
      number
    >;
  } catch {
    return {};
  }
};
const stored = ref<Record<string, number>>(readStored());
const groupId = computed<number | null>({
  get: () => {
    const value = stored.value[props.mode];
    return groupOptions.value.some((option) => option.value === value) ? value! : null;
  },
  set: (value) => {
    const next = { ...stored.value };
    if (value === null) delete next[props.mode];
    else next[props.mode] = value;
    stored.value = next;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 忽略存储错误
    }
  },
});

const oreRows = ref<OreRow[]>([]);
const stats = ref<Map<number, MarketStats>>(new Map());

const priceOf = (typeID: number): number => basisPrice(stats.value.get(typeID), props.priceBasis);

interface Row {
  typeId: number;
  groupId: number;
  name: string;
  volume: number;
  rawPrice: number;
  compressedTypeId: number | undefined;
  compressedPrice: number | undefined;
  refinedPerRaw: number;
  value: OreValue;
  m3PerHour: number;
  crystals: FleetCrystal[];
  perMiner: number[];
  trips: number | undefined;
  hasPrice: boolean;
}

const rows = computed<Row[]>(() => {
  const rate = props.rate;
  const yieldRatio = props.yieldPercent / 100;
  const tax = props.taxPercent / 100;
  return oreRows.value.map((row) => {
    const mined = rate?.mine({ typeID: row.raw.typeID, groupID: row.raw.type.groupID });
    const m3PerHour = mined?.m3PerHour ?? 0;
    const rawPrice = priceOf(row.raw.typeID);
    const compressedPrice = row.compressed ? priceOf(row.compressed.typeID) : undefined;
    const missing = row.raw.materials.some((material) => priceOf(material.materialTypeID) <= 0);
    const refinedPerRaw = refinedValuePerUnit(
      row.raw.materials,
      yieldRatio,
      row.raw.portionSize,
      tax,
      priceOf,
    );
    const value = computeOreValue({
      m3PerHour,
      rawVolume: row.raw.volume,
      rawPrice,
      compressedPerRaw: row.compressedPerRaw,
      compressedVolume: row.compressed?.volume,
      compressedPrice,
      refinedPerRaw,
      refinedMissingPrice: missing,
    });
    return {
      typeId: row.raw.typeID,
      groupId: row.raw.type.groupID,
      name: pickLocale(row.raw.type.name, lang.value),
      volume: row.raw.volume,
      rawPrice,
      compressedTypeId: row.compressed?.typeID,
      compressedPrice,
      refinedPerRaw,
      value,
      m3PerHour,
      crystals: mined?.crystals ?? [],
      perMiner: mined?.perMiner ?? [],
      trips: haulTripsPerHour(value.compressedM3PerHour ?? m3PerHour, rate?.haulCapacity),
      hasPrice: rawPrice > 0 || (compressedPrice ?? 0) > 0 || !missing,
    };
  });
});

/** 计划要的是压缩矿：原矿的产量换成压缩后的 */
const wanted = computed(() => {
  const row = props.request && rows.value.find((entry) => entry.compressedTypeId === props.request!.typeID);
  const source = row && oreRows.value.find((entry) => entry.raw.typeID === row.typeId);
  return row && source?.compressed
    ? { name: pickLocale(source.compressed.type.name, lang.value), perHour: row.value.rawUnitsPerHour * source.compressedPerRaw }
    : undefined;
});

const isFocusRow = (row: Row) =>
  props.focusTypeId !== undefined &&
  (row.typeId === props.focusTypeId || row.compressedTypeId === props.focusTypeId);

// 定位：选中该行所在分组、必要时取消“只看有价格”，再滚动到该行
const focusRow = async () => {
  const row = rows.value.find(isFocusRow);
  if (!row) return;
  groupId.value = row.groupId;
  if (!row.hasPrice) onlyPriced.value = false;
  await nextTick();
  await nextTick();
  document.querySelector('.row-focus')?.scrollIntoView({ block: 'center' });
};

const visibleRows = computed(() =>
  rows.value
    .filter((row) => groupId.value === null || row.groupId === groupId.value)
    .filter((row) => !onlyPriced.value || row.hasPrice)
    .sort((a, b) => b.value.bestIskPerHour - a.value.bestIskPerHour),
);

const loadPrices = async () => {
  const ids = new Set<number>();
  for (const row of oreRows.value) {
    ids.add(row.raw.typeID);
    if (row.compressed) ids.add(row.compressed.typeID);
    for (const material of row.raw.materials) ids.add(material.materialTypeID);
  }
  if (ids.size === 0) {
    stats.value = new Map();
    return;
  }
  stats.value = await getMarketStatsBatch({ regionId: props.regionId, stationId: props.stationId }, [
    ...ids,
  ]).catch(() => new Map<number, MarketStats>());
};

// 平铺：一次载入当前类别下所有矿石组，分组只是过滤
let turn = 0;
const loadAll = async () => {
  const mine = ++turn;
  loading.value = true;
  try {
    const ids = groupOptions.value.map((option) => option.value);
    const lists = await Promise.all(ids.map((id) => loadOreRows(id)));
    // 又换了类别：旧的不要盖住新的
    if (mine !== turn) return;
    oreRows.value = lists.flat().sort((a, b) => a.raw.typeID - b.raw.typeID);
    await loadPrices();
    error.value = undefined;
  } catch (err) {
    if (mine === turn) error.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (mine === turn) loading.value = false;
  }
};

onMounted(async () => {
  try {
    allGroups.value = await listOreGroups();
    await loadAll();
    await focusRow();
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
    loading.value = false;
  }
});

watch(
  () => props.mode,
  () => void loadAll(),
);
// 市场位置变化：只重新请求价格
watch(
  () => [props.regionId, props.stationId],
  () => {
    if (oreRows.value.length > 0) void loadPrices();
  },
);

const price = (value: number | undefined) => h(PriceText, { value: value && value > 0 ? value : undefined });
const t = (key: string) => i18n.global.t(key);

const optionLabel = (best: Row['value']['best']) =>
  best === 'raw'
    ? t('mining.table.sellRaw')
    : best === 'compressed'
      ? t('mining.table.sellCompressed')
      : best === 'refine'
        ? t('mining.table.sellRefine')
        : '—';

/** 各矿工在这种矿石上的份额：产量和收益都与采矿量成正比 */
const breakdownOf = (row: Row) =>
  (props.rate?.labels ?? []).map((label, index) => {
    const m3 = row.perMiner[index] ?? 0;
    const share = row.m3PerHour > 0 ? m3 / row.m3PerHour : 0;
    return {
      label,
      m3PerHour: m3,
      unitsPerHour: row.value.rawUnitsPerHour * share,
      iskPerHour: row.value.bestIskPerHour * share,
    };
  });

const crystalText = (crystals: FleetCrystal[]) =>
  crystals.length === 0
    ? t('mining.table.crystalNone')
    : crystals
        .map((crystal) =>
          crystal.state === 'applied'
            ? (crystal.name ?? '—')
            : `${crystal.name ?? ''} · ${t(`mining.table.crystal_${crystal.state}`)}`,
        )
        .join(' / ');

const columns = computed<DataTableColumns<Row>>(() => [
  ...((props.rate?.labels.length ?? 0) > 1
    ? ([
        {
          type: 'expand',
          renderExpand: (row: Row) => h(MinerBreakdown, { lines: breakdownOf(row) }),
        },
      ] as DataTableColumns<Row>)
    : []),
  {
    title: () => t('mining.table.ore'),
    key: 'name',
    width: 210,
    fixed: 'left',
    sorter: 'default',
    render: (row) => h(TypeLabel, { typeId: row.typeId, name: row.name }),
  },
  {
    title: () => t('mining.table.volume'),
    key: 'volume',
    width: 90,
    className: 'mining-volume',
    sorter: (a, b) => a.volume - b.volume,
  },
  {
    title: () => t('mining.table.rawPrice'),
    key: 'rawPrice',
    width: 150,
    align: 'right',
    sorter: (a, b) => a.rawPrice - b.rawPrice,
    render: (row) => price(row.rawPrice),
  },
  {
    title: () => t('mining.table.compressedPrice'),
    key: 'compressedPrice',
    width: 150,
    align: 'right',
    sorter: (a, b) => (a.compressedPrice ?? 0) - (b.compressedPrice ?? 0),
    render: (row) => price(row.compressedPrice),
  },
  {
    title: () => t('mining.table.refinedPerUnit'),
    key: 'refinedPerRaw',
    width: 150,
    align: 'right',
    sorter: (a, b) => a.refinedPerRaw - b.refinedPerRaw,
    render: (row) => price(row.refinedPerRaw),
  },
  {
    title: () => t('mining.table.unitsPerHour'),
    key: 'units',
    width: 110,
    align: 'right',
    sorter: (a, b) => a.value.rawUnitsPerHour - b.value.rawUnitsPerHour,
    render: (row) => Math.round(row.value.rawUnitsPerHour).toLocaleString(),
  },
  {
    title: () => t('mining.table.rawIsk'),
    key: 'rawIsk',
    width: 160,
    align: 'right',
    sorter: (a, b) => a.value.rawIskPerHour - b.value.rawIskPerHour,
    render: (row) => price(row.value.rawIskPerHour),
  },
  {
    title: () => t('mining.table.compressedIsk'),
    key: 'compressedIsk',
    width: 160,
    align: 'right',
    sorter: (a, b) => (a.value.compressedIskPerHour ?? 0) - (b.value.compressedIskPerHour ?? 0),
    render: (row) => price(row.value.compressedIskPerHour),
  },
  {
    title: () => t('mining.table.refinedIsk'),
    key: 'refinedIsk',
    width: 160,
    align: 'right',
    sorter: (a, b) => (a.value.refinedIskPerHour ?? 0) - (b.value.refinedIskPerHour ?? 0),
    render: (row) => price(row.value.refinedIskPerHour),
  },
  {
    title: () => t('mining.table.best'),
    key: 'best',
    width: 120,
    sorter: (a, b) => a.value.bestIskPerHour - b.value.bestIskPerHour,
    render: (row) =>
      row.value.best
        ? h(NTag, { size: 'small', type: row.value.best === 'refine' ? 'success' : 'default', bordered: false }, () =>
            optionLabel(row.value.best),
          )
        : '—',
  },
  ...(props.rate?.haulCapacity
    ? ([
        {
          title: () => t('mining.table.haulTrips'),
          key: 'trips',
          width: 110,
          align: 'right',
          sorter: (a: Row, b: Row) => (a.trips ?? 0) - (b.trips ?? 0),
          render: (row: Row) => (row.trips === undefined ? '—' : row.trips.toFixed(2)),
        },
      ] as DataTableColumns<Row>)
    : []),
  ...(props.mode !== 'ice' && (props.rate?.kind ?? 'ore') === 'ore'
    ? ([
        {
          title: () => t('mining.table.crystal'),
          key: 'crystal',
          width: 260,
          render: (row: Row) => crystalText(row.crystals),
        },
      ] as DataTableColumns<Row>)
    : []),
]);

const scrollX = computed(() => 1550 + (props.rate?.haulCapacity ? 110 : 0));
</script>

<style lang="css">
.row-focus td {
  background: var(--accent-soft, rgba(80, 140, 255, 0.16)) !important;
}

.mining-filter {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-bottom: 8px;
  color: var(--muted);
  font-size: var(--t-sm);
}

.mining-filter-select {
  width: 260px;
}

.mining-table-note {
  margin: 0 0 8px;
  font-size: var(--t-sm);
  color: var(--muted);
}

td.mining-volume::after {
  content: ' m³';
}
td.mining-volume {
  text-align: end !important;
}
</style>
