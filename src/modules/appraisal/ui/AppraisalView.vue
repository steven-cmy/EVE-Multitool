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
        @keydown="onInputKeydown"
      />

      <div class="appraisal-actions">
        <n-button type="primary" size="small" :loading="busy" @click="estimate()">
          {{ i18n.t('appraisal.estimate') }}
        </n-button>
        <span class="appraisal-progress">{{ i18n.t('appraisal.shortcutHint') }}</span>
        <n-radio-group v-model:value="mode" size="small" @update:value="onModeChange">
          <n-radio-button value="exact">{{ i18n.t('appraisal.modeExact') }}</n-radio-button>
          <n-radio-button value="quick">{{ i18n.t('appraisal.modeQuick') }}</n-radio-button>
        </n-radio-group>
        <!-- 价格设定只对精确模式有意义 -->
        <template v-if="mode === 'exact'">
          <MarketLocationPicker />
          <n-radio-group
            v-model:value="pricing"
            size="small"
            class="appraisal-pricing"
            :aria-label="i18n.t('appraisal.pricingLabel')"
          >
            <n-radio-button v-for="item in APPRAISAL_PRICINGS" :key="item" :value="item">
              {{ pricingText(item) }}
            </n-radio-button>
          </n-radio-group>
        </template>
        <n-radio-group
          v-if="hasSections"
          v-model:value="scope"
          size="small"
          :aria-label="i18n.t('appraisal.scopeLabel')"
        >
          <n-radio-button value="all">{{ i18n.t('appraisal.scopeAll') }}</n-radio-button>
          <n-radio-button value="dropped">{{ i18n.t('appraisal.scopeDropped') }}</n-radio-button>
          <n-radio-button value="destroyed">{{
            i18n.t('appraisal.scopeDestroyed')
          }}</n-radio-button>
        </n-radio-group>
        <span v-if="progress" class="appraisal-progress num">
          {{ i18n.t('appraisal.progress', { done: progress.done, total: progress.total }) }}
        </span>
        <span v-if="walkFallback" class="appraisal-progress appraisal-fallback">
          {{ i18n.t('appraisal.walkFallback') }}
        </span>
        <n-button v-if="walkFallback && pricingActive" size="tiny" @click="cancelPricing">
          {{ i18n.t('appraisal.cancel') }}
        </n-button>
      </div>

      <p class="appraisal-note">
        {{ mode === 'exact' ? i18n.t('appraisal.exactNote') : i18n.t('appraisal.quickNote') }}
      </p>
      <p v-if="mode === 'exact'" class="appraisal-note">
        {{ pricing === 'walk' ? i18n.t('appraisal.walkNote') : i18n.t('market.priceMethod.note') }}
      </p>
      <p v-if="mode === 'exact'" class="appraisal-note">
        {{ i18n.t('appraisal.regionalNote') }}
      </p>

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
          <!-- 准确价格的合计不变；这一格是加上 BPC 估价区间之后的范围，只在有估价时出现 -->
          <div v-if="hasEstimated" class="appraisal-total appraisal-range">
            <span>{{ i18n.t('appraisal.totalRange') }}</span>
            <template v-if="mode === 'exact'">
              <b class="num">
                {{ i18n.t('appraisal.rangeSell') }}
                <PriceText :value="totalSell + sumLow" /> –
                <PriceText :value="totalSell + sumHigh" />
              </b>
              <b class="num">
                {{ i18n.t('appraisal.rangeBuy') }}
                <PriceText :value="totalBuy + sumLow" /> – <PriceText :value="totalBuy + sumHigh" />
              </b>
            </template>
            <b v-else class="num">
              {{ i18n.t('appraisal.rangeReference') }}
              <PriceText :value="totalReference + sumLow" /> –
              <PriceText :value="totalReference + sumHigh" />
            </b>
          </div>
          <div class="appraisal-total">
            <span>{{ i18n.t('appraisal.totalVolume') }}</span>
            <b class="num"
              >{{ totalVolume.toLocaleString(lang, { maximumFractionDigits: 2 }) }} m³</b
            >
          </div>
        </div>

        <p v-if="shortCount > 0" class="appraisal-note appraisal-short">
          {{ i18n.t('appraisal.shortSummary', { n: shortCount }) }}
        </p>

        <!-- 蓝图版本：粘贴文本里没写明是副本还是原版时默认按副本；可以逐个或整体切换 -->
        <div v-if="blueprintRows.length > 0" class="appraisal-form-all">
          <span>{{ i18n.t('appraisal.formAll') }}</span>
          <n-radio-group :value="allForm" size="small" @update:value="setAllForms">
            <n-radio-button value="bpc">{{ i18n.t('appraisal.form.bpc') }}</n-radio-button>
            <n-radio-button value="bpo">{{ i18n.t('appraisal.form.bpo') }}</n-radio-button>
          </n-radio-group>
        </div>

        <p v-if="hasContractOnly" class="appraisal-note">{{ i18n.t('appraisal.estimateNote') }}</p>
        <p v-if="hasSections && hasUnknownSection" class="appraisal-note">
          {{ i18n.t('appraisal.unknownSectionNote') }}
        </p>

        <!-- 两种模式的列不同，切换时重建表格，让默认排序重新生效 -->
        <n-data-table
          :key="mode"
          :columns="columns"
          :data="rows"
          :row-key="(row: AppraisalRow) => row.key"
          class="appraisal-table"
          size="small"
          :bordered="false"
          :single-line="false"
          virtual-scroll
          :max-height="600"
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
import { computed, h, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { NRadioButton, NRadioGroup } from 'naive-ui';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import {
  getMarketOrders,
  getMarketStatsBatch,
  getMarketWalkBatch,
  getReferencePrices,
  type MarketLocation,
  type MarketStats,
  type RegionalAverage,
  type WalkQuote,
} from '@/core/capabilities/prices';
import { isGlobalMarketType, marketLocationFor } from '@/core/capabilities/prices/globalMarket';
import {
  findTypeByExactName,
  getSearchRowMap,
  getType,
  loadAbyssalBases,
  pickLocale,
  searchRowName,
  type SdeBlueprint,
  type SdeSearchRow,
} from '@/core/sde';
import { getBlueprintTable } from '@/core/sde/industry';
import { parseLines } from '@/modules/appraisal/domain/parse';
import { resolveLines } from '@/modules/appraisal/domain/resolve';
import {
  estimateBpc,
  hasOriginal,
  isSpecialMetaGroup,
  type BpcBasis,
} from '@/modules/appraisal/domain/estimate';
import { takePendingAppraisal } from '@/shared/appraisalQueue';
import {
  loadAppraisalSession,
  saveAppraisalSession,
  type AppraisalMode,
} from '@/modules/appraisal/domain/session';
import PriceText from '@/shared/price/PriceText.vue';
import { formatPrice, formatQuantity } from '@/shared/price/format';
import TypeImage from '@/shared/type/TypeImage.vue';
import MarketLocationPicker from '@/shared/market/MarketLocationPicker.vue';
import { buildBook, type OrderBook } from '@/modules/market';
import { stationScope } from '@/modules/market';
import { sidePrice, type PriceMethod } from '@/shared/market/priceMethod';
import {
  APPRAISAL_PRICINGS,
  readAppraisalPricing,
  walkOrders,
  writeAppraisalPricing,
  type AppraisalPricing,
  type WalkFill,
} from '@/modules/appraisal/domain/pricing';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useMarketStore } from '@/shared/market/MarketStore';

const i18n = useI18n();
const langStore = useLanguageStore();
const marketStore = useMarketStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

type RowKind = 'market' | 'bpc' | 'abyssal' | 'removed';

interface AppraisalRow {
  /** typeID；蓝图副本按流程数分行：`typeID:bpc:流程数` */
  key: string;
  /** removed = 未发布（已从游戏移除）的物品，一律不估价；bpc / abyssal 只在合同里流通，没有市场价，单价按 estimate.ts 估算 */
  kind: RowKind;
  bpcRuns?: number;
  /** BPC 下限的路径：T1 按拷贝、T2 按发明、势力等特殊蓝图下限 0 */
  bpcBasis?: BpcBasis;
  /** BPC 估价区间（每份）：下限 = 重置成本，上限 = 剩余价值；不进准确价格的合计 */
  estimateLow?: number;
  estimateHigh?: number;
  /** 按成品造一遍是亏的 */
  lossMaking?: boolean;
  bpcMe?: number;
  /** 物品自己的元组别，判断势力 / 剧情等特殊蓝图用 */
  metaGroupID?: number;
  published?: boolean;
  /** 是蓝图；form 是当前按副本还是原版估价，formKnown 表示粘贴文本里明确写了 */
  blueprint?: boolean;
  form?: 'bpc' | 'bpo';
  formKnown?: boolean;
  /** 这张蓝图有原版（T1）；没有原版的只能是副本，不显示切换 */
  canToggle?: boolean;
  typeID: number;
  name: string;
  quantity: number;
  volume: number;
  buy: number;
  sell: number;
  reference?: number;
  /** 成交模式的结果；此时 buy / sell 是能成交部分的均价 */
  buyFill?: WalkFill;
  sellFill?: WalkFill;
  /** 精确模式的价格已取回 */
  priced?: boolean;
  /** 星域均价（最近一个完整交易日）；没有数据或走直连回退时为 null / undefined */
  regionalAverage?: RegionalAverage | null;
}

const saved = loadAppraisalSession();
const text = ref(saved.text);
/** 上一次点估价时的文本；改了输入框但还没点估价时，结果仍对应它 */
const submitted = ref(saved.submitted);
const pricing = ref<AppraisalPricing>(readAppraisalPricing());
/** 后发起的估价 / 取价覆盖先发起的 */
let estimateRun = 0;
let priceRun = 0;
const mode = ref<AppraisalMode>(saved.mode);
const busy = ref(false);
const error = ref<string>();
const progress = ref<{ done: number; total: number }>();
const rows = ref<AppraisalRow[]>([]);
const unrecognized = ref<string[]>([]);
const walkFallback = ref(false);
const pricingActive = ref(false);
let pricingCancelled = false;
const scope = ref<'all' | 'dropped' | 'destroyed'>('all');
const hasSections = ref(false);
const hasUnknownSection = ref(false);

/** 合同专属物品（BPC / 深渊装备）没有市场价：准确价格的列与合计里不含它们 */
const isEstimated = (row: AppraisalRow): boolean => row.kind !== 'market';

const marketRows = computed(() => rows.value.filter((row) => !isEstimated(row)));
const hasContractOnly = computed(() => rows.value.some(isEstimated));
const estimatedRows = computed(() =>
  rows.value.filter((row) => isEstimated(row) && (row.estimateHigh ?? 0) > 0),
);
const blueprintRows = computed(() =>
  rows.value.filter((row) => row.canToggle && row.kind !== 'removed'),
);
const allForm = computed(() => {
  const forms = new Set(blueprintRows.value.map((row) => row.form));
  return forms.size === 1 ? [...forms][0] : null;
});
const hasEstimated = computed(() => estimatedRows.value.length > 0);
/** 估价区间的上下限总和（深渊装备不估价，不在里面） */
const sumLow = computed(() =>
  estimatedRows.value.reduce((sum, row) => sum + (row.estimateLow ?? 0) * row.quantity, 0),
);
const sumHigh = computed(() =>
  estimatedRows.value.reduce((sum, row) => sum + (row.estimateHigh ?? 0) * row.quantity, 0),
);
/** 成交模式只算能成交的部分，其余按单价 × 数量 */
const buyValue = (row: AppraisalRow): number => row.buyFill?.total ?? row.buy * row.quantity;
const sellValue = (row: AppraisalRow): number => row.sellFill?.total ?? row.sell * row.quantity;
const isShort = (row: AppraisalRow): boolean =>
  mode.value === 'exact' &&
  row.kind === 'market' &&
  Boolean(row.buyFill?.short || row.sellFill?.short);
const shortCount = computed(() => rows.value.filter(isShort).length);
const totalBuy = computed(() => marketRows.value.reduce((sum, row) => sum + buyValue(row), 0));
const totalSell = computed(() => marketRows.value.reduce((sum, row) => sum + sellValue(row), 0));
const totalReference = computed(() =>
  marketRows.value.reduce((sum, row) => sum + referenceValue(row), 0),
);
const totalVolume = computed(() =>
  rows.value.reduce((sum, row) => sum + row.volume * row.quantity, 0),
);

const price = (value: number | undefined) => h(PriceText, { value });

/** 精确模式下取回价格后买卖单都没有：价格显示 0 不代表物品不值钱 */
const noOrders = (row: AppraisalRow): boolean =>
  mode.value === 'exact' &&
  row.kind === 'market' &&
  row.priced === true &&
  row.buy === 0 &&
  row.sell === 0;

const bpcTagText = (row: AppraisalRow): string =>
  i18n.t(`appraisal.bpcTag.${row.bpcBasis ?? 'none'}`, { n: row.bpcRuns ?? 1 });

const tag = (text: string) => h('span', { class: 'appraisal-tag' }, text);

// 买单、卖单、参考价列是单价，小计列是单价 × 数量
const referenceValue = (row: AppraisalRow) => (row.reference ?? 0) * row.quantity;

const pricingText = (item: AppraisalPricing): string =>
  item === 'walk' ? i18n.t('appraisal.pricing.walk') : i18n.t(`market.priceMethod.${item}`);

const shortText = (side: 'buy' | 'sell', row: AppraisalRow): string | undefined => {
  const fill = side === 'buy' ? row.buyFill : row.sellFill;
  if (!isShort(row) || !fill?.short) {
    return undefined;
  }
  return i18n.t(side === 'buy' ? 'appraisal.shortBuy' : 'appraisal.shortSell', {
    filled: fill.filled.toLocaleString(lang.value),
    quantity: row.quantity.toLocaleString(lang.value),
  });
};

const shortTitle = (row: AppraisalRow): string =>
  [shortText('sell', row), shortText('buy', row)].filter(Boolean).join('\n');

/** 星域均价小箭头：高于均价绿色 ▲、低于红色 ▼、相等或没有均价不显示 */
const regionalArrow = (row: AppraisalRow, value: number) => {
  const regional = row.regionalAverage;
  if (!regional || !(regional.average > 0) || !(value > 0)) {
    return undefined;
  }
  const diff = ((value - regional.average) / regional.average) * 100;
  if (Math.abs(diff) < 1e-9) {
    return undefined;
  }
  const higher = diff > 0;
  const percent = Math.abs(diff).toLocaleString(lang.value, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const title = i18n.t(higher ? 'appraisal.avgHigher' : 'appraisal.avgLower', {
    percent,
    average: formatPrice(regional.average, lang.value),
    date: regional.date,
    volume: formatQuantity(regional.volume, lang.value),
  });
  return h(
    'span',
    {
      class: ['appraisal-regional', higher ? 'appraisal-regional-up' : 'appraisal-regional-down'],
      title,
    },
    higher ? '▲' : '▼',
  );
};

/** 价格单元格：这一侧挂单不够时标红，悬停说明实际计入多少；单价列附带星域均价箭头 */
const sideCell = (side: 'buy' | 'sell', row: AppraisalRow, value: number, showRegional = false) => {
  if (isEstimated(row)) {
    return '—';
  }
  const title = shortText(side, row);
  const arrow = showRegional ? regionalArrow(row, value) : undefined;
  const content = arrow ? [price(value), arrow] : [price(value)];
  if (title) {
    return h('div', { class: 'appraisal-short', title }, content);
  }
  return content.length > 1 ? h('span', { class: 'appraisal-price-cell' }, content) : price(value);
};

const allColumns = computed(() => [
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
    render: (row: AppraisalRow) => [
      h(
        RouterLink,
        {
          to: { name: 'types-showinfo', params: { typeid: row.typeID } },
          class: isShort(row) ? 'appraisal-short' : undefined,
        },
        { default: () => row.name },
      ),
      isShort(row)
        ? h(
            'span',
            { class: 'appraisal-tag appraisal-short', title: shortTitle(row) },
            i18n.t('appraisal.shortTag'),
          )
        : undefined,
      row.kind === 'bpc' ? tag(bpcTagText(row)) : undefined,
      row.kind === 'abyssal' ? tag(i18n.t('appraisal.abyssalTag')) : undefined,
      row.kind === 'removed' ? tag(i18n.t('appraisal.removedTag')) : undefined,
      row.lossMaking ? tag(i18n.t('appraisal.bpcLoss')) : undefined,
      row.canToggle && row.kind !== 'removed' && !row.formKnown
        ? tag(i18n.t('appraisal.formAssumed'))
        : undefined,
      row.canToggle && row.kind !== 'removed'
        ? h(
            NRadioGroup,
            {
              value: row.form,
              size: 'small',
              class: 'appraisal-form',
              onUpdateValue: (value: 'bpc' | 'bpo') => setForm(row.key, value),
            },
            () => [
              h(NRadioButton, { value: 'bpc' }, () => i18n.t('appraisal.form.bpc')),
              h(NRadioButton, { value: 'bpo' }, () => i18n.t('appraisal.form.bpo')),
            ],
          )
        : undefined,
      noOrders(row) ? tag(i18n.t('appraisal.noMarket')) : undefined,
    ],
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
          title: i18n.t(`appraisal.column.${pricing.value === 'walk' ? 'buyAverage' : 'buy'}`),
          key: 'buy',
          sorter: (a: AppraisalRow, b: AppraisalRow) => a.buy - b.buy,
          align: 'right' as const,
          render: (row: AppraisalRow) => sideCell('buy', row, row.buy, true),
        },
        {
          title: i18n.t(`appraisal.column.${pricing.value === 'walk' ? 'sellAverage' : 'sell'}`),
          key: 'sell',
          sorter: (a: AppraisalRow, b: AppraisalRow) => a.sell - b.sell,
          align: 'right' as const,
          render: (row: AppraisalRow) => sideCell('sell', row, row.sell, true),
        },
        {
          title: i18n.t('appraisal.column.buySubtotal'),
          key: 'buySubtotal',
          sorter: (a: AppraisalRow, b: AppraisalRow) => buyValue(a) - buyValue(b),
          align: 'right' as const,
          render: (row: AppraisalRow) => sideCell('buy', row, buyValue(row)),
        },
        {
          title: i18n.t('appraisal.column.sellSubtotal'),
          key: 'sellSubtotal',
          defaultSortOrder: 'descend' as const,
          sorter: (a: AppraisalRow, b: AppraisalRow) => sellValue(a) - sellValue(b),
          align: 'right' as const,
          render: (row: AppraisalRow) => sideCell('sell', row, sellValue(row)),
        },
      ]
    : [
        {
          title: i18n.t('appraisal.column.reference'),
          key: 'reference',
          sorter: (a: AppraisalRow, b: AppraisalRow) => (a.reference ?? 0) - (b.reference ?? 0),
          align: 'right' as const,
          render: (row: AppraisalRow) =>
            isEstimated(row)
              ? '—'
              : row.reference === undefined
                ? i18n.t('appraisal.noReference')
                : price(row.reference),
        },
        {
          title: i18n.t('appraisal.column.subtotal'),
          key: 'subtotal',
          defaultSortOrder: 'descend' as const,
          sorter: (a: AppraisalRow, b: AppraisalRow) => referenceValue(a) - referenceValue(b),
          align: 'right' as const,
          render: (row: AppraisalRow) =>
            isEstimated(row)
              ? '—'
              : price(row.reference === undefined ? undefined : referenceValue(row)),
        },
      ]),
  ...(hasEstimated.value
    ? [
        {
          title: i18n.t('appraisal.column.estimate'),
          key: 'estimate',
          align: 'right' as const,
          render: (row: AppraisalRow) =>
            isEstimated(row) && (row.estimateHigh ?? 0) > 0
              ? h('span', [
                  price((row.estimateLow ?? 0) * row.quantity),
                  ' – ',
                  price((row.estimateHigh ?? 0) * row.quantity),
                ])
              : '',
        },
      ]
    : []),
  {
    title: i18n.t('appraisal.column.volume'),
    key: 'volume',
    align: 'right' as const,
    sorter: (a: AppraisalRow, b: AppraisalRow) => a.volume * a.quantity - b.volume * b.quantity,
    render: (row: AppraisalRow) =>
      `${(row.volume * row.quantity).toLocaleString(lang.value, { maximumFractionDigits: 2 })} m³`,
  },
]);

// 窄屏（theme.css 里 600px 的那一档）只留名称、数量、单价（卖单价）和总价，其余列折叠，免得表格横向拖
const narrow = ref(false);
const NARROW_ONLY = new Set(['icon', 'buy', 'volume']);
onMounted(() => {
  if (typeof window.matchMedia !== 'function') return;
  const query = window.matchMedia('(max-width: 600px)');
  narrow.value = query.matches;
  const update = (event: MediaQueryListEvent) => (narrow.value = event.matches);
  query.addEventListener('change', update);
  onBeforeUnmount(() => query.removeEventListener('change', update));
});
const columns = computed(() =>
  narrow.value
    ? allColumns.value.filter((column) => !NARROW_ONLY.has(column.key))
    : allColumns.value,
);

const kindOf = (row: AppraisalRow, form: 'bpc' | 'bpo'): RowKind =>
  row.published === false ? 'removed' : form === 'bpc' ? 'bpc' : 'market';

const applyForm = (row: AppraisalRow, form: 'bpc' | 'bpo'): AppraisalRow => ({
  ...row,
  form,
  kind: kindOf(row, form),
  bpcBasis: undefined,
  estimateLow: undefined,
  estimateHigh: undefined,
  lossMaking: undefined,
  priced: undefined,
  buy: 0,
  sell: 0,
  buyFill: undefined,
  sellFill: undefined,
  reference: undefined,
  regionalAverage: undefined,
});

const setForm = (key: string, form: 'bpc' | 'bpo') => {
  rows.value = rows.value.map((row) =>
    row.key === key && row.canToggle ? applyForm(row, form) : row,
  );
  void refreshPrices();
};

const setAllForms = (form: 'bpc' | 'bpo') => {
  rows.value = rows.value.map((row) =>
    row.canToggle && row.kind !== 'removed' ? applyForm(row, form) : row,
  );
  void refreshPrices();
};

/** 价位计算前先清掉旧模式留下的价格，取消时未取到的行保持未估价而不是混用旧价格 */
const clearPrices = (row: AppraisalRow): AppraisalRow => ({
  ...row,
  priced: undefined,
  buy: 0,
  sell: 0,
  buyFill: undefined,
  sellFill: undefined,
  reference: undefined,
  regionalAverage: undefined,
});

const withMethodPrices = (
  row: AppraisalRow,
  stats: MarketStats | undefined,
  method: PriceMethod,
): AppraisalRow => ({
  ...row,
  priced: true,
  buy: sidePrice(stats?.buy, method),
  sell: sidePrice(stats?.sell, method),
  buyFill: undefined,
  sellFill: undefined,
  reference: undefined,
  regionalAverage: stats?.regionalAverage ?? null,
});

const withWalkPrices = (row: AppraisalRow, book: OrderBook | undefined): AppraisalRow => {
  if (!book) {
    return clearPrices(row);
  }
  const buyFill = walkOrders(book.buy, row.quantity);
  const sellFill = walkOrders(book.sell, row.quantity);
  return {
    ...row,
    priced: true,
    buy: buyFill.average,
    sell: sellFill.average,
    buyFill,
    sellFill,
    reference: undefined,
    regionalAverage: undefined,
  };
};

const withWalkQuote = (row: AppraisalRow, quote: WalkQuote | undefined): AppraisalRow =>
  quote
    ? {
        ...row,
        priced: true,
        buy: quote.buy.average,
        sell: quote.sell.average,
        buyFill: quote.buy,
        sellFill: quote.sell,
        reference: undefined,
        regionalAverage: quote.regionalAverage ?? null,
      }
    : clearPrices(row);

/** 各物品在所选范围内的订单簿；订单请求的限流、合并与缓存都在市场门面之后 */
const loadBooks = async (
  location: MarketLocation,
  typeIds: number[],
  onProgress: (done: number, total: number) => void,
  shouldStop?: () => boolean,
): Promise<Map<number, OrderBook>> => {
  const unique = [...new Set(typeIds)];
  const books = new Map<number, OrderBook>();
  let next = 0;
  let done = 0;
  // 限速与并发仍交给 ESI 限速层；这里只负责逐物品取回并在取消时停止发新请求
  const worker = async () => {
    while (next < unique.length) {
      if (shouldStop?.()) {
        return;
      }
      const typeId = unique[next++]!;
      const orders = await getMarketOrders(location.regionId, typeId);
      const scope = stationScope(marketLocationFor(location, typeId).stationId);
      books.set(typeId, buildBook(orders, { scope }));
      onProgress(++done, unique.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, unique.length) }, () => worker()));
  return books;
};

const inventionIndex = (table: SdeBlueprint[]): Map<number, SdeBlueprint[]> => {
  const map = new Map<number, SdeBlueprint[]>();
  for (const blueprint of table) {
    for (const product of blueprint.activities.invention?.products ?? []) {
      const list = map.get(product.typeID) ?? [];
      list.push(blueprint);
      map.set(product.typeID, list);
    }
  }
  return map;
};

const cancelPricing = () => {
  pricingCancelled = true;
};

const refreshPrices = async () => {
  const run = ++priceRun;
  if (rows.value.length === 0) {
    return;
  }

  error.value = undefined;
  walkFallback.value = false;

  try {
    const current = rows.value;
    // BPC 估价一律用参考价（快速模式口径）：任务费用 adjusted_price，成品、材料、数据核心用均价，
    // 与选的模式无关，也不额外请求市场订单
    const references = await getReferencePrices();
    const adjustedPrice = (id: number) => references.get(id)?.adjustedPrice ?? 0;
    const referencePrice = (id: number) => references.get(id)?.averagePrice ?? 0;
    const bpcRows = current.filter((row) => row.kind === 'bpc');
    const table = bpcRows.length > 0 ? await getBlueprintTable() : [];
    const byId = new Map(table.map((blueprint) => [blueprint.blueprintTypeID, blueprint]));
    const inventionByType = inventionIndex(table);
    const sources = new Map(
      bpcRows.map((row) => [row.typeID, inventionByType.get(row.typeID) ?? []]),
    );
    const loadedSearchRows = await getSearchRowMap().catch(() => new Map<number, SdeSearchRow>());
    // 旧的 6 列索引没有体积 / 元组别：当作缺失，回退 getType（生成时会自动重建）
    const searchRows = new Map(
      [...loadedSearchRows].filter(([, row]) => (row as unknown[]).length >= 8),
    );
    // 成品信息优先查搜索索引；索引里没有的（未发布等）才回退 getType
    const productIDs = new Set<number>();
    for (const row of bpcRows) {
      const productID = byId.get(row.typeID)?.activities.manufacturing?.products?.[0]?.typeID;
      if (productID !== undefined) productIDs.add(productID);
    }
    const missingProducts = [...productIDs].filter((id) => !searchRows.has(id));
    const fallbackProduct = new Map(
      await Promise.all(missingProducts.map(async (id) => [id, await getType(id)] as const)),
    );
    // 势力 / 剧情等特殊蓝图：蓝图自己或成品的元组别命中即是
    const removed = new Map<number, boolean>();
    const special = new Map<number, boolean>();
    for (const row of bpcRows) {
      const productID = byId.get(row.typeID)?.activities.manufacturing?.products?.[0]?.typeID;
      const productRow = productID === undefined ? undefined : searchRows.get(productID);
      const productType = productID === undefined ? undefined : fallbackProduct.get(productID);
      const productPublished = productRow ? true : productType?.published;
      const productMeta = productRow ? productRow[7] : productType?.metaGroupID;
      removed.set(row.typeID, row.published === false || productPublished === false);
      special.set(
        row.typeID,
        isSpecialMetaGroup(row.metaGroupID) || isSpecialMetaGroup(productMeta),
      );
    }

    let withPrices: (row: AppraisalRow) => AppraisalRow;
    if (mode.value === 'quick') {
      progress.value = undefined;
      withPrices = (row) => ({
        ...row,
        reference: references.get(row.typeID)?.averagePrice || undefined,
      });
    } else {
      const marketIds = current.filter((row) => row.kind === 'market').map((row) => row.typeID);
      progress.value = { done: 0, total: marketIds.length };
      const onProgress = (done: number, total: number) => {
        if (run === priceRun) {
          progress.value = { done, total };
        }
      };
      const method = pricing.value;
      if (method === 'walk') {
        pricingCancelled = false;
        pricingActive.value = true;
        const marketRows = current.filter((row) => row.kind === 'market');
        const regularRows = marketRows.filter((row) => !isGlobalMarketType(row.typeID));
        const plexIds = [
          ...new Set(
            marketRows.filter((row) => isGlobalMarketType(row.typeID)).map((row) => row.typeID),
          ),
        ];
        // 同一 typeID 可能有多行（例如切换原版 / 副本或不同来源行）：按类型出现次序分层，
        // 每层每个 typeID 只出现一次，各行按自己的数量独立吃单，避免合并数量后再分回导致重复计数
        const layers: AppraisalRow[][] = [];
        const layerCount = new Map<number, number>();
        for (const row of regularRows) {
          const layer = layerCount.get(row.typeID) ?? 0;
          layerCount.set(row.typeID, layer + 1);
          (layers[layer] ??= []).push(row);
        }
        const quotesByKey = new Map<string, WalkQuote>();
        let quotesFailed = false;
        let regularDone = 0;
        for (const layer of layers) {
          const quotes = await getMarketWalkBatch(
            marketStore.location,
            layer.map((row) => ({ typeId: row.typeID, quantity: row.quantity })),
            (done) =>
              onProgress(
                Math.min(regularDone + done, regularRows.length),
                Math.max(marketIds.length, regularRows.length + plexIds.length),
              ),
          );
          if (!quotes) {
            quotesFailed = true;
            break;
          }
          for (const row of layer) {
            const quote = quotes.get(row.typeID);
            if (quote) quotesByKey.set(row.key, quote);
          }
          regularDone += layer.length;
        }
        const regularPriced = quotesByKey.size === regularRows.length;
        if (regularRows.length > 0 && (quotesFailed || !regularPriced)) {
          walkFallback.value = true;
          onProgress(0, new Set(marketIds).size);
          const books = await loadBooks(
            marketStore.location,
            marketIds,
            onProgress,
            () => pricingCancelled || run !== priceRun,
          );
          withPrices = (row) => withWalkPrices(row, books.get(row.typeID));
        } else {
          let plexBooks = new Map<number, OrderBook>();
          if (plexIds.length > 0) {
            plexBooks = await loadBooks(marketStore.location, plexIds, (done) =>
              onProgress(Math.min(regularRows.length + done, marketIds.length), marketIds.length),
            );
          }
          withPrices = (row) =>
            isGlobalMarketType(row.typeID)
              ? withWalkPrices(row, plexBooks.get(row.typeID))
              : withWalkQuote(row, quotesByKey.get(row.key));
        }
      } else {
        const stats = await getMarketStatsBatch(marketStore.location, marketIds, onProgress);
        withPrices = (row) => withMethodPrices(row, stats.get(row.typeID), method);
      }
    }
    if (run !== priceRun) {
      return;
    }

    rows.value = current.map((row) => {
      if (row.kind === 'bpc') {
        const result = estimateBpc({
          blueprint: byId.get(row.typeID),
          sources: sources.get(row.typeID) ?? [],
          runs: row.bpcRuns ?? 1,
          me: row.bpcMe ?? 0,
          special: special.get(row.typeID) ?? false,
          removed: removed.get(row.typeID) ?? false,
          adjustedPrice,
          referencePrice,
        });
        return {
          ...row,
          bpcBasis: result.basis,
          estimateLow: result.low,
          estimateHigh: result.high,
          lossMaking: result.lossMaking,
        };
      }
      return row.kind === 'abyssal' || row.kind === 'removed' ? row : withPrices(row);
    });
  } catch (err) {
    if (run === priceRun) {
      error.value = err instanceof Error ? err.message : String(err);
    }
  } finally {
    if (run === priceRun) {
      progress.value = undefined;
      pricingActive.value = false;
    }
  }
};

const estimate = async (source: string = text.value) => {
  const run = ++estimateRun;
  submitted.value = source;
  busy.value = true;
  error.value = undefined;
  rows.value = [];
  unrecognized.value = [];

  try {
    const { items, unrecognized: unresolved } = await resolveLines(
      parseLines(source).lines,
      findTypeByExactName,
      getType,
    );
    hasSections.value = items.some((item) => item.section);
    hasUnknownSection.value = items.some((item) => item.section === 'unknown');
    const kept = items.filter(
      (item) =>
        scope.value === 'all' ||
        !item.section ||
        item.section === 'unknown' ||
        item.section === scope.value,
    );
    const loadedSearchRows = await getSearchRowMap().catch(() => new Map<number, SdeSearchRow>());
    // 旧的 6 列索引没有体积 / 元组别：当作缺失，回退 getType（生成时会自动重建）
    const searchRows = new Map(
      [...loadedSearchRows].filter(([, row]) => (row as unknown[]).length >= 8),
    );
    const abyssalBases = await loadAbyssalBases().catch(() => new Map<number, number[]>());
    // 同一物品合并；蓝图副本按（流程数、ME）分行，深渊装备单独标出
    const groups = new Map<
      string,
      {
        typeID: number;
        quantity: number;
        kind: RowKind;
        bpcRuns?: number;
        bpcMe?: number;
        blueprint: boolean;
        canToggle: boolean;
        form?: 'bpc' | 'bpo';
        formKnown: boolean;
      }
    >();
    // 能制造东西的蓝图；粘贴文本没写明副本还是原版的，默认按副本（原版不常见，且市场价会虚高）
    const table = (await getBlueprintTable().catch(() => [])).filter(
      (blueprint) => blueprint.activities.manufacturing,
    );
    const blueprintIds = new Set(table.map((blueprint) => blueprint.blueprintTypeID));
    const blueprintMap = new Map(table.map((blueprint) => [blueprint.blueprintTypeID, blueprint]));
    const inventionByType = inventionIndex(table);
    // 名称、体积、元组别优先查已经加载的搜索索引；只有索引里没有的 id 才回退 getType
    const neededIDs = new Set<number>();
    for (const item of kept) neededIDs.add(item.typeID);
    for (const typeID of new Set(
      kept.map((item) => item.typeID).filter((id) => blueprintIds.has(id)),
    )) {
      neededIDs.add(typeID);
      const productID = blueprintMap.get(typeID)?.activities.manufacturing?.products?.[0]?.typeID;
      if (productID !== undefined) neededIDs.add(productID);
    }
    const missingIDs = [...neededIDs].filter((id) => !searchRows.has(id));
    const fallbackTypes = new Map(
      await Promise.all(missingIDs.map(async (id) => [id, await getType(id)] as const)),
    );
    const metaGroupOf = (id: number | undefined): number | undefined =>
      id === undefined
        ? undefined
        : (searchRows.get(id)?.[7] ?? fallbackTypes.get(id)?.metaGroupID);
    // 有没有原版：T1 才有（T2、T3、势力等按不存在处理）；没有原版的只能是副本，不给切换
    const originals = new Map<number, boolean>();
    for (const typeID of new Set(
      kept.map((item) => item.typeID).filter((id) => blueprintIds.has(id)),
    )) {
      const blueprint = blueprintMap.get(typeID);
      const productID = blueprint?.activities.manufacturing?.products?.[0]?.typeID;
      originals.set(
        typeID,
        hasOriginal({
          blueprint,
          sources: inventionByType.get(typeID) ?? [],
          special:
            isSpecialMetaGroup(metaGroupOf(typeID)) || isSpecialMetaGroup(metaGroupOf(productID)),
        }),
      );
    }
    for (const item of kept) {
      const blueprint = blueprintIds.has(item.typeID);
      const formKnown = Boolean(item.bpc || item.bpo);
      // 合同明确写了原版的照写的算（真有人卖）；其余没有原版的只能是副本
      const canToggle = blueprint && (originals.get(item.typeID) === true || Boolean(item.bpo));
      const form: 'bpc' | 'bpo' | undefined = blueprint ? (item.bpo ? 'bpo' : 'bpc') : undefined;
      const kind: RowKind =
        form === 'bpc'
          ? 'bpc'
          : form === 'bpo'
            ? 'market'
            : abyssalBases.has(item.typeID)
              ? 'abyssal'
              : 'market';
      const key = item.bpc
        ? `${item.typeID}:bpc:${item.bpcRuns ?? 1}:${item.bpcMe ?? 0}`
        : blueprint && !formKnown
          ? `${item.typeID}:bp`
          : String(item.typeID);
      const group = groups.get(key);
      if (group) {
        group.quantity += item.quantity;
      } else {
        groups.set(key, {
          typeID: item.typeID,
          quantity: item.quantity,
          kind,
          bpcRuns: item.bpcRuns,
          bpcMe: item.bpcMe,
          blueprint,
          canToggle,
          form,
          formKnown,
        });
      }
    }

    const entries = [...groups.entries()];
    if (run !== estimateRun) {
      return;
    }
    rows.value = entries.flatMap(([key, group]) => {
      const row = searchRows.get(group.typeID);
      const fallback = fallbackTypes.get(group.typeID);
      if (!row && !fallback) {
        return [];
      }
      const published = row ? true : fallback?.published;
      return [
        {
          key,
          kind: published === false ? ('removed' as const) : group.kind,
          blueprint: group.blueprint,
          canToggle: group.canToggle,
          form: group.form,
          formKnown: group.formKnown,
          bpcRuns: group.bpcRuns,
          bpcMe: group.bpcMe,
          metaGroupID: row ? row[7] : fallback?.metaGroupID,
          published,
          typeID: group.typeID,
          name: row ? searchRowName(row, lang.value) : pickLocale(fallback?.name ?? {}, lang.value),
          quantity: group.quantity,
          volume: row ? row[6] : (fallback?.volume ?? 0),
          buy: 0,
          sell: 0,
        },
      ];
    });
    unrecognized.value = unresolved;

    await refreshPrices();
  } catch (err) {
    if (run === estimateRun) {
      error.value = err instanceof Error ? err.message : String(err);
    }
  } finally {
    if (run === estimateRun) {
      busy.value = false;
    }
  }
};

// 多行输入框里回车是换行，所以提交用 Ctrl+Enter（macOS 为 ⌘+Enter）
const onInputKeydown = (event: KeyboardEvent) => {
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.isComposing) {
    return;
  }
  event.preventDefault();
  if (!busy.value && text.value.trim()) {
    void estimate();
  }
};

const onModeChange = () => {
  void refreshPrices();
};

watch(pricing, (value) => {
  writeAppraisalPricing(value);
  // 订单与估算输入都有缓存，直接重算
  if (mode.value === 'exact') {
    void refreshPrices();
  }
});

onMounted(() => {
  const pending = takePendingAppraisal();
  if (pending.length > 0) {
    // 从别的页面点“估价”跳过来的，直接估
    text.value = pending.map((item) => `${item.name} x${item.quantity}`).join('\n');
    void estimate();
  } else if (submitted.value.trim()) {
    // 从物品详情返回：恢复上次估价的结果
    void estimate(submitted.value);
  }
});

watch([text, mode, submitted], () =>
  saveAppraisalSession({ text: text.value, mode: mode.value, submitted: submitted.value }),
);

watch(scope, () => {
  if (submitted.value.trim()) {
    void estimate(submitted.value);
  }
});

watch(text, (value) => {
  if (!value.trim()) {
    estimateRun++;
    priceRun++;
    busy.value = false;
    progress.value = undefined;
    submitted.value = '';
    rows.value = [];
    unrecognized.value = [];
  }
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
.appraisal-form-all {
  display: flex;
  align-items: center;
  gap: 8px;
}
.appraisal-form {
  margin-left: 8px;
}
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

.appraisal-note.appraisal-short {
  color: var(--danger);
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
.appraisal-table :deep(.appraisal-tag) {
  margin-left: var(--s2);
  padding: 0 var(--s2);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  font-size: var(--t-sm);
  color: var(--muted);
  white-space: nowrap;
}

.appraisal-table :deep(.price) {
  align-items: center;
}

.appraisal-table :deep(.appraisal-short) {
  color: var(--danger);
}

.appraisal-table :deep(.appraisal-regional) {
  margin-left: var(--s2);
  font-size: 0.8em;
  cursor: help;
}

.appraisal-table :deep(.appraisal-regional-up) {
  color: var(--ok);
}

.appraisal-table :deep(.appraisal-regional-down) {
  color: var(--danger);
}

.appraisal-table :deep(.appraisal-tag.appraisal-short) {
  border-color: var(--danger);
  background: var(--danger-soft);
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
