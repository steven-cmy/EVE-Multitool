<template>
  <div class="order-list">
    <MarketSkeleton v-if="loading" kind="orders" />

    <n-alert v-else-if="error" type="error" :title="i18n.t('types.loadFailed')">
      {{ error }}
      <n-button size="tiny" class="order-retry" @click="load">
        {{ i18n.t('market.chart.retry') }}
      </n-button>
    </n-alert>

    <template v-else>
      <p v-if="showStructureHint" class="order-hint">
        {{ i18n.t('market.orderList.structureHint') }}
        <RouterLink :to="{ name: 'sso-login', query: grantQuery }">
          {{ i18n.t('market.orderList.structureGrant') }}
        </RouterLink>
      </p>
      <section v-for="side in sides" :key="side.key" class="order-side">
        <h3 class="order-side-title">
          <span :class="side.key === 'sell' ? 'tone-sell' : 'tone-buy'">{{ side.title }}</span>
          <span class="order-side-count num">
            {{ i18n.t('market.orderList.count', { count: int(side.rows.length) }) }}
          </span>
          <span class="spacer"></span>
          <span v-if="side.rows.length > 1" class="order-sort-hint">
            {{ i18n.t('market.orderList.sortHint') }}
          </span>
          <n-button
            v-if="sorts[side.key].length > 0"
            size="tiny"
            secondary
            @click="sorts[side.key] = clearSort()"
          >
            {{ i18n.t('market.orderList.sortClear') }}
          </n-button>
        </h3>

        <n-empty v-if="side.rows.length === 0" size="small" :description="i18n.t('market.orderList.empty')" />
        <div v-else class="order-scroll">
          <table class="order-table">
            <!-- 买卖两侧共用同一套列宽与顺序，上下排列时每一列纵向对齐 -->
            <colgroup>
              <col v-for="col in COLUMNS" :key="col.column" :class="['col-' + col.column, { opt: col.optional }]" />
            </colgroup>
            <thead>
              <tr>
                <th
                  v-for="col in COLUMNS"
                  :key="col.column"
                  :class="{ num: col.numeric, opt: col.optional }"
                  :aria-sort="ariaSort(side.key, col.column)"
                >
                  <button
                    type="button"
                    class="sort-btn"
                    :class="{ 'is-sorted': sortInfo(sorts[side.key], col.column) }"
                    :title="i18n.t('market.orderList.sortHint')"
                    @click="sorts[side.key] = toggleSort(sorts[side.key], col.column)"
                  >
                    <span class="sort-label">{{ i18n.t('market.orderList.' + col.column) }}</span>
                    <span v-if="sortInfo(sorts[side.key], col.column)" class="sort-mark">
                      {{ sortInfo(sorts[side.key], col.column)!.direction === 'asc' ? '▲' : '▼' }}
                      <sup v-if="sorts[side.key].length > 1">{{ sortInfo(sorts[side.key], col.column)!.priority }}</sup>
                    </span>
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in visible(side)" :key="row.id">
                <td class="num" :title="row.total">{{ row.quantity }}</td>
                <td class="num order-price">{{ row.price }}</td>
                <td class="order-location">
                  <div class="order-loc">
                    <span v-if="row.security !== undefined" class="order-sec" :style="{ color: row.secColor }">
                      {{ row.security }}
                    </span>
                    <span class="order-loc-name" :title="row.location">{{ row.location }}</span>
                    <span v-if="row.kind" class="order-kind">{{ row.kind }}</span>
                  </div>
                </td>
                <td class="opt">{{ row.range }}</td>
                <td class="num opt">{{ row.minVolume }}</td>
                <td class="num">{{ row.expires }}</td>
              </tr>
            </tbody>
          </table>
          <div v-if="side.rows.length > shown[side.key]" class="order-more">
            <n-button size="small" secondary @click="shown[side.key] += PAGE">
              {{ i18n.t('market.orderList.showMore', { count: Math.min(PAGE, side.rows.length - shown[side.key]) }) }}
            </n-button>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import {
  getCachedStationName,
  getCachedStructureName,
  isStructureId,
  resolveStationNames,
  resolveStructureName,
} from '@/api/esi/names';
import { DEFAULT_SCOPES, SCOPE_STRUCTURES } from '@/api/esi/scopes';
import { useTokenStore } from '@/stores/TokenStore';
import { getMarketOrders, type MarketLocation, type MarketOrder } from '@/api/market';
import { getSystemRow, systemRowName } from '@/api/sde/industry';
import { useLanguageStore } from '@/stores/LanguageStore';
import { stationScope } from '@/tools/market/orderScope';
import {
  clearSort,
  sortInfo,
  sortOrders,
  toggleSort,
  type OrderColumn,
  type SortKey,
} from '@/tools/market/orderSort';
import MarketSkeleton from './MarketSkeleton.vue';
import { useMarketFormat } from './analysis/format';

/**
 * 逐单订单列表（仿游戏市场窗口）：卖单价低在上，买单价高在上。
 * 数据来自 getMarketOrders（订单在 HTTP 层与在途请求都已合并，与分析页共用）。
 */
const props = defineProps<{ typeId: number; location: MarketLocation }>();

const PAGE = 50;

/** 买卖两侧共用的列定义（顺序、对齐、手机上是否隐藏） */
const COLUMNS: { column: OrderColumn; numeric?: boolean; optional?: boolean }[] = [
  { column: 'quantity', numeric: true },
  { column: 'price', numeric: true },
  { column: 'location' },
  { column: 'range', optional: true },
  { column: 'minVolume', numeric: true, optional: true },
  { column: 'expires', numeric: true },
];

/** 买单和卖单各自独立排序 */
const sorts = reactive<{ sell: SortKey[]; buy: SortKey[] }>({ sell: [], buy: [] });

const ariaSort = (side: 'sell' | 'buy', column: OrderColumn) => {
  const info = sortInfo(sorts[side], column);
  return info?.priority === 1 ? (info.direction === 'asc' ? 'ascending' : 'descending') : undefined;
};

const i18n = useI18n();
const langStore = useLanguageStore();
const { isk, int } = useMarketFormat();

const loading = ref(true);
const error = ref<string>();
const orders = shallowRef<MarketOrder[]>([]);
const systems = shallowRef<Map<number, { name: string; security: number }>>(new Map());
const shown = reactive<{ sell: number; buy: number }>({ sell: PAGE, buy: PAGE });

const lang = computed(() => langStore.getShortLocale() ?? 'en');
const route = useRoute();
const tokens = useTokenStore();

/** 具体站名 / 建筑名（location_id → 名称），只解析当前显示的订单 */
const placeNames = shallowRef<Map<number, string>>(new Map());

/** 能读建筑名的角色：当前角色已登录且授权了建筑名 scope */
const structureCharacter = computed(() => {
  const character = tokens.activeCharacter;
  return character && !character.needsLogin && character.scopes.includes(SCOPE_STRUCTURES)
    ? character.id
    : undefined;
});

const grantQuery = computed(() => {
  const character = tokens.activeCharacter;
  return {
    scope: [...(character?.scopes ?? DEFAULT_SCOPES), SCOPE_STRUCTURES].join(' '),
    ...(character ? { character: character.id } : {}),
    redirect: route.fullPath,
  };
});

const nameOf = (locationId: number): string | undefined =>
  placeNames.value.get(locationId) ??
  (isStructureId(locationId)
    ? structureCharacter.value === undefined
      ? undefined
      : getCachedStructureName(structureCharacter.value, locationId)
    : getCachedStationName(locationId));

/** 当前星系安全等级配色：高安绿、低安橙、null 红 */
const secColor = (security: number): string => {
  if (security >= 0.5) return 'var(--ok, #69b38a)';
  if (security > 0) return 'var(--warn, #d7a34a)';
  return 'var(--danger, #e86b63)';
};

const formatSecurity = (security: number): string => {
  const rounded = Math.round(security * 10) / 10;
  return (rounded <= 0 ? Math.min(0, rounded) : rounded).toFixed(1);
};

const expiryOf = (order: MarketOrder): string => {
  if (!order.issued || !order.duration) return '—';
  const left = new Date(order.issued).getTime() + order.duration * 86_400_000 - Date.now();
  if (!Number.isFinite(left)) return '—';
  if (left <= 0) return '0';
  const days = Math.floor(left / 86_400_000);
  const hours = Math.floor((left % 86_400_000) / 3_600_000);
  if (days > 0) return `${days}d ${hours}h`;
  const minutes = Math.floor((left % 3_600_000) / 60_000);
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
};

const rangeOf = (order: MarketOrder): string => {
  if (!order.is_buy_order) return '—';
  switch (order.range) {
    case undefined:
      return '—';
    case 'station':
      return i18n.t('market.orderList.rangeStation');
    case 'solarsystem':
      return i18n.t('market.orderList.rangeSystem');
    case 'region':
      return i18n.t('market.orderList.rangeRegion');
    default:
      return i18n.t('market.orderList.rangeJumps', { count: order.range });
  }
};

const inScope = computed(() => {
  const scope = stationScope(props.location.stationId);
  return scope ? orders.value.filter(scope) : orders.value;
});

const locationLabel = (order: MarketOrder): string =>
  nameOf(order.location_id) ??
  (order.system_id === undefined ? undefined : systems.value.get(order.system_id)?.name) ??
  String(order.system_id ?? order.location_id);

const buildRow = (order: MarketOrder) => {
  const place = nameOf(order.location_id);
  const system = order.system_id === undefined ? undefined : systems.value.get(order.system_id);
  return {
    locationId: order.location_id,
    id: order.order_id ?? `${order.location_id}-${order.price}-${order.volume_remain}`,
    quantity: int(order.volume_remain),
    total: order.volume_total === undefined ? '' : `${int(order.volume_remain)} / ${int(order.volume_total)}`,
    price: isk(order.price),
    security: system ? formatSecurity(system.security) : undefined,
    secColor: system ? secColor(system.security) : undefined,
    location:
      place ??
      system?.name ??
      (order.system_id === undefined ? String(order.location_id) : String(order.system_id)),
    kind: place
      ? ''
      : order.location_id >= 1_000_000_000_000
        ? i18n.t('market.orderList.structure')
        : i18n.t('market.orderList.station'),
    range: rangeOf(order),
    minVolume: int(order.min_volume ?? 1),
    expires: expiryOf(order),
  };
};

const sides = computed(() => {
  // 依赖 systems/语言，让星系名到位后重新生成
  void systems.value;
  void lang.value;
  void placeNames.value;
  const context = { locationLabel, locale: lang.value };
  const sell = sortOrders(
    inScope.value.filter((order) => !order.is_buy_order),
    sorts.sell,
    context,
  );
  const buy = sortOrders(
    inScope.value.filter((order) => order.is_buy_order),
    sorts.buy,
    context,
  );
  return [
    { key: 'sell' as const, title: i18n.t('market.sell'), rows: sell.map(buildRow) },
    { key: 'buy' as const, title: i18n.t('market.buy'), rows: buy.map(buildRow) },
  ];
});

const visible = (side: { key: 'sell' | 'buy'; rows: unknown[] }) =>
  (side.rows as ReturnType<typeof buildRow>[]).slice(0, shown[side.key]);

/** 当前显示的订单所在地点（去重）；只解析这些，点开订单 tab 才会走到这里 */
const shownLocationIds = computed(() => {
  const ids = new Set<number>();
  for (const side of sides.value) {
    for (const row of visible(side)) ids.add(row.locationId);
  }
  return [...ids].sort((a, b) => a - b);
});

const showStructureHint = computed(
  () => structureCharacter.value === undefined && shownLocationIds.value.some(isStructureId),
);

let namesRequest = 0;
const loadPlaceNames = async (ids: number[]) => {
  const request = ++namesRequest;
  const names = new Map(placeNames.value);
  const stations = ids.filter((id) => !isStructureId(id));
  const structures = ids.filter(isStructureId);
  const character = structureCharacter.value;

  await Promise.all([
    resolveStationNames(stations)
      .then((found) => found.forEach((name, id) => names.set(id, name)))
      .catch(() => undefined),
    ...(character === undefined
      ? []
      : structures.map((id) =>
          resolveStructureName(character, id)
            .then((name) => {
              if (name) names.set(id, name);
            })
            // 需要重新登录或被限流：保留「建筑」标记即可
            .catch(() => undefined),
        )),
  ]);
  if (request === namesRequest) placeNames.value = names;
};

watch(
  () => `${shownLocationIds.value.join(',')}|${structureCharacter.value ?? ''}`,
  () => {
    if (!loading.value && shownLocationIds.value.length > 0) void loadPlaceNames(shownLocationIds.value);
  },
  { immediate: true },
);

/** 只认最后一次请求 */
let latest = 0;

const load = async () => {
  const request = ++latest;
  loading.value = true;
  error.value = undefined;
  shown.sell = PAGE;
  shown.buy = PAGE;
  try {
    const list = await getMarketOrders(props.location.regionId, props.typeId);
    const ids = [...new Set(list.map((order) => order.system_id).filter((id): id is number => id !== undefined))];
    const rows = await Promise.all(ids.map((id) => getSystemRow(id).catch(() => undefined)));
    if (request !== latest) return;
    systems.value = new Map(
      rows
        .filter((row) => row !== undefined)
        .map((row) => [row[0], { name: systemRowName(row, lang.value), security: row[4] }]),
    );
    orders.value = list;
    placeNames.value = new Map();
  } catch (err) {
    if (request !== latest) return;
    error.value = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
  } finally {
    if (request === latest) loading.value = false;
  }
};

watch(() => [props.typeId, props.location.regionId, props.location.stationId, lang.value], load, {
  immediate: true,
});
</script>

<style scoped>
.order-list {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
  min-width: 0;
}

.order-hint {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}

.order-retry {
  margin-left: var(--s4);
}

.order-side-title {
  display: flex;
  align-items: baseline;
  gap: var(--s4);
  margin: 0 0 var(--s3);
  font-size: var(--t-md);
}

.order-side-title .spacer {
  flex: 1;
}

.order-table th {
  overflow: hidden;
  text-overflow: ellipsis;
}

.tone-sell {
  color: var(--danger, #e86b63);
}

.tone-buy {
  color: var(--ok, #69b38a);
}

.order-side-count {
  color: var(--muted);
  font-size: var(--t-sm);
  font-weight: 400;
}

.order-scroll {
  overflow-x: auto;
  border: 1px solid var(--line-soft);
}

.order-table {
  width: 100%;
  min-width: 700px;
  table-layout: fixed;
  border-collapse: collapse;
  font-size: var(--t-sm);
}

.col-quantity {
  width: 120px;
}

.col-price {
  width: 110px;
}

.col-range {
  width: 96px;
}

.col-minVolume {
  width: 96px;
}

.col-expires {
  width: 110px;
}

.sort-btn {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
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
  white-space: nowrap;
}

.sort-mark sup {
  font-size: 0.85em;
  margin-left: 1px;
}

.order-sort-hint {
  color: var(--dim);
  font-size: var(--t-xs);
  font-weight: 400;
}

@media (max-width: 640px) {
  .order-sort-hint {
    display: none;
  }
}

.order-table th,
.order-table td {
  padding: var(--s2) var(--s4);
  border-bottom: 1px solid var(--line-soft);
  white-space: nowrap;
  text-align: left;
}

.order-table th {
  color: var(--muted);
  font-weight: 500;
  background: var(--panel-sub);
  position: sticky;
  top: 0;
}

.order-table .num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.order-table tbody tr:hover {
  background: var(--row-hover);
}

.order-price {
  color: var(--text);
}

.order-location {
  overflow: hidden;
}

.order-loc {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  min-width: 0;
}

.order-loc-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.order-sec,
.order-kind {
  flex: none;
}

.order-sec {
  font-variant-numeric: tabular-nums;
}

.order-kind {
  color: var(--muted);
  font-size: var(--t-xs);
}

.order-more {
  display: flex;
  justify-content: center;
  padding: var(--s3);
}

@media (max-width: 640px) {
  .order-table {
    min-width: 540px;
  }

  .order-table .opt {
    display: none;
  }
}
</style>
