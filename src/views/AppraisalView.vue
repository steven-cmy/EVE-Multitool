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
        <n-radio-group
          v-if="hasSections"
          v-model:value="scope"
          size="small"
          :aria-label="i18n.t('appraisal.scopeLabel')"
        >
          <n-radio-button value="all">{{ i18n.t('appraisal.scopeAll') }}</n-radio-button>
          <n-radio-button value="dropped">{{ i18n.t('appraisal.scopeDropped') }}</n-radio-button>
          <n-radio-button value="destroyed">{{ i18n.t('appraisal.scopeDestroyed') }}</n-radio-button>
        </n-radio-group>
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
          <!-- 准确价格的合计不变；这一格是加上 BPC 估价区间之后的范围，只在有估价时出现 -->
          <div v-if="hasEstimated" class="appraisal-total appraisal-range">
            <span>{{ i18n.t('appraisal.totalRange') }}</span>
            <template v-if="mode === 'exact'">
              <b class="num">
                {{ i18n.t('appraisal.rangeSell') }}
                <PriceText :value="totalSell + sumLow" /> – <PriceText :value="totalSell + sumHigh" />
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
            <b class="num">{{ totalVolume.toLocaleString(lang, { maximumFractionDigits: 2 }) }} m³</b>
          </div>
        </div>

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
import { NRadioButton, NRadioGroup } from 'naive-ui';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import {
  getMarketStatsBatch,
  getReferencePrices,
  type MarketStats,
} from '@/api/market';
import { findTypeByExactName, getType, loadAbyssalBases, pickLocale } from '@/api/sde';
import { getBlueprintTable } from '@/api/sde/industry';
import { parseLines } from '@/tools/appraisal/parse';
import { resolveLines } from '@/tools/appraisal/resolve';
import {
  estimateBpc,
  hasOriginal,
  inventionSourcesOf,
  isSpecialMetaGroup,
  type BpcBasis,
} from '@/tools/appraisal/estimate';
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
  /** 精确模式的订单统计；切换取价方式时直接重算，不再请求 */
  stats?: MarketStats;
  /** 精确模式的价格已取回 */
  priced?: boolean;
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
const blueprintRows = computed(() => rows.value.filter((row) => row.canToggle && row.kind !== 'removed'));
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
const totalBuy = computed(() =>
  marketRows.value.reduce((sum, row) => sum + row.buy * row.quantity, 0),
);
const totalSell = computed(() =>
  marketRows.value.reduce((sum, row) => sum + row.sell * row.quantity, 0),
);
const totalReference = computed(() =>
  marketRows.value.reduce((sum, row) => sum + referenceValue(row), 0),
);
const totalVolume = computed(() =>
  rows.value.reduce((sum, row) => sum + row.volume * row.quantity, 0),
);

const price = (value: number | undefined) => h(PriceText, { value });

/** 精确模式下取回价格后买卖单都没有：价格显示 0 不代表物品不值钱 */
const noOrders = (row: AppraisalRow): boolean =>
  mode.value === 'exact' && row.kind === 'market' && row.priced === true && row.buy === 0 && row.sell === 0;

const bpcTagText = (row: AppraisalRow): string =>
  i18n.t(`appraisal.bpcTag.${row.bpcBasis ?? 'none'}`, { n: row.bpcRuns ?? 1 });

const tag = (text: string) => h('span', { class: 'appraisal-tag' }, text);

// 买单、卖单、参考价列是单价，小计列是单价 × 数量
const referenceValue = (row: AppraisalRow) => (row.reference ?? 0) * row.quantity;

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
    render: (row: AppraisalRow) => [
      h(
        RouterLink,
        { to: { name: 'types-showinfo', params: { typeid: row.typeID } } },
        { default: () => row.name },
      ),
      row.kind === 'bpc' ? tag(bpcTagText(row)) : undefined,
      row.kind === 'abyssal' ? tag(i18n.t('appraisal.abyssalTag')) : undefined,
      row.kind === 'removed' ? tag(i18n.t('appraisal.removedTag')) : undefined,
      row.lossMaking ? tag(i18n.t('appraisal.bpcLoss')) : undefined,
      row.canToggle && row.kind !== 'removed' && !row.formKnown ? tag(i18n.t('appraisal.formAssumed')) : undefined,
      row.canToggle && row.kind !== 'removed'
        ? h(
            NRadioGroup,
            { value: row.form, size: 'small', class: 'appraisal-form', onUpdateValue: (value: 'bpc' | 'bpo') => setForm(row.key, value) },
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
          title: i18n.t('appraisal.column.buy'),
          key: 'buy',
          sorter: (a: AppraisalRow, b: AppraisalRow) => a.buy - b.buy,
          align: 'right' as const,
          render: (row: AppraisalRow) => (isEstimated(row) ? '—' : price(row.buy)),
        },
        {
          title: i18n.t('appraisal.column.sell'),
          key: 'sell',
          sorter: (a: AppraisalRow, b: AppraisalRow) => a.sell - b.sell,
          align: 'right' as const,
          render: (row: AppraisalRow) => (isEstimated(row) ? '—' : price(row.sell)),
        },
        {
          title: i18n.t('appraisal.column.subtotal'),
          key: 'subtotal',
          defaultSortOrder: 'descend' as const,
          sorter: (a: AppraisalRow, b: AppraisalRow) => a.sell * a.quantity - b.sell * b.quantity,
          align: 'right' as const,
          render: (row: AppraisalRow) => (isEstimated(row) ? '—' : price(row.sell * row.quantity)),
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
  reference: undefined,
});

const setForm = (key: string, form: 'bpc' | 'bpo') => {
  rows.value = rows.value.map((row) => (row.key === key && row.canToggle ? applyForm(row, form) : row));
  void refreshPrices();
};

const setAllForms = (form: 'bpc' | 'bpo') => {
  rows.value = rows.value.map((row) => (row.canToggle && row.kind !== 'removed' ? applyForm(row, form) : row));
  void refreshPrices();
};

const withMethodPrices = (row: AppraisalRow, stats: MarketStats | undefined): AppraisalRow => ({
  ...row,
  stats,
  priced: true,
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
    const current = rows.value;
    // BPC 估价一律用参考价（快速模式口径）：任务费用 adjusted_price，成品、材料、数据核心用均价，
    // 与选的模式无关，也不额外请求市场订单
    const references = await getReferencePrices();
    const adjustedPrice = (id: number) => references.get(id)?.adjustedPrice ?? 0;
    const referencePrice = (id: number) => references.get(id)?.averagePrice ?? 0;
    const bpcRows = current.filter((row) => row.kind === 'bpc');
    const table = bpcRows.length > 0 ? await getBlueprintTable() : [];
    const byId = new Map(table.map((blueprint) => [blueprint.blueprintTypeID, blueprint]));
    const sources = new Map(bpcRows.map((row) => [row.typeID, inventionSourcesOf(row.typeID, table)]));
    // 势力 / 剧情等特殊蓝图：蓝图自己或成品的元组别命中即是
    const removed = new Map<number, boolean>();
    const special = new Map(
      await Promise.all(
        bpcRows.map(async (row) => {
          const productID = byId.get(row.typeID)?.activities.manufacturing?.products?.[0]?.typeID;
          const product = productID === undefined ? undefined : await getType(productID);
          removed.set(row.typeID, row.published === false || product?.published === false);
          return [
            row.typeID,
            isSpecialMetaGroup(row.metaGroupID) || isSpecialMetaGroup(product?.metaGroupID),
          ] as const;
        }),
      ),
    );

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
      const stats = await getMarketStatsBatch(marketStore.location, marketIds, (done, total) => {
        progress.value = { done, total };
      });
      withPrices = (row) => withMethodPrices(row, stats.get(row.typeID));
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
    hasSections.value = items.some((item) => item.section);
    hasUnknownSection.value = items.some((item) => item.section === 'unknown');
    const kept = items.filter(
      (item) => scope.value === 'all' || !item.section || item.section === 'unknown' || item.section === scope.value,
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
    // 有没有原版：T1 才有（T2、T3、势力等按不存在处理）；没有原版的只能是副本，不给切换
    const originals = new Map<number, boolean>();
    for (const typeID of new Set(kept.map((item) => item.typeID).filter((id) => blueprintIds.has(id)))) {
      const blueprint = table.find((entry) => entry.blueprintTypeID === typeID);
      const productID = blueprint?.activities.manufacturing?.products?.[0]?.typeID;
      const [own, product] = await Promise.all([
        getType(typeID),
        productID === undefined ? undefined : getType(productID),
      ]);
      originals.set(
        typeID,
        hasOriginal({
          blueprint,
          sources: inventionSourcesOf(typeID, table),
          special: isSpecialMetaGroup(own?.metaGroupID) || isSpecialMetaGroup(product?.metaGroupID),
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
        form === 'bpc' ? 'bpc' : form === 'bpo' ? 'market' : abyssalBases.has(item.typeID) ? 'abyssal' : 'market';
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

    let entries = [...groups.entries()];
    if (entries.length > MAX_ITEMS) {
      capHit.value = true;
      entries = entries.slice(0, MAX_ITEMS);
    }

    const types = new Map(
      await Promise.all(
        [...new Set(entries.map(([, group]) => group.typeID))].map(
          async (id) => [id, await getType(id)] as const,
        ),
      ),
    );
    rows.value = entries.flatMap(([key, group]) => {
      const type = types.get(group.typeID);
      return type
        ? [
            {
              key,
              kind: type.published === false ? ('removed' as const) : group.kind,
              blueprint: group.blueprint,
              canToggle: group.canToggle,
              form: group.form,
              formKnown: group.formKnown,
              bpcRuns: group.bpcRuns,
              bpcMe: group.bpcMe,
              metaGroupID: type.metaGroupID,
              published: type.published,
              typeID: type.typeID,
              name: pickLocale(type.name, lang.value),
              quantity: group.quantity,
              volume: type.volume ?? 0,
              buy: 0,
              sell: 0,
            },
          ]
        : [];
    });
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
    // 取价方式只影响精确模式；订单统计与估算输入都有缓存，直接重算
    if (mode.value === 'exact' && rows.value.length > 0) {
      void refreshPrices();
    }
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

watch(scope, () => {
  if (text.value.trim()) {
    void estimate();
  }
});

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
