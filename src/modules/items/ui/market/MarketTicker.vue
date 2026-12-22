<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { getMarketHistory, getMarketStats } from '@/core/capabilities/prices';
import { marketLocationFor } from '@/core/capabilities/prices/globalMarket';
import { MARKET_STATS_TTL_MS } from '@/core/capabilities/prices';
import { getType, pickLocale } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useQuickbarStore } from '@/modules/items/store/QuickbarStore';
import { useMarketStore } from '@/shared/market/MarketStore';
import { formatPrice } from '@/shared/price/format';
import TypeImage from '@/shared/type/TypeImage.vue';
import { TICKER_TYPE_IDS, changePercent } from './ticker';

/**
 * 页面底部的滚动价格条：物品名、最优卖价、较上一交易日均价的涨跌。
 * 价格走门面的 5 分钟缓存与并发限制；历史由 ESI 按 Expires 缓存。
 */
interface Entry {
  typeId: number;
  name: string;
  price: number;
  change?: number;
}

const i18n = useI18n();
const market = useMarketStore();
const quickbar = useQuickbarStore();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const entries = ref<Entry[]>([]);
let timer: ReturnType<typeof setInterval> | undefined;
let token = 0;

const loadOne = async (typeId: number): Promise<Entry | undefined> => {
  const location = marketLocationFor(market.location, typeId);
  const [type, stats, history] = await Promise.all([
    getType(typeId),
    getMarketStats(market.location, typeId),
    getMarketHistory(location.regionId, typeId).catch(() => []),
  ]);
  if (!type || !stats || stats.sell.orderCount === 0) return undefined;
  return {
    typeId,
    name: pickLocale(type.name, lang.value),
    price: stats.sell.best,
    change: changePercent(stats.sell.best, history),
  };
};

const load = async () => {
  const mine = ++token;
  // 常看的几个物品 + 快捷栏里的物品，按所选位置取价
  const ids = [...new Set([...TICKER_TYPE_IDS, ...quickbar.allTypeIds])];
  const loaded = await Promise.all(ids.map((id) => loadOne(id).catch(() => undefined)));
  if (mine === token) entries.value = loaded.filter((entry): entry is Entry => entry !== undefined);
};

const refresh = () => {
  if (!document.hidden) void load();
};

// 位置或快捷栏变化时重新取价（价格走门面的缓存，不会重复请求）
watch(
  () => [market.location.regionId, market.location.stationId, market.location.systemId, quickbar.allTypeIds.join(',')],
  () => void load(),
);

onMounted(() => {
  void load();
  timer = setInterval(refresh, MARKET_STATS_TTL_MS);
});
onBeforeUnmount(() => {
  clearInterval(timer);
  token++;
});

const direction = (change?: number) =>
  change === undefined || change === 0 ? 'flat' : change > 0 ? 'up' : 'down';
const changeText = (change?: number) =>
  change === undefined ? '—' : `${change > 0 ? '+' : ''}${change.toFixed(2)}%`;
// 内容复制两份无缝循环，速度按条目数定
const duration = computed(() => `${Math.max(30, entries.value.length * 6)}s`);
</script>

<template>
  <!-- 贴在市场浏览器自己的底部（右侧内容区的下沿），不是整个页面的底部 -->
  <div v-if="entries.length" class="ticker" role="marquee" :aria-label="i18n.t('marketBrowser.ticker')">
    <div class="ticker-track" :style="{ animationDuration: duration }">
      <template v-for="copy in 2" :key="copy">
        <RouterLink
          v-for="entry in entries"
          :key="`${copy}-${entry.typeId}`"
          class="ticker-item"
          :to="{ name: 'types-showinfo', params: { typeid: entry.typeId } }"
          :tabindex="copy === 1 ? 0 : -1"
          :aria-hidden="copy === 2 ? 'true' : undefined"
        >
          <span class="ticker-icon"><TypeImage :typeid="entry.typeId" /></span>
          <span class="ticker-name">{{ entry.name }}</span>
          <span class="ticker-price">{{ formatPrice(entry.price, i18n.locale.value) }} ISK</span>
          <span class="ticker-change" :class="`is-${direction(entry.change)}`">
            {{ changeText(entry.change) }}
          </span>
        </RouterLink>
      </template>
    </div>
  </div>
</template>

<style scoped>
.ticker {
  position: sticky;
  bottom: 0;
  z-index: 5;
  margin-top: var(--s5);
  height: 30px;
  overflow: hidden;
  border-top: 1px solid var(--line);
  background: var(--panel-inset, #0b1016);
}

.ticker-track {
  display: flex;
  width: max-content;
  height: 100%;
  animation: ticker-scroll linear infinite;
}

.ticker:hover .ticker-track,
.ticker:focus-within .ticker-track {
  animation-play-state: paused;
}

.ticker-item {
  display: inline-flex;
  align-items: center;
  gap: var(--s3);
  padding: 0 var(--s6);
  color: var(--text);
  font-size: var(--t-sm);
  text-decoration: none;
  text-transform: uppercase;
  white-space: nowrap;
}

.ticker-item:hover .ticker-name {
  color: var(--accent);
}

.ticker-icon {
  display: inline-block;
  width: 20px;
  height: 20px;
  overflow: hidden;
}

.ticker-icon {
  flex: none;
}

.ticker-icon :deep(.n-image),
.ticker-icon :deep(img) {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.ticker-price {
  font-variant-numeric: tabular-nums;
}

.ticker-change {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.is-up {
  color: #3fb950;
}

.is-down {
  color: #f85149;
}

.is-flat {
  color: var(--muted);
}

@keyframes ticker-scroll {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(-50%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .ticker {
    overflow-x: auto;
  }

  .ticker-track {
    animation: none;
  }
}
</style>
