<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ i18n.t('appraisal.kicker') }}</span>
      <h1>{{ i18n.t('appraisal.title') }}</h1>
    </header>

    <div class="panel-body appraisal-body">
      <p class="panel-sub">{{ i18n.t('appraisal.subtitle') }}</p>

      <n-input
        v-model:value="text"
        type="textarea"
        :rows="8"
        :placeholder="i18n.t('appraisal.placeholder')"
      />

      <div class="appraisal-actions">
        <n-button type="primary" size="small" :loading="busy" @click="estimate">
          {{ i18n.t('appraisal.estimate') }}
        </n-button>
        <n-radio-group v-model:value="mode" size="small" @update:value="onModeChange">
          <n-radio-button value="exact">{{ i18n.t('appraisal.modeExact') }}</n-radio-button>
          <n-radio-button value="quick">{{ i18n.t('appraisal.modeQuick') }}</n-radio-button>
        </n-radio-group>
        <!-- 价格设定只对精确模式有意义 -->
        <template v-if="mode === 'exact'">
          <MarketLocationPicker />
          <PriceMethodPicker />
        </template>
        <span v-if="progress" class="appraisal-progress num">
          {{ i18n.t('appraisal.progress', { done: progress.done, total: progress.total }) }}
        </span>
      </div>

      <p class="appraisal-note">
        {{ mode === 'exact' ? i18n.t('appraisal.exactNote') : i18n.t('appraisal.quickNote') }}
      </p>
      <p v-if="mode === 'exact'" class="appraisal-note">
        {{ i18n.t('market.priceMethod.note') }}
      </p>

      <n-alert v-if="capHit" type="warning" :title="i18n.t('appraisal.capWarning')" />
      <n-alert v-if="error" type="error" :title="i18n.t('types.loadFailed')">{{ error }}</n-alert>

      <template v-if="rows.length > 0">
        <div class="appraisal-totals">
          <div v-if="mode === 'exact'" class="appraisal-total">
            <span>{{ i18n.t('appraisal.totalBuy') }}</span>
            <b class="num"><PriceText :value="totalBuy" /></b>
          </div>
          <div v-if="mode === 'exact'" class="appraisal-total">
            <span>{{ i18n.t('appraisal.totalSell') }}</span>
            <b class="num"><PriceText :value="totalSell" /></b>
          </div>
          <div v-if="mode === 'quick'" class="appraisal-total">
            <span>{{ i18n.t('appraisal.totalReference') }}</span>
            <b class="num"><PriceText :value="totalReference" /></b>
          </div>
          <div class="appraisal-total">
            <span>{{ i18n.t('appraisal.totalVolume') }}</span>
            <b class="num">{{ totalVolume.toLocaleString(lang, { maximumFractionDigits: 2 }) }} m³</b>
          </div>
        </div>

        <!-- 两种模式的列不同，切换时重建表格，让默认排序重新生效 -->
        <n-data-table
          :key="mode"
          :columns="columns"
          :data="tableRows"
          :row-key="(row: AppraisalRow) => row.typeID"
          class="appraisal-table"
          size="small"
          :bordered="false"
          :single-line="false"
        />
      </template>

      <div v-if="unrecognized.length > 0" class="appraisal-unrecognized">
        <h3>{{ i18n.t('appraisal.unrecognized') }}</h3>
        <pre class="raw-block">{{ unrecognized.join('\n') }}</pre>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, h, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import {
  getMarketStatsBatch,
  getReferencePrices,
  type MarketStats,
} from '@/api/market';
import { findTypeByExactName, getType, pickLocale } from '@/api/sde';
import { parseLines } from '@/tools/appraisal/parse';
import { resolveLines } from '@/tools/appraisal/resolve';
import { takePendingAppraisal } from '@/tools/appraisal/queue';
import {
  loadAppraisalSession,
  saveAppraisalSession,
  type AppraisalMode,
} from '@/tools/appraisal/session';
import PriceText from '@/components/Price/PriceText.vue';
import TypeImage from '@/components/Type/TypeImage.vue';
import MarketLocationPicker from '@/components/Market/MarketLocationPicker.vue';
import PriceMethodPicker from '@/components/Market/PriceMethodPicker.vue';
import { sidePrice } from '@/tools/market/priceMethod';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useMarketStore } from '@/stores/MarketStore';

const MAX_ITEMS = 300;

const i18n = useI18n();
const langStore = useLanguageStore();
const marketStore = useMarketStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

interface AppraisalRow {
  typeID: number;
  name: string;
  quantity: number;
  volume: number;
  buy: number;
  sell: number;
  reference?: number;
  /** 精确模式的订单统计；切换取价方式时直接重算，不再请求 */
  stats?: MarketStats;
}

const saved = loadAppraisalSession();
const text = ref(saved.text);
let autoTimer: ReturnType<typeof setTimeout> | undefined;
const mode = ref<AppraisalMode>(saved.mode);
const busy = ref(false);
const error = ref<string>();
const progress = ref<{ done: number; total: number }>();
const rows = ref<AppraisalRow[]>([]);
const unrecognized = ref<string[]>([]);
const capHit = ref(false);

const totalBuy = computed(() => rows.value.reduce((sum, row) => sum + row.buy * row.quantity, 0));
const totalSell = computed(() => rows.value.reduce((sum, row) => sum + row.sell * row.quantity, 0));
const totalReference = computed(() =>
  rows.value.reduce((sum, row) => sum + (row.reference ?? 0) * row.quantity, 0),
);
const totalVolume = computed(() =>
  rows.value.reduce((sum, row) => sum + row.volume * row.quantity, 0),
);

const price = (value: number | undefined) => h(PriceText, { value });

const referenceValue = (row: AppraisalRow) => (row.reference ?? 0) * row.quantity;

// 精确模式由小计列的默认排序处理；快速模式按「参考价 × 数量」从高到低排，乘积本身不展示
const tableRows = computed(() =>
  mode.value === 'quick'
    ? [...rows.value].sort((a, b) => referenceValue(b) - referenceValue(a))
    : rows.value,
);

const columns = computed(() => [
  {
    title: '',
    key: 'icon',
    width: 36,
    render: (row: AppraisalRow) => h(TypeImage, { typeid: row.typeID }),
  },
  {
    title: i18n.t('appraisal.column.name'),
    key: 'name',
    sorter: (a: AppraisalRow, b: AppraisalRow) => a.name.localeCompare(b.name),
    render: (row: AppraisalRow) =>
      h(
        RouterLink,
        { to: { name: 'types-showinfo', params: { typeid: row.typeID } } },
        { default: () => row.name },
      ),
  },
  {
    title: i18n.t('appraisal.column.quantity'),
    key: 'quantity',
    align: 'right' as const,
    sorter: (a: AppraisalRow, b: AppraisalRow) => a.quantity - b.quantity,
    render: (row: AppraisalRow) => row.quantity.toLocaleString(lang.value),
  },
  ...(mode.value === 'exact'
    ? [
        {
          title: i18n.t('appraisal.column.buy'),
          key: 'buy',
          sorter: (a: AppraisalRow, b: AppraisalRow) => a.buy - b.buy,
          align: 'right' as const,
          render: (row: AppraisalRow) => price(row.buy),
        },
        {
          title: i18n.t('appraisal.column.sell'),
          key: 'sell',
          sorter: (a: AppraisalRow, b: AppraisalRow) => a.sell - b.sell,
          align: 'right' as const,
          render: (row: AppraisalRow) => price(row.sell),
        },
        {
          title: i18n.t('appraisal.column.subtotal'),
          key: 'subtotal',
          defaultSortOrder: 'descend' as const,
          sorter: (a: AppraisalRow, b: AppraisalRow) =>
            a.sell * a.quantity - b.sell * b.quantity,
          align: 'right' as const,
          render: (row: AppraisalRow) => price(row.sell * row.quantity),
        },
      ]
    : [
        {
          title: i18n.t('appraisal.column.reference'),
          key: 'reference',
          sorter: (a: AppraisalRow, b: AppraisalRow) => (a.reference ?? 0) - (b.reference ?? 0),
          align: 'right' as const,
          render: (row: AppraisalRow) =>
            row.reference === undefined ? i18n.t('appraisal.noReference') : price(row.reference),
        },
        {
          // 快速模式没有卖价，小计显示 —
          title: i18n.t('appraisal.column.subtotal'),
          key: 'subtotal',
          align: 'right' as const,
          render: () => price(undefined),
        },
      ]),
  {
    title: i18n.t('appraisal.column.volume'),
    key: 'volume',
    align: 'right' as const,
    sorter: (a: AppraisalRow, b: AppraisalRow) => a.volume * a.quantity - b.volume * b.quantity,
    render: (row: AppraisalRow) =>
      `${(row.volume * row.quantity).toLocaleString(lang.value, { maximumFractionDigits: 2 })} m³`,
  },
]);

const withMethodPrices = (row: AppraisalRow, stats: MarketStats | undefined): AppraisalRow => ({
  ...row,
  stats,
  buy: sidePrice(stats?.buy, marketStore.priceMethod),
  sell: sidePrice(stats?.sell, marketStore.priceMethod),
  reference: undefined,
});

const refreshPrices = async () => {
  if (rows.value.length === 0) {
    return;
  }

  error.value = undefined;

  try {
    if (mode.value === 'quick') {
      progress.value = undefined;
      const references = await getReferencePrices();
      rows.value = rows.value.map((row) => ({
        ...row,
        reference: references.get(row.typeID)?.averagePrice || undefined,
      }));
      return;
    }

    progress.value = { done: 0, total: rows.value.length };
    const stats = await getMarketStatsBatch(
      marketStore.location,
      rows.value.map((row) => row.typeID),
      (done, total) => {
        progress.value = { done, total };
      },
    );
    rows.value = rows.value.map((row) => withMethodPrices(row, stats.get(row.typeID)));
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    progress.value = undefined;
  }
};

const estimate = async () => {
  busy.value = true;  error.value = undefined;
  rows.value = [];
  unrecognized.value = [];
  capHit.value = false;

  try {
    const { items, unrecognized: unresolved } = await resolveLines(
      parseLines(text.value).lines,
      findTypeByExactName,
    );
    const quantities = new Map<number, number>();
    for (const item of items) {
      quantities.set(item.typeID, (quantities.get(item.typeID) ?? 0) + item.quantity);
    }

    let ids = [...quantities.keys()];
    if (ids.length > MAX_ITEMS) {
      capHit.value = true;
      ids = ids.slice(0, MAX_ITEMS);
    }

    const types = await Promise.all(ids.map((id) => getType(id)));
    rows.value = types
      .filter((type): type is NonNullable<typeof type> => Boolean(type))
      .map((type) => ({
        typeID: type.typeID,
        name: pickLocale(type.name, lang.value),
        quantity: quantities.get(type.typeID) ?? 0,
        volume: type.volume ?? 0,
        buy: 0,
        sell: 0,
      }));
    unrecognized.value = unresolved;

    await refreshPrices();
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    busy.value = false;
  }
};

const onModeChange = () => {
  void refreshPrices();
};

watch(
  () => marketStore.priceMethod,
  () => {
    // 快速模式的行没有订单统计，只重算精确模式取到过价格的行
    rows.value = rows.value.map((row) => (row.stats ? withMethodPrices(row, row.stats) : row));
  },
);

onMounted(() => {
  const pending = takePendingAppraisal();
  if (pending.length === 0) {
    if (text.value.trim()) {
      void estimate();
    }
    return;
  }
  text.value = pending.map((item) => `${item.name} x${item.quantity}`).join('\n');
  void estimate();
});

watch([text, mode], () => saveAppraisalSession({ text: text.value, mode: mode.value }));

watch(text, (value) => {
  if (autoTimer) {
    clearTimeout(autoTimer);
  }
  if (!value.trim()) {
    rows.value = [];
    unrecognized.value = [];
    return;
  }
  autoTimer = setTimeout(() => {
    void estimate();
  }, 400);
});

watch(
  () => [marketStore.mode, marketStore.hubKey, marketStore.regionId],
  () => {
    if (rows.value.length > 0) {
      void refreshPrices();
    }
  },
);
</script>

<style scoped>
.appraisal-body {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.appraisal-actions {
  display: flex;
  align-items: center;
  gap: var(--s4);
  flex-wrap: wrap;
}

/* 下拉框给固定宽度，地点设定才能与模式切换排在同一行 */
@media (min-width: 601px) {
  .appraisal-actions :deep(.market-location-select) {
    width: 260px;
  }
}

.appraisal-progress {
  font-size: var(--t-sm);
  color: var(--muted);
}

.appraisal-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}

.appraisal-totals {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--s4);
}

.appraisal-total {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  padding: var(--s4);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
  font-size: var(--t-sm);
  color: var(--muted);
}

.appraisal-total b {
  font-size: var(--t-lg);
  color: var(--text);
}

.appraisal-table :deep(.n-data-table-th),
.appraisal-table :deep(.n-data-table-td) {
  padding: 2px var(--s3);
  line-height: 20px;
  vertical-align: middle;
  white-space: nowrap;
}

.appraisal-table :deep(.n-data-table-td) {
  font-size: var(--t-sm);
}

/* 价格组件默认按基线对齐、币种缩小，紧凑行里统一字号并居中 */
.appraisal-table :deep(.price) {
  align-items: center;
}

.appraisal-table :deep(.price-cur) {
  font-size: inherit;
}

.appraisal-table :deep(.n-image),
.appraisal-table :deep(.n-image img) {
  display: block;
  width: 20px;
  height: 20px;
}

.appraisal-unrecognized h3 {
  margin: 0 0 var(--s2);
  font-size: var(--t-md);
}

@media (max-width: 600px) {
  .appraisal-actions {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
