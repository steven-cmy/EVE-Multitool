<template>
  <div class="order-list">
    <n-skeleton v-if="loading" text :repeat="6" />

    <n-alert v-else-if="error" type="error" :title="i18n.t('types.loadFailed')">
      {{ error }}
      <n-button size="tiny" class="order-retry" @click="load">
        {{ i18n.t('market.chart.retry') }}
      </n-button>
    </n-alert>

    <template v-else>
      <section v-for="side in sides" :key="side.key" class="order-side">
        <h3 class="order-side-title">
          <span :class="side.key === 'sell' ? 'tone-sell' : 'tone-buy'">{{ side.title }}</span>
          <span class="order-side-count num">
            {{ i18n.t('market.orderList.count', { count: int(side.rows.length) }) }}
          </span>
        </h3>

        <n-empty v-if="side.rows.length === 0" size="small" :description="i18n.t('market.orderList.empty')" />
        <div v-else class="order-scroll">
          <table class="order-table">
            <thead>
              <tr>
                <th class="num">{{ i18n.t('market.orderList.quantity') }}</th>
                <th class="num">{{ i18n.t('market.orderList.price') }}</th>
                <th>{{ i18n.t('market.orderList.location') }}</th>
                <th class="opt">{{ i18n.t('market.orderList.range') }}</th>
                <th class="num opt">{{ i18n.t('market.orderList.minVolume') }}</th>
                <th class="num">{{ i18n.t('market.orderList.expires') }}</th>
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
                    <span>{{ row.location }}</span>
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
import { getMarketOrders, type MarketLocation, type MarketOrder } from '@/api/market';
import { getSystemRow, systemRowName } from '@/api/sde/industry';
import { useLanguageStore } from '@/stores/LanguageStore';
import { stationScope } from '@/tools/market/orderScope';
import { useMarketFormat } from './analysis/format';

/**
 * 逐单订单列表（仿游戏市场窗口）：卖单价低在上，买单价高在上。
 * 数据来自 getMarketOrders（订单在 HTTP 层与在途请求都已合并，与分析页共用）。
 */
const props = defineProps<{ typeId: number; location: MarketLocation }>();

const PAGE = 50;

const i18n = useI18n();
const langStore = useLanguageStore();
const { isk, int } = useMarketFormat();

const loading = ref(true);
const error = ref<string>();
const orders = shallowRef<MarketOrder[]>([]);
const systems = shallowRef<Map<number, { name: string; security: number }>>(new Map());
const shown = reactive<{ sell: number; buy: number }>({ sell: PAGE, buy: PAGE });

const lang = computed(() => langStore.getShortLocale() ?? 'en');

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

const buildRow = (order: MarketOrder) => {
  const system = order.system_id === undefined ? undefined : systems.value.get(order.system_id);
  return {
    id: order.order_id ?? `${order.location_id}-${order.price}-${order.volume_remain}`,
    quantity: int(order.volume_remain),
    total: order.volume_total === undefined ? '' : `${int(order.volume_remain)} / ${int(order.volume_total)}`,
    price: isk(order.price),
    security: system ? formatSecurity(system.security) : undefined,
    secColor: system ? secColor(system.security) : undefined,
    location: system?.name ?? (order.system_id === undefined ? String(order.location_id) : String(order.system_id)),
    kind:
      order.location_id >= 1_000_000_000_000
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
  const sell = inScope.value
    .filter((order) => !order.is_buy_order)
    .sort((a, b) => a.price - b.price || (a.issued ?? '').localeCompare(b.issued ?? ''));
  const buy = inScope.value
    .filter((order) => order.is_buy_order)
    .sort((a, b) => b.price - a.price);
  return [
    { key: 'sell' as const, title: i18n.t('market.sell'), rows: sell.map(buildRow) },
    { key: 'buy' as const, title: i18n.t('market.buy'), rows: buy.map(buildRow) },
  ];
});

const visible = (side: { key: 'sell' | 'buy'; rows: unknown[] }) =>
  (side.rows as ReturnType<typeof buildRow>[]).slice(0, shown[side.key]);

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
  border-collapse: collapse;
  font-size: var(--t-sm);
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
  width: 40%;
}

.order-loc {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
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
  .order-table .opt {
    display: none;
  }
}
</style>
