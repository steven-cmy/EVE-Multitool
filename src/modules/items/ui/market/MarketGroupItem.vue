<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { getMarketStats, type MarketStats } from '@/core/capabilities/prices';
import { getType, pickLocale, type SdeType } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useMarketStore } from '@/shared/market/MarketStore';
import PriceText from '@/shared/price/PriceText.vue';
import { formatQuantity } from '@/shared/price/format';
import TypeImage from '@/shared/type/TypeImage.vue';

/** 分组列表的一项：图标、名称、完整描述、所选地点的最优卖价与可用数量，以及三个按钮 */
const props = defineProps<{ typeId: number }>();
const emit = defineEmits<{ select: [typeId: number] }>();

const i18n = useI18n();
const langStore = useLanguageStore();
const market = useMarketStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const type = ref<SdeType>();
const stats = ref<MarketStats>();
const priceFailed = ref(false);
const priceLoading = ref(true);

const name = computed(() => (type.value ? pickLocale(type.value.name, lang.value) : ''));
const description = computed(() =>
  type.value?.description
    ? pickLocale(type.value.description, lang.value)
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .trim()
    : '',
);
const best = computed(() => (stats.value && stats.value.sell.orderCount > 0 ? stats.value.sell.best : undefined));
const units = computed(() => stats.value?.sell.volume ?? 0);

let token = 0;
const load = async () => {
  const mine = ++token;
  priceLoading.value = true;
  priceFailed.value = false;
  stats.value = undefined;
  try {
    type.value = await getType(props.typeId);
    const result = await getMarketStats(market.location, props.typeId);
    if (mine === token) stats.value = result;
  } catch {
    if (mine === token) priceFailed.value = true;
  } finally {
    if (mine === token) priceLoading.value = false;
  }
};
watch(
  () => [props.typeId, market.location.regionId, market.location.stationId] as const,
  load,
  { immediate: true },
);
</script>

<template>
  <article class="group-item">
    <header class="group-item-head">
      <span class="group-item-icon" aria-hidden="true"><TypeImage :typeid="typeId" /></span>
      <h3 class="group-item-name">{{ name }}</h3>
    </header>
    <div class="group-item-body">
      <p v-if="description" class="group-item-desc">{{ description }}</p>
      <p class="group-item-price">
        <span class="group-item-label">{{ i18n.t('marketBrowser.bestPrice') }}</span>
        <n-skeleton v-if="priceLoading" text style="width: 8rem" />
        <span v-else-if="priceFailed" class="group-item-muted">{{ i18n.t('marketBrowser.priceFailed') }}</span>
        <PriceText v-else-if="best !== undefined" :value="best" inline />
        <span v-else class="group-item-muted">{{ i18n.t('marketBrowser.noSellOrders') }}</span>
        <span v-if="best !== undefined" class="group-item-muted">
          {{ i18n.t('marketBrowser.units', { count: formatQuantity(units, i18n.locale.value) }) }}
        </span>
      </p>
      <div class="group-item-actions">
        <button type="button" class="group-btn" @click="emit('select', typeId)">
          {{ i18n.t('marketBrowser.viewDetails') }}
        </button>
        <RouterLink class="group-btn" :to="{ name: 'types-showinfo', params: { typeid: typeId } }">
          {{ i18n.t('marketBrowser.compare') }}
        </RouterLink>
        <button type="button" class="group-btn group-btn-primary" @click="emit('select', typeId)">
          {{ i18n.t('marketBrowser.buy') }}
        </button>
      </div>
    </div>
  </article>
</template>

<style scoped>
/* 和游戏里一致：图标在左上角、名称在图标右侧，描述、价格和按钮占满整行放在下面 */
.group-item {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s5);
  border-bottom: 1px solid var(--line-soft);
}

.group-item-head {
  display: flex;
  align-items: flex-start;
  gap: var(--s5);
}

.group-item-icon {
  flex: none;
  width: 48px;
  height: 48px;
  overflow: hidden;
}

/* 图标按原比例放进固定方框，不被 flex 压扁 */
.group-item-icon :deep(.n-image),
.group-item-icon :deep(img) {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.group-item-body {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  min-width: 0;
}

.group-item-name {
  margin: 0;
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: var(--t-md);
  font-weight: 600;
}

.group-item-desc {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-sm);
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.group-item-price {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--s2) var(--s4);
  margin: 0;
}

.group-item-label,
.group-item-muted {
  color: var(--muted);
  font-size: var(--t-sm);
}

.group-item-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
}

.group-btn {
  padding: var(--s2) var(--s5);
  border: 1px solid var(--line);
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--t-sm);
  text-decoration: none;
  cursor: pointer;
}

.group-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.group-btn-primary {
  border-color: var(--accent-dim);
  background: var(--accent-soft, transparent);
}
</style>
