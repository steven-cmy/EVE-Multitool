<template>
  <div class="contracts">
    <MarketSkeleton v-if="loading" kind="orders" />
    <n-empty
      v-else-if="unavailable"
      size="small"
      :description="i18n.t('market.contracts.unavailable')"
    >
      <template #extra>
        <n-button size="small" @click="load">{{ i18n.t('market.chart.retry') }}</n-button>
      </template>
    </n-empty>

    <template v-else>
      <div class="contracts-bar">
        <n-radio-group v-model:value="kind" size="small">
          <n-radio-button value="all">
            {{ i18n.t('market.contracts.all') }} {{ int(scoped.length) }}
          </n-radio-button>
          <n-radio-button v-for="item in CONTRACT_KINDS" :key="item" :value="item">
            {{ kindText(item) }} {{ int(counts[item]) }}
          </n-radio-button>
        </n-radio-group>
        <n-checkbox v-if="location" v-model:checked="here">
          {{ i18n.t('market.contracts.here') }}
        </n-checkbox>
      </div>
      <p class="contracts-note">
        {{ i18n.t('market.contracts.noteShort', { time: new Date(snapshotAt).toLocaleString(uiLang) }) }}
      <HelpHint :label="i18n.t('help.sources')">{{ i18n.t('market.contracts.note') }}</HelpHint>
      </p>

      <n-empty
        v-if="sorted.length === 0"
        size="small"
        :description="i18n.t('market.contracts.empty')"
      />
      <div v-else class="contracts-scroll">
        <table class="contracts-table">
          <thead>
            <tr>
              <th
                v-for="col in COLUMNS"
                :key="col.column"
                :class="['col-' + col.column, { num: col.numeric }]"
                :aria-sort="ariaSort(col.column)"
              >
                <button
                  type="button"
                  class="sort-btn"
                  :class="{ 'is-sorted': sort.column === col.column }"
                  @click="sort = toggleContractSort(sort, col.column)"
                >
                  {{ i18n.t('market.contracts.column.' + col.column) }}
                  <span v-if="sort.column === col.column" class="sort-mark">{{
                    sort.direction === 'asc' ? '▲' : '▼'
                  }}</span>
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in shown"
              :key="row.id"
              class="contract-row"
              @click="opened = row.id"
            >
              <td class="contract-type">
                <!-- 整行可点；键盘和读屏用这个按钮 -->
                <button
                  type="button"
                  class="contract-kind"
                  :class="'kind-' + row.kind"
                  :aria-label="
                    i18n.t('market.contracts.view', { kind: kindText(row.kind), id: row.id })
                  "
                  @click.stop="opened = row.id"
                >
                  {{ kindText(row.kind) }}
                </button>
                <span v-if="row.note" class="contract-extra" :title="row.note">{{ row.note }}</span>
              </td>
              <td class="num">{{ row.quantity }}</td>
              <td class="num">
                <span v-if="row.price === 0">{{ i18n.t('market.contracts.free') }}</span>
                <PriceText v-else :value="row.price" />
              </td>
              <td class="num"><PriceText :value="row.unitPrice" /></td>
              <td class="contract-place">
                <span
                  v-if="row.place.security"
                  class="contract-sec"
                  :style="{ color: row.place.color }"
                  >{{ row.place.security }}</span
                >
                <LocationLink
                  :name="row.place.label"
                  :location-id="row.place.locationId"
                  :system-id="row.place.systemId"
                />
              </td>
              <td class="num">{{ row.left }}</td>
            </tr>
          </tbody>
        </table>
        <div v-if="sorted.length > shown.length" class="contracts-more">
          <n-button size="small" @click="limit += PAGE">
            {{
              i18n.t('market.contracts.more', {
                shown: int(shown.length),
                total: int(sorted.length),
              })
            }}
          </n-button>
        </div>
      </div>
    </template>

    <ContractDetailModal
      :show="opened !== undefined"
      :contract-id="opened"
      :type-id="typeId"
      @update:show="(value: boolean) => value || (opened = undefined)"
    />
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  getContractsByType,
  type ContractKind,
  type ContractMatch,
} from '@/core/backend/contracts';
import type { MarketLocation } from '@/core/capabilities/prices';
import LocationLink from '@/shared/location/LocationLink.vue';
import PriceText from '@/shared/price/PriceText.vue';
import { orderRefreshTick } from '@/shared/market/orderRefresh';
import {
  CONTRACT_KINDS,
  DEFAULT_CONTRACT_SORT,
  contractRow,
  countKinds,
  inLocation,
  sortContracts,
  toggleContractSort,
  type ContractColumn,
  type ContractRow,
} from '@/modules/market/domain/contractList';
import MarketSkeleton from '../MarketSkeleton.vue';
import { useMarketFormat } from '../analysis/format';
import { formatLeft } from '../orderFormat';
import ContractDetailModal from './ContractDetailModal.vue';
import { useContractItemText } from './useContractItemText';
import { useContractPlaces } from './useContractPlaces';
import { keepOnBack } from '@/shared/back/pageMemory';

/**
 * 含这个物品的全部公开合同（出售、收购、以物易物、拍卖），默认列出所有星域的；点一行看详情。
 * 数据是后端整理的快照；快递合同不公开物品清单，军团和联盟内部的合同不在公开数据里。
 */
const props = defineProps<{
  typeId: number;
  /** 市场页当前所选的地点；没有单一地点（全宇宙、PLEX）时不给 */
  location?: MarketLocation;
}>();

/** 每次多显示这么多行 */
const PAGE = 100;

const COLUMNS: { column: ContractColumn; numeric?: boolean }[] = [
  { column: 'kind' },
  { column: 'quantity', numeric: true },
  { column: 'price', numeric: true },
  { column: 'unitPrice', numeric: true },
  { column: 'location' },
  { column: 'expires', numeric: true },
];

const i18n = useI18n();
const { int, lang, uiLang } = useMarketFormat();
const { load: loadPlaces, placeOf } = useContractPlaces();
const { itemText } = useContractItemText();

const loading = ref(true);
const unavailable = ref(false);
const snapshotAt = ref(0);
const rows = shallowRef<ContractRow[]>([]);
const kind = ref<ContractKind | 'all'>('all');
const here = ref(false);
const sort = ref(DEFAULT_CONTRACT_SORT);
const limit = ref(PAGE);
const opened = ref<number>();
for (const [name, state] of Object.entries({ kind, here, sort, limit, opened })) {
  keepOnBack(`contracts.${props.typeId}.${name}`, state as Ref<unknown>);
}

const kindText = (value: ContractKind) => i18n.t(`market.contracts.kind.${value}`);
const ariaSort = (column: ContractColumn) =>
  sort.value.column !== column
    ? undefined
    : sort.value.direction === 'asc'
      ? 'ascending'
      : 'descending';

const scoped = computed(() => {
  const place = here.value ? props.location : undefined;
  return place ? rows.value.filter((row) => inLocation(row.contract, place)) : rows.value;
});
const counts = computed(() => countKinds(scoped.value));
const sorted = computed(() =>
  sortContracts(
    kind.value === 'all'
      ? scoped.value
      : scoped.value.filter((row) => row.contract.kind === kind.value),
    sort.value,
    { location: (contract: ContractMatch) => placeOf(contract).label, locale: lang.value },
  ),
);

/** 类型后面的补充：副本属性、要求交出、是否还有别的物品 */
const noteOf = (row: ContractRow): string =>
  [
    row.requested && row.contract.kind !== 'buy' ? i18n.t('market.contracts.requested') : '',
    row.copy ? itemText(row.copy) : '',
    row.others > 0 ? i18n.t('market.contracts.others', { count: int(row.others) }) : '',
  ]
    .filter(Boolean)
    .join(' · ');

const shown = computed(() => {
  const now = Date.now();
  return sorted.value.slice(0, limit.value).map((row) => ({
    id: row.contract.contractId,
    kind: row.contract.kind,
    note: noteOf(row),
    quantity: int(row.quantity),
    price: row.price,
    unitPrice: row.unitPrice,
    place: placeOf(row.contract),
    left: formatLeft(row.expires - now),
  }));
});

/** 只认最后一次请求 */
let latest = 0;
const load = async () => {
  const request = ++latest;
  loading.value = true;
  const result = await getContractsByType(props.typeId);
  if (request !== latest) return;
  unavailable.value = result === undefined;
  snapshotAt.value = result?.snapshotAt ?? 0;
  rows.value = result?.contracts.map(contractRow) ?? [];
  loading.value = false;
  // 地点名在列表出来之后补上
  if (result) await loadPlaces(result.contracts, result.structureNames);
};

watch([kind, here, sort], () => (limit.value = PAGE));
watch(orderRefreshTick, () => void load());
watch(() => [props.typeId, lang.value], load, { immediate: true });
</script>

<style scoped>
.contracts {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-width: 0;
}

.contracts-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3) var(--s6);
}

.contracts-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}

.contracts-scroll {
  overflow: auto;
  max-height: 70vh;
  border: 1px solid var(--line-soft);
}

.contracts-table {
  width: 100%;
  min-width: 900px;
  table-layout: fixed;
  border-collapse: collapse;
  font-size: var(--t-sm);
}

.contracts-table th,
.contracts-table td {
  height: 30px;
  box-sizing: border-box;
  padding: var(--s2) var(--s4);
  border-bottom: 1px solid var(--line-soft);
  overflow: hidden;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.contracts-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--panel-sub);
  color: var(--muted);
  font-weight: 500;
}

.contracts-table .num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.col-quantity {
  width: 100px;
}

.col-price,
.col-unitPrice {
  width: 170px;
}

.col-expires {
  width: 100px;
}

.contract-row {
  cursor: pointer;
}

.contract-row:hover {
  background: var(--row-hover);
}

.contract-kind {
  padding: 0 var(--s2);
  border: 1px solid currentColor;
  border-radius: 3px;
  background: none;
  color: var(--accent);
  font: inherit;
  font-size: var(--t-xs);
  cursor: pointer;
}

/* 和订单列表的卖单、买单同色 */
.kind-sell {
  color: var(--danger, #e86b63);
}

.kind-buy {
  color: var(--ok, #69b38a);
}

.contract-extra {
  margin-left: var(--s3);
  font-size: var(--t-xs);
  color: var(--muted);
}

.contract-sec {
  margin-right: var(--s2);
  font-variant-numeric: tabular-nums;
}

.contracts-more {
  padding: var(--s4);
  text-align: center;
}

.sort-btn {
  max-width: 100%;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.sort-btn:hover,
.sort-btn:focus-visible,
.sort-btn.is-sorted {
  color: var(--accent);
}

.sort-mark {
  font-size: 0.8em;
}
</style>
