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
      <div class="order-bar">
        <p v-if="markHint" class="order-hint">
          {{ markHint }}
          <RouterLink v-if="markGrant" :to="{ name: 'sso-login', query: markGrant }">
            {{ i18n.t('market.orderList.structureGrant') }}
          </RouterLink>
        </p>
        <ul
          v-else-if="marking"
          class="order-legend"
          :aria-label="i18n.t('market.orderList.legend.title')"
        >
          <li><i class="swatch swatch-near"></i>{{ i18n.t('market.orderList.legend.near') }}</li>
          <li><i class="swatch swatch-far"></i>{{ i18n.t('market.orderList.legend.far') }}</li>
          <li><i class="swatch swatch-dock"></i>{{ i18n.t('market.orderList.legend.dock') }}</li>
        </ul>
        <p v-if="coverageText" class="order-hint">{{ coverageText }}</p>
        <StructureMarketControl :status="structureStatus" />
        <span class="spacer"></span>
        <IconButton :icon="Refresh" :label="i18n.t('market.orderList.refresh')" @click="load" />
        <IconButton
          :icon="Settings"
          :label="i18n.t('market.orderList.settings.title')"
          :aria-pressed="showSettings"
          :secondary="showSettings"
          @click="showSettings = !showSettings"
        />
      </div>
      <n-modal
        v-model:show="showSettings"
        preset="card"
        :title="i18n.t('market.orderList.settings.title')"
        style="width: min(480px, calc(100vw - 32px))"
      >
        <OrderSettingsPanel />
      </n-modal>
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
            v-if="!isDefaultSort(side.key)"
            size="tiny"
            secondary
            @click="prefs[side.key] = defaultSort(side.key)"
          >
            {{ i18n.t('market.orderList.sortReset') }}
          </n-button>
        </h3>

        <div class="order-scroll" :style="{ '--order-rows': prefs.rows }">
          <table class="order-table">
            <!-- 买卖两侧共用同一套列宽与顺序，上下排列时每一列纵向对齐 -->
            <colgroup>
              <col
                v-for="col in columns"
                :key="col.column"
                :class="['col-' + col.column, { opt: col.optional }]"
              />
            </colgroup>
            <thead>
              <tr>
                <th
                  v-for="col in columns"
                  :key="col.column"
                  :class="{ num: col.numeric, opt: col.optional }"
                  :aria-sort="ariaSort(side.key, col.column)"
                >
                  <button
                    type="button"
                    class="sort-btn"
                    :class="{ 'is-sorted': sortInfo(prefs[side.key], col.column) }"
                    :title="
                      col.column === 'distance' && markStatus !== 'ready'
                        ? i18n.t('market.orderList.distanceNeed')
                        : i18n.t('market.orderList.sortHint')
                    "
                    @click="prefs[side.key] = toggleSort(prefs[side.key], col.column)"
                  >
                    <span class="sort-label">{{ i18n.t('market.orderList.' + col.column) }}</span>
                    <span v-if="sortInfo(prefs[side.key], col.column)" class="sort-mark">
                      {{ sortInfo(prefs[side.key], col.column)!.direction === 'asc' ? '▲' : '▼' }}
                      <sup v-if="prefs[side.key].length > 1">{{
                        sortInfo(prefs[side.key], col.column)!.priority
                      }}</sup>
                    </span>
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="side.rows.length === 0" class="order-empty">
                <td :colspan="columns.length">{{ i18n.t('market.orderList.empty') }}</td>
              </tr>
              <tr
                v-for="row in visible(side)"
                :key="row.id"
                :class="[
                  row.mark?.tone && 'mark-' + row.mark.tone,
                  row.mark?.background && 'mark-' + row.mark.background,
                ]"
              >
                <td class="num" :title="row.total">{{ row.quantity }}</td>
                <td class="num order-price"><PriceText :value="row.price" /></td>
                <td class="order-location">
                  <div class="order-loc">
                    <span
                      v-if="row.security !== undefined"
                      class="order-sec"
                      :style="{ color: row.secColor }"
                    >
                      {{ row.security }}
                    </span>
                    <span class="order-loc-name" :title="row.location">{{ row.location }}</span>
                    <span v-if="row.kind" class="order-kind">{{ row.kind }}</span>
                  </div>
                </td>
                <td v-if="prefs.mark" class="num">{{ row.distance }}</td>
                <td class="opt">{{ row.range }}</td>
                <td class="num opt">{{ row.minVolume }}</td>
                <td class="num">{{ row.expires }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="side.rows.length > RENDER_LIMIT" class="order-limit">
            {{
              i18n.t('market.orderList.limited', {
                shown: int(RENDER_LIMIT),
                total: int(side.rows.length),
              })
            }}
          </p>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import { Refresh, Settings } from '@vicons/tabler';
import { storeToRefs } from 'pinia';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import { useRoute } from 'vue-router';
import {
  getCachedStationName,
  getCachedStructureName,
  isStructureId,
  resolveStationNames,
  resolveStructureName,
} from '@/core/esi/names';
import {
  DEFAULT_SCOPES,
  SCOPE_LOCATION,
  SCOPE_STRUCTURE_MARKETS,
  SCOPE_STRUCTURES,
} from '@/core/esi/scopes';
import { useOrderPrefsStore } from '@/modules/market/store/OrderPrefsStore';
import { defaultSort } from '@/modules/market/domain/orderPrefs';
import { useTokenStore } from '@/core/sso/TokenStore';
import {
  getHubOrders,
  getMarketOrders,
  getUniverseOrders,
  type MarketLocation,
  type MarketOrder,
} from '@/core/capabilities/prices';
import { listRegions } from '@/core/sde';
import { TRADE_HUBS } from '@/core/capabilities/prices/hubs';
import { getStructureOrders, type StructureFilter } from '@/core/esi/structureMarket';
import { useStructureMarketStore } from '@/modules/market/store/StructureMarketStore';
import StructureMarketControl from './StructureMarketControl.vue';
import { getSystemRow, systemRowName } from '@/core/sde/industry';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { stationScope } from '@/modules/market/domain/orderScope';
import {
  sortInfo,
  sortOrders,
  toggleSort,
  type OrderColumn,
} from '@/modules/market/domain/orderSort';
import MarketSkeleton from './MarketSkeleton.vue';
import IconButton from './analysis/IconButton.vue';
import OrderSettingsPanel from './OrderSettingsPanel.vue';
import { useOrderMarks } from './useOrderMarks';
import { useMarketFormat } from './analysis/format';

/**
 * 逐单订单列表（仿游戏市场窗口）：卖单价低在上，买单价高在上。
 * 数据来自 getMarketOrders（订单在 HTTP 层与在途请求都已合并，与分析页共用）。
 */
const props = defineProps<{
  typeId: number;
  location: MarketLocation;
  /** 全宇宙市场：hubs = 几个交易中心聚合，all = 所有已采集星域聚合；不传 = 按 location 显示 */
  universe?: 'hubs' | 'all';
}>();

/** 每侧最多渲染的行数（再多的订单对看价没有意义，也会拖慢页面）；超出部分提示 */
const RENDER_LIMIT = 500;
/** 只为每侧前这么多行解析站名/建筑名（建筑名每个要一次授权请求） */
const NAME_LIMIT = 100;

/** 买卖两侧共用的列定义（顺序、对齐、手机上是否隐藏） */
const ALL_COLUMNS: { column: OrderColumn; numeric?: boolean; optional?: boolean }[] = [
  { column: 'quantity', numeric: true },
  { column: 'price', numeric: true },
  { column: 'location' },
  { column: 'distance', numeric: true },
  { column: 'range', optional: true },
  { column: 'minVolume', numeric: true, optional: true },
  { column: 'expires', numeric: true },
];

/** 距离列只在开启「按位置标记」后显示（关闭时界面与原来一致） */
const columns = computed(() =>
  ALL_COLUMNS.filter((col) => col.column !== 'distance' || prefs.value.mark),
);

/** 买单和卖单各自独立排序，优先级记在浏览器里 */
const prefsStore = useOrderPrefsStore();
const { prefs } = storeToRefs(prefsStore);
const showSettings = ref(false);

const isDefaultSort = (side: 'sell' | 'buy'): boolean =>
  JSON.stringify(prefs.value[side]) === JSON.stringify(defaultSort(side));

const ariaSort = (side: 'sell' | 'buy', column: OrderColumn) => {
  const info = sortInfo(prefs.value[side], column);
  return info?.priority === 1 ? (info.direction === 'asc' ? 'ascending' : 'descending') : undefined;
};

const i18n = useI18n();
const langStore = useLanguageStore();
const { int } = useMarketFormat();

const loading = ref(true);
const error = ref<string>();
const orders = shallowRef<MarketOrder[]>([]);
const systems = shallowRef<Map<number, { name: string; security: number; regionId: number }>>(
  new Map(),
);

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

/** 并入的玩家建筑订单（不受空间站过滤；与星域订单里已有的同一张单去重） */
const structureOrders = shallowRef<MarketOrder[]>([]);
const structureStatus = ref<string>();

const inScope = computed(() => {
  const scope = props.universe ? undefined : stationScope(props.location.stationId);
  const base = scope ? orders.value.filter(scope) : orders.value;
  if (structureOrders.value.length === 0) return base;
  const known = new Set(base.map((order) => order.order_id));
  return [...base, ...structureOrders.value.filter((order) => !known.has(order.order_id))];
});

const structureStore = useStructureMarketStore();

/** 能读建筑市场的角色：已登录并授权了建筑市场 scope */
const marketCharacter = computed(() => {
  const character = tokens.activeCharacter;
  return character && !character.needsLogin && character.scopes.includes(SCOPE_STRUCTURE_MARKETS)
    ? character.id
    : undefined;
});

/** 各模式并入哪些建筑：交易中心 = 同星系，星域 = 同星域，全宇宙 = 全部 */
const structureFilter = (): StructureFilter | undefined => {
  if (props.universe) return undefined;
  const hub = TRADE_HUBS.find((item) => item.stationId === props.location.stationId);
  return hub ? { systemId: hub.systemId } : { regionId: props.location.regionId };
};

let structureRequest = 0;
const loadStructures = async () => {
  const request = ++structureRequest;
  const character = marketCharacter.value;
  if (character === undefined || loading.value || error.value) {
    structureOrders.value = [];
    structureStatus.value = undefined;
    return;
  }
  structureStatus.value = i18n.t('market.structures.loading');
  const result = await getStructureOrders({
    characterId: character,
    typeId: props.typeId,
    extraIds: structureStore.manualIds,
    filter: structureFilter(),
    regionOf: async (systemId) => (await getSystemRow(systemId).catch(() => undefined))?.[3],
    onProgress: (done, total) => {
      if (request === structureRequest) {
        structureStatus.value = i18n.t('market.structures.progress', { loaded: done, total });
      }
    },
  }).catch(() => undefined);
  if (request !== structureRequest) return;
  if (!result) {
    structureOrders.value = [];
    structureStatus.value = i18n.t('market.structures.failed', { count: 1 });
    return;
  }
  const missing = [
    ...new Set(
      result.orders
        .map((order) => order.system_id)
        .filter((id): id is number => id !== undefined && !systems.value.has(id)),
    ),
  ];
  const rows = await Promise.all(missing.map((id) => getSystemRow(id).catch(() => undefined)));
  if (request !== structureRequest) return;
  if (rows.some((row) => row !== undefined)) {
    const next = new Map(systems.value);
    for (const row of rows) {
      if (row)
        next.set(row[0], {
          name: systemRowName(row, lang.value),
          security: row[4],
          regionId: row[3],
        });
    }
    systems.value = next;
  }
  structureOrders.value = result.orders;
  const parts = [
    i18n.t('market.structures.progress', { loaded: result.loaded, total: result.total }),
  ];
  if (result.denied) parts.push(i18n.t('market.structures.denied', { count: result.denied }));
  if (result.failed) parts.push(i18n.t('market.structures.failed', { count: result.failed }));
  structureStatus.value = result.total === 0 ? undefined : parts.join(' · ');
};

const locationLabel = (order: MarketOrder): string =>
  nameOf(order.location_id) ??
  (order.system_id === undefined ? undefined : systems.value.get(order.system_id)?.name) ??
  String(order.system_id ?? order.location_id);

/** 距离（光年）：未知显示 —，同星系 0，其余两位小数 */
const formatLy = (value: number | undefined): string =>
  value === undefined ? '—' : value === 0 ? '0' : value.toFixed(2);

const buildRow = (order: MarketOrder) => {
  const place = nameOf(order.location_id);
  const system = order.system_id === undefined ? undefined : systems.value.get(order.system_id);
  return {
    mark: markFor(order),
    distance: formatLy(distanceOf(order)),
    locationId: order.location_id,
    id: order.order_id ?? `${order.location_id}-${order.price}-${order.volume_remain}`,
    quantity: int(order.volume_remain),
    total:
      order.volume_total === undefined
        ? ''
        : `${int(order.volume_remain)} / ${int(order.volume_total)}`,
    price: order.price,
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

const {
  status: markStatus,
  markFor,
  distanceOf,
  refresh: refreshMarks,
} = useOrderMarks({
  enabled: computed(() => prefs.value.mark),
  regionOf: (systemId) => systems.value.get(systemId)?.regionId,
});

const marking = computed(() => markStatus.value === 'ready' || markStatus.value === 'loading');

const markGrant = computed(() => {
  if (markStatus.value !== 'login' && markStatus.value !== 'scope') return undefined;
  const character = tokens.activeCharacter;
  return {
    scope: [...new Set([...(character?.scopes ?? DEFAULT_SCOPES), SCOPE_LOCATION])].join(' '),
    ...(character ? { character: character.id } : {}),
    redirect: route.fullPath,
  };
});

const markHint = computed(() => {
  switch (markStatus.value) {
    case 'login':
      return i18n.t('market.orderList.mark.login');
    case 'scope':
      return i18n.t('market.orderList.mark.scope');
    case 'error':
      return i18n.t('market.orderList.mark.error');
    default:
      return undefined;
  }
});

const sides = computed(() => {
  // 依赖 systems/语言，让星系名到位后重新生成
  void systems.value;
  void lang.value;
  void placeNames.value;
  const context = { locationLabel, distanceOf, locale: lang.value };
  const sell = sortOrders(
    inScope.value.filter((order) => !order.is_buy_order),
    prefs.value.sell,
    context,
  );
  const buy = sortOrders(
    inScope.value.filter((order) => order.is_buy_order),
    prefs.value.buy,
    context,
  );
  return [
    { key: 'sell' as const, title: i18n.t('market.sell'), rows: sell.map(buildRow) },
    { key: 'buy' as const, title: i18n.t('market.buy'), rows: buy.map(buildRow) },
  ];
});

const visible = (side: { rows: unknown[] }) =>
  (side.rows as ReturnType<typeof buildRow>[]).slice(0, RENDER_LIMIT);

/** 当前显示的订单所在地点（去重）；只解析这些，点开订单 tab 才会走到这里 */
const shownLocationIds = computed(() => {
  const ids = new Set<number>();
  for (const side of sides.value) {
    for (const row of visible(side).slice(0, NAME_LIMIT)) ids.add(row.locationId);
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
    if (!loading.value && shownLocationIds.value.length > 0)
      void loadPlaceNames(shownLocationIds.value);
  },
  { immediate: true },
);

/** 全宇宙「所有星域」标签的覆盖范围；其它情况为空 */
const coverage = ref<{ loaded: number; total: number; oldest: number }>();

const loadOrders = async (): Promise<MarketOrder[]> => {
  coverage.value = undefined;
  if (props.universe === 'hubs') {
    return getHubOrders(props.typeId);
  }
  if (props.universe === 'all') {
    const [result, regions] = await Promise.all([
      getUniverseOrders(props.typeId),
      listRegions().catch(() => []),
    ]);
    const known = regions.filter(
      (region) => region.regionID >= 10_000_000 && region.regionID < 11_000_000,
    ).length;
    coverage.value = {
      loaded: result.loadedRegions.length,
      total: Math.max(known, result.mirroredRegions.length),
      oldest: result.oldestFetchedAt,
    };
    return result.orders;
  }
  return getMarketOrders(props.location.regionId, props.typeId);
};

const coverageText = computed(() => {
  const value = coverage.value;
  if (!value) return undefined;
  const minutes = Math.max(0, Math.round((Date.now() - value.oldest) / 60_000));
  return i18n.t('market.universeCoverage', { loaded: value.loaded, total: value.total, minutes });
});

/** 只认最后一次请求 */
let latest = 0;

const load = async () => {
  const request = ++latest;
  loading.value = true;
  error.value = undefined;
  structureOrders.value = [];
  structureStatus.value = undefined;
  try {
    const list = await loadOrders();
    const ids = [
      ...new Set(
        list.map((order) => order.system_id).filter((id): id is number => id !== undefined),
      ),
    ];
    const rows = await Promise.all(ids.map((id) => getSystemRow(id).catch(() => undefined)));
    if (request !== latest) return;
    systems.value = new Map(
      rows
        .filter((row) => row !== undefined)
        .map((row) => [
          row[0],
          { name: systemRowName(row, lang.value), security: row[4], regionId: row[3] },
        ]),
    );
    orders.value = list;
    placeNames.value = new Map();
    // 位置标记只在加载/刷新订单时读取一次
    void nextTick(refreshMarks);
    // 星域订单先显示，建筑订单簿（整本翻页）在后台取到后并入
    loading.value = false;
    void loadStructures();
  } catch (err) {
    if (request !== latest) return;
    error.value =
      err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
  } finally {
    if (request === latest) loading.value = false;
  }
};

watch(
  () => [marketCharacter.value, structureStore.manualIds.join(',')],
  () => void loadStructures(),
);

watch(
  () => [
    props.typeId,
    props.location.regionId,
    props.location.stationId,
    props.universe,
    lang.value,
  ],
  load,
  {
    immediate: true,
  },
);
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

/* 表头 + 设置行数的数据行；超出用滚动条（表头固定在顶部） */
.order-scroll {
  --order-row-h: 30px;
  overflow: auto;
  max-height: calc(var(--order-row-h) * (var(--order-rows, 15) + 1) + 2px);
  border: 1px solid var(--line-soft);
}

.order-table th,
.order-table td {
  height: var(--order-row-h);
  box-sizing: border-box;
}

.order-table th {
  z-index: 1;
}

.order-empty td {
  text-align: center !important;
  color: var(--muted);
}

.order-limit {
  margin: 0;
  padding: var(--s3);
  text-align: center;
  font-size: var(--t-xs);
  color: var(--muted);
}

.order-bar {
  display: flex;
  align-items: center;
  gap: var(--s4);
  min-width: 0;
}

.order-bar .spacer {
  flex: 1;
}

.order-legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s5);
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--t-xs);
  color: var(--muted);
}

.order-legend li {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
}

.swatch {
  display: inline-block;
  width: 1.3333em;
  height: 1em;
  border: 1px solid var(--line-soft);
  font-style: normal;
  font-size: var(--t-sm);
  text-align: center;
}

.swatch-near,
tr.mark-near {
  background: rgba(105, 179, 138, 0.16);
}

.swatch-far,
tr.mark-far {
  background: rgba(232, 107, 99, 0.16);
}

/* 黄色背景盖过淡绿：卖单在当前星系但不在当前空间站 */
.swatch-dock,
tr.mark-dock {
  background: rgba(215, 163, 74, 0.28);
}

.order-table tbody tr.mark-near:hover,
.order-table tbody tr.mark-far:hover,
.order-table tbody tr.mark-dock:hover {
  filter: brightness(1.15);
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
  width: 170px;
}

.col-distance {
  width: 100px;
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

@media (max-width: 640px) {
  .order-table {
    min-width: 540px;
  }

  .order-table .opt {
    display: none;
  }

  /* 横向滚动时固定第一列，看右边的价格和地点时还知道是哪一行 */
  .order-table th:first-child,
  .order-table td:first-child {
    position: sticky;
    left: 0;
    z-index: 1;
    background: var(--panel);
  }

  .order-table th:first-child {
    background: var(--panel-sub);
    z-index: 2;
  }
}
</style>
