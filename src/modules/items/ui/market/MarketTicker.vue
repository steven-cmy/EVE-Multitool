<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { getMarketHistory, getMarketStats } from '@/core/capabilities/prices';
import { marketLocationFor } from '@/core/capabilities/prices/globalMarket';
import { MARKET_STATS_TTL_MS } from '@/core/capabilities/prices';
import { getType, pickLocale } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useQuickbarStore } from '@/modules/items/store/QuickbarStore';
import { useMarketPageStore } from '@/shared/market/MarketPageStore';
import { formatPrice } from '@/shared/price/format';
import TypeImage from '@/shared/type/TypeImage.vue';
import { changePercent, tickerTypeIds } from './ticker';

/**
 * 页面底部的滚动价格条：快捷栏里钉住的物品（太少时补默认物品），显示物品名、最优卖价、较上一交易日均价的涨跌。
 * 价格走门面的 5 分钟缓存与并发限制；历史由 ESI 按 Expires 缓存。
 */
interface Entry {
  typeId: number;
  name: string;
  price: number;
  change?: number;
}

const i18n = useI18n();
const market = useMarketPageStore();
const quickbar = useQuickbarStore();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

/** 已取到价格的物品；取到一个显示一个，刷新时先留着旧价格 */
const loaded = ref(new Map<number, Entry>());
const width = ref(window.innerWidth);
const onResize = () => (width.value = window.innerWidth);
const typeIds = computed(() => tickerTypeIds(quickbar.state.pinned, width.value));
const entries = computed(() => typeIds.value.flatMap((id) => loaded.value.get(id) ?? []));
let timer: ReturnType<typeof setInterval> | undefined;
let token = 0;

const loadOne = async (typeId: number, mine: number): Promise<void> => {
  const regionId = marketLocationFor(market.location, typeId).regionId;
  const [type, stats] = await Promise.all([getType(typeId), getMarketStats(market.location, typeId)]);
  if (mine !== token) return;
  if (!type || !stats || stats.sell.orderCount === 0) {
    loaded.value.delete(typeId);
    return;
  }
  const price = stats.sell.best;
  const name = pickLocale(type.name, lang.value);
  loaded.value.set(typeId, { typeId, name, price, change: loaded.value.get(typeId)?.change });
  // 涨跌要等历史，不耽误先显示价格
  const history = await getMarketHistory(regionId, typeId).catch(() => []);
  if (mine === token) loaded.value.set(typeId, { typeId, name, price, change: changePercent(price, history) });
};

const load = () => {
  const mine = ++token;
  for (const id of typeIds.value) void loadOne(id, mine).catch(() => undefined);
};

const refresh = () => {
  if (!document.hidden) load();
};

// 换地点：旧地点的价格不能留着
watch(
  () => market.locationKey,
  () => {
    loaded.value.clear();
    load();
  },
);
// 快捷栏或语言变化：只补取，价格走门面的缓存，不会重复请求
watch(() => [typeIds.value.join(','), lang.value], load);

onMounted(() => {
  window.addEventListener('resize', onResize);
  load();
  timer = setInterval(refresh, MARKET_STATS_TTL_MS);
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize);
  clearInterval(timer);
  token++;
});

const direction = (change?: number) =>
  change === undefined || change === 0 ? 'flat' : change > 0 ? 'up' : 'down';
const changeText = (change?: number) =>
  change === undefined ? '—' : `${change > 0 ? '+' : ''}${change.toFixed(2)}%`;
// 内容复制两份无缝循环，速度按条目数定；每份至少和价格条一样宽，同一物品不会同时出现两次
const duration = computed(() => `${Math.max(30, entries.value.length * 6)}s`);
</script>

<template>
  <!-- 市场浏览器外壳（ItemBrowserLayout）的最后一行，横跨左树和右侧内容 -->
  <div v-if="entries.length" class="ticker" role="marquee" :aria-label="i18n.t('marketBrowser.ticker')">
    <div class="ticker-track" :style="{ animationDuration: duration }">
      <div v-for="copy in 2" :key="copy" class="ticker-group">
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
      </div>
    </div>
  </div>
</template>

<style scoped>
.ticker {
  container-type: inline-size;
  min-width: 0;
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

.ticker-group {
  display: flex;
  flex: none;
  justify-content: space-around;
  min-width: 100cqw;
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

  /* 不滚动时不需要第二份 */
  .ticker-group + .ticker-group {
    display: none;
  }
}
</style>
