<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import { getMarketStats, type MarketStats } from '@/core/capabilities/prices';
import { getType, pickLocale, type SdeType } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useMarketStore } from '@/shared/market/MarketStore';
import PriceText from '@/shared/price/PriceText.vue';
import { formatQuantity } from '@/shared/price/format';
import CrumbIcon from '@/shared/type/CrumbIcon.vue';
import TypeImage from '@/shared/type/TypeImage.vue';

/**
 * 列表里的一项，物品和分组共用同一个样式：图标在左上角、名称在图标右侧，描述占满整行。
 * 物品：所选地点的最优卖价与可用数量，以及三个按钮（详情 / 对比 / 市场）；
 * 分组：一个“打开分组”按钮（分组本身没有价格）。
 */
export interface GroupEntry {
  to: RouteLocationRaw;
  name: string;
  description?: string;
  iconId?: number;
  iconTypeId?: number;
}

const props = defineProps<{ typeId?: number; group?: GroupEntry }>();
const emit = defineEmits<{ select: [typeId: number, tab: 'description' | 'compare' | 'market'] }>();

const i18n = useI18n();
const langStore = useLanguageStore();
const market = useMarketStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const type = ref<SdeType>();
const stats = ref<MarketStats>();
const priceFailed = ref(false);
const priceLoading = ref(false);

const name = computed(() =>
  props.group ? props.group.name : type.value ? pickLocale(type.value.name, lang.value) : '',
);
const description = computed(() => {
  if (props.group) return props.group.description?.trim() ?? '';
  return type.value?.description
    ? pickLocale(type.value.description, lang.value)
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .trim()
    : '';
});
const best = computed(() => (stats.value && stats.value.sell.orderCount > 0 ? stats.value.sell.best : undefined));
const units = computed(() => stats.value?.sell.volume ?? 0);

let token = 0;
const load = async () => {
  const id = props.typeId;
  if (id === undefined) return;
  const mine = ++token;
  priceLoading.value = true;
  priceFailed.value = false;
  stats.value = undefined;
  try {
    type.value = await getType(id);
    const result = await getMarketStats(market.location, id);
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
  <!-- 分组：整行就是链接；物品：普通卡片加三个按钮 -->
  <component :is="group ? RouterLink : 'article'" class="group-item" :class="{ 'is-link': group }" :to="group?.to">
    <header class="group-item-head">
      <span v-if="typeId !== undefined" class="group-item-icon" aria-hidden="true">
        <TypeImage :typeid="typeId" />
      </span>
      <CrumbIcon
        v-else-if="group"
        class="group-item-icon"
        :icon-id="group.iconId"
        :icon-type-id="group.iconTypeId"
        :size="48"
      />
      <h3 class="group-item-name">{{ name }}</h3>
    </header>
    <div class="group-item-body">
      <p v-if="description" class="group-item-desc">{{ description }}</p>
      <p v-if="typeId !== undefined" class="group-item-price">
        <span class="group-item-label">{{ i18n.t('marketBrowser.bestPrice') }}</span>
        <n-skeleton v-if="priceLoading" text style="width: 8rem" />
        <span v-else-if="priceFailed" class="group-item-muted">{{ i18n.t('marketBrowser.priceFailed') }}</span>
        <PriceText v-else-if="best !== undefined" :value="best" inline />
        <span v-else class="group-item-muted">{{ i18n.t('marketBrowser.noSellOrders') }}</span>
        <span v-if="best !== undefined" class="group-item-muted">
          {{ i18n.t('marketBrowser.units', { count: formatQuantity(units, i18n.locale.value) }) }}
        </span>
      </p>
      <div v-if="typeId !== undefined" class="group-item-actions">
        <template v-if="typeId !== undefined">
          <button type="button" class="group-btn" @click="emit('select', typeId, 'description')">
            {{ i18n.t('marketBrowser.viewDetails') }}
          </button>
          <button type="button" class="group-btn" @click="emit('select', typeId, 'compare')">
            {{ i18n.t('marketBrowser.compare') }}
          </button>
          <button type="button" class="group-btn group-btn-primary" @click="emit('select', typeId, 'market')">
            {{ i18n.t('marketBrowser.market') }}
          </button>
        </template>
      </div>
    </div>
  </component>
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

.group-item.is-link {
  color: inherit;
  text-decoration: none;
}

.group-item.is-link:hover,
.group-item.is-link:focus-visible {
  background: var(--row-hover);
}

.group-item.is-link:hover .group-item-name {
  color: var(--accent);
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
