<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRoute, useRouter, type RouteLocationRaw } from 'vue-router';
import { getMarketStats, getUniverseOrders, type MarketStats } from '@/core/capabilities/prices';
import { isGlobalMarketType } from '@/core/capabilities/prices/globalMarket';
import { getVariantIds } from '@/core/sde/fittingIndex';
import { getType, getTypeDogma, pickLocale, pickText, type SdeType } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useMarketPageStore } from '@/shared/market/MarketPageStore';
import PriceText from '@/shared/price/PriceText.vue';
import { formatQuantity } from '@/shared/price/format';
import CrumbIcon from '@/shared/type/CrumbIcon.vue';
import TypeIdTag from '@/shared/type/TypeIdTag.vue';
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

/** 停留这么久才取描述、价格等数据：虚拟列表里快速滚过的行不发请求 */
const LOAD_DELAY_MS = 150;

/** `name`：调用方已经知道的物品名，物品记录取到之前先显示它 */
const props = defineProps<{ typeId?: number; name?: string; group?: GroupEntry }>();
const emit = defineEmits<{ select: [typeId: number, tab: 'description' | 'compare' | 'market'] }>();

const i18n = useI18n();
const route = useRoute();
const router = useRouter();
const langStore = useLanguageStore();
const market = useMarketPageStore();
const lang = computed(() => langStore.getNameLang());
/** 数字格式和说明文字跟随界面语言 */
const uiLang = computed(() => langStore.getShortLocale() ?? 'en');

const type = ref<SdeType>();
const stats = ref<MarketStats>();
/** 详情里有“对比”标签才可点：有属性并且同族变体不止自己 */
const canCompare = ref(false);
/** 全宇宙范围的最优卖价 */
const universe = ref<{ best: number; units: number }>();
const priceFailed = ref(false);
const priceLoading = ref(true);

const title = computed(() =>
  props.group
    ? props.group.name
    : (type.value && pickLocale(type.value.name, lang.value)) || props.name || '',
);
const description = computed(() => {
  if (props.group) return props.group.description?.trim() ?? '';
  return type.value?.description
    ? pickText(type.value.description, uiLang.value)
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .trim()
    : '';
});
const best = computed(() => {
  if (universe.value) return universe.value.best;
  return stats.value && stats.value.sell.orderCount > 0 ? stats.value.sell.best : undefined;
});
const units = computed(() => universe.value?.units ?? stats.value?.sell.volume ?? 0);

/** 物品名称和图标的真实地址：当前页的详情（描述）；点击时由父级切换，不整页跳转 */
const detailHref = computed(() =>
  props.typeId === undefined
    ? undefined
    : router.resolve({ query: { ...route.query, type: String(props.typeId), tab: undefined } }).href,
);

/** 最优价：打开该物品的市场标签，范围切到“星系”（交易中心）这一档 */
const openMarketBySystem = () => {
  if (props.typeId === undefined) return;
  if (market.mode !== 'hub') market.setMode('hub');
  emit('select', props.typeId, 'market');
};

let token = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const load = async (id: number, mine: number) => {
  try {
    if (type.value?.typeID !== id) {
      const record = await getType(id);
      if (mine !== token) return;
      type.value = record;
    }
    void Promise.all([getTypeDogma(id), getVariantIds(id)])
      .then(([dogma, variants]) => {
        if (mine === token) canCompare.value = (dogma?.dogmaAttributes.length ?? 0) > 0 && variants.length > 1;
      })
      .catch(() => {
        if (mine === token) canCompare.value = false;
      });
    if (market.mode === 'universe' && !isGlobalMarketType(id)) {
      // 全宇宙：合并已采集星域的卖单，取最低价（合同行不算）
      const { orders } = await getUniverseOrders(id);
      const sells = orders.filter((order) => !order.is_buy_order && !order.contract);
      if (mine === token && sells.length > 0) {
        universe.value = {
          best: Math.min(...sells.map((order) => order.price)),
          units: sells.reduce((sum, order) => sum + order.volume_remain, 0),
        };
      }
    } else {
      const result = await getMarketStats(market.location, id);
      if (mine === token) stats.value = result;
    }
  } catch {
    if (mine === token) priceFailed.value = true;
  } finally {
    if (mine === token) priceLoading.value = false;
  }
};
const schedule = () => {
  clearTimeout(timer);
  const id = props.typeId;
  const mine = ++token;
  if (id === undefined) return;
  if (type.value?.typeID !== id) type.value = undefined;
  priceLoading.value = true;
  priceFailed.value = false;
  stats.value = undefined;
  universe.value = undefined;
  timer = setTimeout(() => void load(id, mine), LOAD_DELAY_MS);
};
onBeforeUnmount(() => {
  clearTimeout(timer);
  token++;
});
watch(
  () =>
    [
      props.typeId,
      market.locationKey,
    ] as const,
  schedule,
  { immediate: true },
);
</script>

<template>
  <!-- 分组：整行就是链接；物品：普通卡片加三个按钮 -->
  <component :is="group ? RouterLink : 'article'" class="group-item" :class="{ 'is-link': group }" :to="group?.to">
    <header class="group-item-head">
      <a
        v-if="typeId !== undefined"
        class="group-item-icon"
        :href="detailHref"
        tabindex="-1"
        aria-hidden="true"
        @click.prevent="emit('select', typeId, 'description')"
      >
        <TypeImage :typeid="typeId" />
      </a>
      <CrumbIcon
        v-else-if="group"
        class="group-item-icon"
        :icon-id="group.iconId"
        :icon-type-id="group.iconTypeId"
        :size="48"
      />
      <h3 class="group-item-name">
        <a
          v-if="typeId !== undefined"
          class="group-item-name-link"
          :href="detailHref"
          @click.prevent="emit('select', typeId, 'description')"
          >{{ title }}<TypeIdTag v-if="type" :type-id="type.typeID" :published="type.published === true" /></a
        >
        <template v-else>{{ title }}</template>
      </h3>
    </header>
    <div class="group-item-body">
      <p v-if="description" class="group-item-desc">{{ description }}</p>
      <p v-if="typeId !== undefined" class="group-item-price">
        <span class="group-item-label">{{ i18n.t('marketBrowser.bestPrice') }}</span>
        <n-skeleton v-if="priceLoading" text style="width: 8rem" />
        <span v-else-if="priceFailed" class="group-item-muted">{{ i18n.t('marketBrowser.priceFailed') }}</span>
        <a
          v-else-if="best !== undefined"
          class="group-item-price-link"
          href="#"
          :title="i18n.t('marketBrowser.openMarket')"
          @click.prevent="openMarketBySystem"
        >
          <PriceText :value="best" inline />
        </a>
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
          <button
            type="button"
            class="group-btn"
            :disabled="!canCompare"
            @click="emit('select', typeId, 'compare')"
          >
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

.group-item-name-link,
.group-item-price-link {
  color: inherit;
  text-decoration: none;
}

.group-item-name-link:hover,
.group-item-name-link:focus-visible,
.group-item-price-link:hover,
.group-item-price-link:focus-visible {
  color: var(--accent);
  text-decoration: underline;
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

.group-btn:disabled {
  border-color: var(--line-soft);
  color: var(--dim);
  cursor: not-allowed;
}

.group-btn-primary {
  border-color: var(--accent-dim);
  background: var(--accent-soft, transparent);
}
</style>
