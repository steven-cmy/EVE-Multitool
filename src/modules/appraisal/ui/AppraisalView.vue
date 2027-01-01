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
        <!-- 分享：存一份快照（物品、数量、当时的价格），自动复制链接；分享后按钮变成「复制链接」 -->
        <n-button
          v-if="canShare"
          size="small"
          :loading="sharing"
          :disabled="busy || Boolean(progress)"
          :title="i18n.t('appraisal.shareHint')"
          data-test="share-button"
          @click="onShare"
        >
          {{ shareId ? i18n.t('appraisal.copyLink') : i18n.t('appraisal.share') }}
        </n-button>
        <span v-if="shareStatus" class="appraisal-progress" data-test="share-status">{{ shareStatus }}</span>
        <span v-if="shareError" class="appraisal-short" data-test="share-error">{{ shareError }}</span>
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
        <!-- 系数：取到的价格统一乘以这个百分比；看分享快照当时的价格时固定用保存时的系数 -->
        <label
          class="appraisal-coefficient"
          :title="frozen ? i18n.t('appraisal.coefficientFrozen') : i18n.t('appraisal.coefficientHint')"
        >
          <span>{{ i18n.t('appraisal.coefficient') }}</span>
          <n-input-number
            :value="coefficient"
            size="small"
            :min="MIN_COEFFICIENT"
            :max="MAX_COEFFICIENT"
            :precision="2"
            :format="formatCoefficient"
            :show-button="false"
            :update-value-on-input="false"
            :disabled="frozen"
            data-test="coefficient"
            @update:value="coefficient = normalizeCoefficient($event)"
          >
            <template #suffix>%</template>
          </n-input-number>
        </label>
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
      </div>

      <n-alert
        v-if="snapshot"
        type="info"
        :title="i18n.t('appraisal.snapshot.title')"
        data-test="snapshot-banner"
      >
        <div class="appraisal-snapshot">
          <span>{{ snapshotInfo }}</span>
          <span v-if="snapshotExpires">{{ snapshotExpires }}</span>
          <n-radio-group
            :value="priceView"
            size="small"
            :aria-label="i18n.t('appraisal.snapshot.priceLabel')"
            @update:value="setPriceView"
          >
            <n-radio-button value="snapshot" data-test="view-snapshot">{{
              i18n.t('appraisal.snapshot.priceThen')
            }}</n-radio-button>
            <n-radio-button value="live" data-test="view-live">{{
              i18n.t('appraisal.snapshot.priceLive')
            }}</n-radio-button>
          </n-radio-group>
          <span v-if="priceView === 'live'">{{ i18n.t('appraisal.snapshot.liveNote') }}</span>
        </div>
      </n-alert>
      <p v-if="shareCut" class="appraisal-short" role="status" data-test="share-cut">
        {{ i18n.t('appraisal.snapshot.cut', shareCut) }}
      </p>
      <n-alert v-if="snapshotError" type="error" :title="i18n.t('appraisal.snapshot.failedTitle')">
        {{ snapshotError }}
      </n-alert>

      <p class="appraisal-note">
        {{ mode === 'exact' ? i18n.t('appraisal.exactNote') : i18n.t('appraisal.quickNote') }}
        <HelpHint v-if="mode === 'exact'" :label="$t('help.calc')">{{
          pricing === 'walk' ? i18n.t('appraisal.walkNote') : i18n.t('market.priceMethod.note')
        }}</HelpHint>
      </p>
      <p v-if="mode === 'exact'" class="appraisal-note" data-test="regional-note">
        {{ i18n.t('appraisal.regionalShort')
        }}<a href="https://everef.net" target="_blank" rel="noopener">EVE Ref</a>
        <HelpHint :label="$t('help.about')">{{ i18n.t('appraisal.regionalNote') }}</HelpHint>
      </p>

      <n-alert v-if="directNotice" type="info" :title="i18n.t('appraisal.directNotice')">
        <n-button size="tiny" :disabled="cancelling" @click="cancelPricing">
          {{ i18n.t('appraisal.cancel') }}
        </n-button>
      </n-alert>
      <p v-if="cancelledNote" class="appraisal-note appraisal-short">{{ cancelledNote }}</p>
      <n-alert v-if="error" type="error" :title="i18n.t('types.loadFailed')">{{ error }}</n-alert>

      <template v-if="rows.length > 0">
        <p v-if="adjusted" class="appraisal-adjusted-note" role="status" data-test="coefficient-note">
          {{ i18n.t('appraisal.coefficientNote', { percent: coefficientText }) }}
        </p>
        <div class="appraisal-totals" :class="{ 'appraisal-totals--adjusted': adjusted }">
          <div v-if="mode === 'exact'" class="appraisal-total">
            <span>{{ priceTitle(i18n.t('appraisal.totalBuy')) }}</span>
            <b class="num"><PriceText :value="scaled(totalBuy)" copyable /></b>
          </div>
          <div v-if="mode === 'exact'" class="appraisal-total">
            <span>{{ priceTitle(i18n.t('appraisal.totalSell')) }}</span>
            <b class="num"><PriceText :value="scaled(totalSell)" copyable /></b>
          </div>
          <div v-if="mode === 'quick'" class="appraisal-total">
            <span>{{ priceTitle(i18n.t('appraisal.totalReference')) }}</span>
            <b class="num"><PriceText :value="scaled(totalReference)" copyable /></b>
          </div>
          <!-- 准确价格的合计不变；这一格是加上 BPC 估价区间之后的范围，只在有估价时出现 -->
          <div v-if="hasEstimated" class="appraisal-total appraisal-range">
            <span>{{ priceTitle(i18n.t('appraisal.totalRange')) }}</span>
            <template v-if="mode === 'exact'">
              <b class="num">
                {{ i18n.t('appraisal.rangeSell') }}
                <PriceText :value="scaled(totalSell + sumLow)" copyable /> –
                <PriceText :value="scaled(totalSell + sumHigh)" copyable />
              </b>
              <b class="num">
                {{ i18n.t('appraisal.rangeBuy') }}
                <PriceText :value="scaled(totalBuy + sumLow)" copyable /> –
                <PriceText :value="scaled(totalBuy + sumHigh)" copyable />
              </b>
            </template>
            <b v-else class="num">
              {{ i18n.t('appraisal.rangeReference') }}
              <PriceText :value="scaled(totalReference + sumLow)" copyable /> –
              <PriceText :value="scaled(totalReference + sumHigh)" copyable />
            </b>
          </div>
          <div class="appraisal-total">
            <span>{{ i18n.t('appraisal.totalVolume') }}</span>
            <b class="num appraisal-volume"
              ><CopyValue :value="totalVolume"
                >{{ totalVolume.toLocaleString(uiLang, { maximumFractionDigits: 2 }) }} m³</CopyValue
              ></b
            >
          </div>
        </div>

        <p v-if="shortCount > 0" class="appraisal-note appraisal-short">
          {{ i18n.t('appraisal.shortSummary', { n: shortCount }) }}
        </p>

        <!-- 蓝图版本：粘贴文本里没写明是副本还是原版时默认按副本；可以逐个或整体切换 -->
        <div v-if="blueprintRows.length > 0 && !frozen" class="appraisal-form-all">
          <span>{{ i18n.t('appraisal.formAll') }}</span>
          <n-radio-group :value="allForm" size="small" @update:value="setAllForms">
            <n-radio-button value="bpc">{{ i18n.t('appraisal.form.bpc') }}</n-radio-button>
            <n-radio-button value="bpo">{{ i18n.t('appraisal.form.bpo') }}</n-radio-button>
          </n-radio-group>
        </div>

        <p v-if="hasContractOnly" class="appraisal-note">
          {{ i18n.t('appraisal.estimateShort') }}
          <HelpHint :label="$t('help.calc')"><span class="appraisal-help-lines">{{ i18n.t('appraisal.estimateNote') }}</span></HelpHint>
        </p>
        <p v-if="hasContractPrices" class="appraisal-note">
          {{ i18n.t('appraisal.contractShort') }}
          <HelpHint :label="$t('help.sources')">{{ i18n.t('appraisal.contractNote') }}</HelpHint>
        </p>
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
          :max-height="TABLE_MAX_HEIGHT"
          :scroll-x="tableWidth"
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
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, h, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { NRadioButton, NRadioGroup } from 'naive-ui';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import {
  getMarketStatsBatch,
  getMarketWalkBatch,
  getReferencePrices,
  type MarketStats,
  type MarketWalkResult,
} from '@/core/capabilities/prices';
import { walkItemsOneByOne } from '@/modules/appraisal/domain/walkBooks';
import {
  findTypeByExactName,
  getSearchRowMap,
  getSolarSystem,
  getType,
  listRegions,
  loadAbyssalBases,
  pickLocale,
  type SdeSearchRow,
} from '@/core/sde';
import { getTradeHub } from '@/core/capabilities/prices/hubs';
import { loadTypeInfos } from '@/modules/appraisal/domain/typeInfo';
import { getBlueprintTable } from '@/core/sde/industry';
import { parseLines } from '@/modules/appraisal/domain/parse';
import { resolveLines } from '@/modules/appraisal/domain/resolve';
import {
  estimateBpc,
  hasOriginal,
  inventionSourcesOf,
  isSpecialMetaGroup,
} from '@/modules/appraisal/domain/estimate';
import { appraisalLine, takePendingAppraisal } from '@/shared/appraisalQueue';
import {
  loadAppraisalSession,
  saveAppraisalSession,
  type AppraisalMode,
} from '@/modules/appraisal/domain/session';
import PriceText from '@/shared/price/PriceText.vue';
import CopyValue from '@/shared/ui/CopyValue.vue';
import { copyText } from '@/shared/copyText';
import type { AppraisalRow, RowKind } from '@/modules/appraisal/domain/row';
import {
  buildSnapshot,
  clearPrices,
  hydrateRows,
  MAX_SNAPSHOT_ROWS,
  parseSnapshot,
  type SnapshotLocation,
} from '@/modules/appraisal/domain/snapshot';
import {
  createSnapshot,
  readSnapshot,
  shareAvailable,
  ShareError,
} from '@/core/backend/share';
import TypeImage from '@/shared/type/TypeImage.vue';
import MarketLocationPicker from '@/shared/market/MarketLocationPicker.vue';
import { sidePrice, type PriceMethod } from '@/shared/market/priceMethod';
import {
  APPRAISAL_PRICINGS,
  readAppraisalPricing,
  writeAppraisalPricing,
  type AppraisalPricing,
  type WalkFill,
} from '@/modules/appraisal/domain/pricing';
import {
  applyCoefficient,
  DEFAULT_COEFFICIENT,
  MAX_COEFFICIENT,
  MIN_COEFFICIENT,
  normalizeCoefficient,
  readCoefficient,
  writeCoefficient,
} from '@/modules/appraisal/domain/coefficient';
import { isFavorable, regionalDelta } from '@/modules/appraisal/domain/regional';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useMarketStore } from '@/shared/market/MarketStore';
import {
  contractKey,
  getContractPrices,
  type ContractPriceRequest,
} from '@/core/backend/contracts';

const PROGRESS_INTERVAL_MS = 100;
/** 估价表格没有行数上限，固定高度 + 虚拟滚动 */
const TABLE_MAX_HEIGHT = 640;
const NAME_COLUMN_WIDTH = 240;

const i18n = useI18n();
const langStore = useLanguageStore();
const marketStore = useMarketStore();
const lang = computed(() => langStore.getNameLang());
/** 数字格式和说明文字跟随界面语言 */
const uiLang = computed(() => langStore.getShortLocale() ?? 'en');

const saved = loadAppraisalSession();
const text = ref(saved.text);
/** 上一次点估价时的文本；改了输入框但还没点估价时，结果仍对应它 */
const submitted = ref(saved.submitted);
const pricing = ref<AppraisalPricing>(readAppraisalPricing());
/** 系数（百分比）：只在显示和复制时相乘，行里和快照里存的都是原价 */
const coefficient = ref(readCoefficient());
/** 后发起的估价 / 取价覆盖先发起的 */
let estimateRun = 0;
let priceRun = 0;
const mode = ref<AppraisalMode>(saved.mode);
const busy = ref(false);
const error = ref<string>();
const progress = ref<{ done: number; total: number }>();
const rows = ref<AppraisalRow[]>([]);
const unrecognized = ref<string[]>([]);
/** 后端不可用，正在直连 ESI 逐个取订单 */
const directNotice = ref(false);
const cancelling = ref(false);
const cancelledNote = ref<string>();
let abortController: AbortController | undefined;
const scope = ref<'all' | 'dropped' | 'destroyed'>('all');
const hasSections = ref(false);
const hasUnknownSection = ref(false);

const route = useRoute();
const router = useRouter();

/** 打开的分享快照：存的是保存时的物品、数量和价格；名称、体积由本机 SDE 补上 */
interface SnapshotState {
  id: string;
  savedAt: number;
  /** 秒级时间戳；后端没配置保存天数时没有 */
  expiresAt?: number;
  mode: AppraisalMode;
  pricing: AppraisalPricing;
  coefficient: number;
  location: SnapshotLocation;
  rows: AppraisalRow[];
  /** 分享时没有全部保存：保存了多少行、原来多少行 */
  cut?: { shown: number; total: number };
}
const snapshot = ref<SnapshotState>();
/** 快照里看当时的价格，还是按当前页面的设定重新取实时价格 */
const priceView = ref<'snapshot' | 'live'>('snapshot');
const snapshotError = ref<string>();
const snapshotLoading = ref(false);
const snapshotLocationLabel = ref('');
/** 正在看当时的价格：不能改蓝图版本（会触发取价） */
const frozen = computed(() => snapshot.value !== undefined && priceView.value === 'snapshot');
let snapshotRun = 0;

/** 当前结果对应的分享 id：分享过、或者本来就是打开的快照；结果变了就清掉，按钮回到「分享」 */
const shareId = ref<string>();
const sharing = ref(false);
const shareStatus = ref('');
const shareError = ref('');
const canShare = computed(() => rows.value.length > 0 && shareAvailable());

/** 合同专属物品（BPC / 深渊装备）没有市场价：准确价格的列与合计里不含它们 */
const isEstimated = (row: AppraisalRow): boolean => row.kind !== 'market';

const marketRows = computed(() => rows.value.filter((row) => !isEstimated(row)));
const hasContractOnly = computed(() => rows.value.some(isEstimated));
/** 有估价区间的行：BPC、深渊装备，以及市场上没有价格、改用合同挂价的普通物品 */
const estimatedRows = computed(() => rows.value.filter((row) => (row.estimateHigh ?? 0) > 0));
const hasContractPrices = computed(() => rows.value.some((row) => row.contract));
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

/** 系数不是 100%：页面上的价格都是计算后的，要高亮标明 */
const adjusted = computed(() => coefficient.value !== DEFAULT_COEFFICIENT);
const scaled = (value: number): number => applyCoefficient(value, coefficient.value);
const formatCoefficient = (value: number | null): string => (value === null ? '' : String(value));
const coefficientText = computed(() =>
  coefficient.value.toLocaleString(uiLang.value, { maximumFractionDigits: 2 }),
);
/** 价格列和合计的标题：用了系数时加上「×90%」 */
const priceTitle = (title: string): string =>
  adjusted.value ? `${title} ×${coefficientText.value}%` : title;

/** 列标题多出「×90%」时把价格列加宽，免得标题被截断 */
const titleExtra = computed(() => (adjusted.value ? 40 : 0));

/** 表格里的价格都从这里出，统一乘系数并高亮（排序仍按原价，顺序相同） */
const price = (value: number | undefined) =>
  h(PriceText, {
    value: value === undefined ? undefined : scaled(value),
    copyable: true,
    class: adjusted.value ? 'appraisal-adjusted' : undefined,
  });

/** 精确模式下取回价格后买卖单都没有：价格显示 0 不代表物品不值钱 */
const noOrders = (row: AppraisalRow): boolean =>
  mode.value === 'exact' &&
  row.kind === 'market' &&
  row.priced === true &&
  row.buy === 0 &&
  row.sell === 0;

const bpcTagText = (row: AppraisalRow): string =>
  i18n.t(`appraisal.bpcTag.${row.bpcBasis ?? 'none'}`, { n: row.bpcRuns ?? 1 });

const tag = (text: string, title?: string) => h('span', { class: 'appraisal-tag', title }, text);

/** 合同挂价行的标注：几单、BPC 是否放宽了 ME / TE、深渊装备不区分属性；悬停给快照时间 */
const contractTagText = (row: AppraisalRow): string => {
  const contract = row.contract!;
  const n = contract.n.toLocaleString(uiLang.value);
  if (row.kind === 'bpc') {
    return i18n.t(contract.basis === 'exact' ? 'appraisal.contractTagBpc' : 'appraisal.contractTagBpcAny', {
      runs: row.bpcRuns ?? 1,
      n,
    });
  }
  return i18n.t(row.kind === 'abyssal' ? 'appraisal.contractTagAbyssal' : 'appraisal.contractTagMarket', { n });
};
const contractTagTitle = (row: AppraisalRow): string =>
  i18n.t('appraisal.contractTitle', {
    time: new Date(row.contract!.snapshotAt).toLocaleString(uiLang.value),
    n: row.contract!.n.toLocaleString(uiLang.value),
  });
const contractTag = (row: AppraisalRow) =>
  row.contract ? tag(contractTagText(row), contractTagTitle(row)) : undefined;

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
    filled: fill.filled.toLocaleString(uiLang.value),
    quantity: row.quantity.toLocaleString(uiLang.value),
  });
};

const shortTitle = (row: AppraisalRow): string =>
  [shortText('sell', row), shortText('buy', row)].filter(Boolean).join('\n');

/** 价格单元格：这一侧挂单不够时标红，悬停说明实际计入多少 */
const sideCell = (side: 'buy' | 'sell', row: AppraisalRow, value: number) => {
  if (isEstimated(row)) {
    return '—';
  }
  const title = shortText(side, row);
  return title ? h('div', { class: 'appraisal-short', title }, [price(value)]) : price(value);
};

/**
 * 买 / 卖单价列：单价比星域均价高 / 低时在后面加 ▲ / ▼（小计列、快速模式、直连兜底不显示）。
 * 颜色看好坏：买单价越高越好，卖单价越低越好；比较用原价，不受系数影响。
 */
const unitCell = (side: 'buy' | 'sell', row: AppraisalRow, value: number) => {
  const cell = sideCell(side, row, value);
  const delta = isEstimated(row) ? undefined : regionalDelta(value, row.regionalAverage);
  const regional = row.regionalAverage;
  if (!delta || !regional) {
    return cell;
  }
  const percentText = delta.percent.toLocaleString(uiLang.value, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const title = i18n.t(delta.direction === 'up' ? 'appraisal.regionalAbove' : 'appraisal.regionalBelow', {
    percent: percentText,
    average: regional.average.toLocaleString(uiLang.value, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    date: regional.date,
    volume: regional.volume.toLocaleString(uiLang.value),
  });
  return h('div', { class: 'appraisal-unit' }, [
    cell,
    h(
      'span',
      { class: ['appraisal-delta', isFavorable(side, delta) ? 'appraisal-better' : 'appraisal-worse'], title },
      `${delta.direction === 'up' ? '▲' : '▼'} ${percentText}%`,
    ),
  ]);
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
    minWidth: NAME_COLUMN_WIDTH,
    sorter: (a: AppraisalRow, b: AppraisalRow) => rowName(a).localeCompare(rowName(b)),
    render: (row: AppraisalRow) => h('div', { class: 'appraisal-name' }, [
      h(
        RouterLink,
        {
          to: { name: 'types-showinfo', params: { typeid: row.typeID } },
          class: isShort(row) ? 'appraisal-short' : undefined,
        },
        { default: () => rowName(row) },
      ),
      isShort(row)
        ? h(
            'span',
            { class: 'appraisal-tag appraisal-short', title: shortTitle(row) },
            i18n.t('appraisal.shortTag'),
          )
        : undefined,
      row.kind === 'bpc' && !row.contract ? tag(bpcTagText(row)) : undefined,
      row.kind === 'abyssal' && !row.contract ? tag(i18n.t('appraisal.abyssalTag')) : undefined,
      contractTag(row),
      row.kind === 'removed' ? tag(i18n.t('appraisal.removedTag')) : undefined,
      row.lossMaking ? tag(i18n.t('appraisal.bpcLoss')) : undefined,
      row.canToggle && row.kind !== 'removed' && !row.formKnown
        ? tag(i18n.t('appraisal.formAssumed'))
        : undefined,
      row.canToggle && row.kind !== 'removed' && !frozen.value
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
    ]),
  },
  {
    title: i18n.t('appraisal.column.quantity'),
    key: 'quantity',
    width: 110,
    align: 'right' as const,
    sorter: (a: AppraisalRow, b: AppraisalRow) => a.quantity - b.quantity,
    render: (row: AppraisalRow) => row.quantity.toLocaleString(uiLang.value),
  },
  ...(mode.value === 'exact'
    ? [
        {
          title: priceTitle(i18n.t(`appraisal.column.${pricing.value === 'walk' ? 'buyAverage' : 'buy'}`)),
          key: 'buy',
          width: 200 + titleExtra.value,
          sorter: (a: AppraisalRow, b: AppraisalRow) => a.buy - b.buy,
          align: 'right' as const,
          render: (row: AppraisalRow) => unitCell('buy', row, row.buy),
        },
        {
          title: priceTitle(i18n.t(`appraisal.column.${pricing.value === 'walk' ? 'sellAverage' : 'sell'}`)),
          key: 'sell',
          width: 200 + titleExtra.value,
          sorter: (a: AppraisalRow, b: AppraisalRow) => a.sell - b.sell,
          align: 'right' as const,
          render: (row: AppraisalRow) => unitCell('sell', row, row.sell),
        },
        {
          title: priceTitle(i18n.t('appraisal.column.buySubtotal')),
          key: 'buySubtotal',
          width: 190 + titleExtra.value,
          sorter: (a: AppraisalRow, b: AppraisalRow) => buyValue(a) - buyValue(b),
          align: 'right' as const,
          render: (row: AppraisalRow) => sideCell('buy', row, buyValue(row)),
        },
        {
          title: priceTitle(i18n.t('appraisal.column.sellSubtotal')),
          key: 'sellSubtotal',
          width: 190 + titleExtra.value,
          defaultSortOrder: 'descend' as const,
          sorter: (a: AppraisalRow, b: AppraisalRow) => sellValue(a) - sellValue(b),
          align: 'right' as const,
          render: (row: AppraisalRow) => sideCell('sell', row, sellValue(row)),
        },
      ]
    : [
        {
          title: priceTitle(i18n.t('appraisal.column.reference')),
          key: 'reference',
          width: 190 + titleExtra.value,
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
          title: priceTitle(i18n.t('appraisal.column.subtotal')),
          key: 'subtotal',
          width: 190 + titleExtra.value,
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
          title: priceTitle(i18n.t('appraisal.column.estimate')),
          key: 'estimate',
          width: 300,
          align: 'right' as const,
          render: (row: AppraisalRow) =>
            (row.estimateHigh ?? 0) > 0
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
    width: 140,
    align: 'right' as const,
    sorter: (a: AppraisalRow, b: AppraisalRow) => a.volume * a.quantity - b.volume * b.quantity,
    render: (row: AppraisalRow) =>
      h(CopyValue, { value: row.volume * row.quantity }, () =>
        `${(row.volume * row.quantity).toLocaleString(uiLang.value, { maximumFractionDigits: 2 })} m³`,
      ),
  },
]);

// 窄屏（theme.css 里 600px 的那一档）只留名称、数量、单价（卖单价）和总价，其余列折叠，免得表格横向拖
const narrow = ref(false);
const NARROW_ONLY = new Set(['icon', 'buy', 'buySubtotal', 'volume']);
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

/**
 * 表格总宽：每列有固定宽度（单价列要放得下「ISK 价格 ▲ 12.3%」），名称列至少这么宽；
 * 容器放不下时表格横向滚动，而不是让内容挤进相邻的列或换行。
 */
const tableWidth = computed(() =>
  columns.value.reduce(
    (sum, column) => sum + ((column as { width?: number }).width ?? NAME_COLUMN_WIDTH),
    0,
  ),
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
  regionalAverage: stats?.regionalAverage ?? null,
  reference: undefined,
});

/** 没有结果（取消后没取到的物品）的行不标「无订单」，也不计入合计 */
const withWalkPrices = (row: AppraisalRow, result: MarketWalkResult | undefined): AppraisalRow => {
  if (!result) {
    return {
      ...row,
      priced: undefined,
      buy: 0,
      sell: 0,
      buyFill: undefined,
      sellFill: undefined,
      regionalAverage: undefined,
    };
  }
  const buyFill: WalkFill = result.buy;
  const sellFill: WalkFill = result.sell;
  return {
    ...row,
    priced: true,
    buy: buyFill.average,
    sell: sellFill.average,
    buyFill,
    sellFill,
    regionalAverage: result.regionalAverage ?? null,
    reference: undefined,
  };
};

/** 搜索索引（已加载，名称匹配也用它）；取不到时返回空表，调用方会回退到逐条取记录 */
const searchRows = (): Promise<Map<number, SdeSearchRow>> =>
  getSearchRowMap().catch(() => new Map<number, SdeSearchRow>());

/** 换了语言（或“重要名称”）之后重新取的名称；结果本身不动，分享和快照不受影响 */
const renamed = shallowRef(new Map<number, string>());
const rowName = (row: AppraisalRow): string => renamed.value.get(row.typeID) ?? row.name;
watch([lang, rows], async ([wanted, current]) => {
  const infos = await loadTypeInfos(
    current.map((row) => row.typeID),
    await searchRows(),
    wanted,
    getType,
  );
  if (wanted === lang.value && current === rows.value) {
    renamed.value = new Map([...infos].map(([typeID, info]) => [typeID, info.name]));
  }
});

const cancelPricing = () => {
  cancelling.value = true;
  abortController?.abort();
};

/**
 * 成交模式取价：前端先汇总全部物品，后端一次批量吃单（每批 1000 个，最多 2 批在途）；
 * 后端不可用时才逐个直连 ESI（不截断，可取消，取消后保留已取到的部分）。
 * 同一物品有多行且数量不同时（蓝图原版 / 副本分行），按数量分层，每层内物品不重复。
 */
const loadWalkResults = async (
  marketRows: AppraisalRow[],
  run: number,
  onProgress: (done: number, total: number) => void,
): Promise<Map<string, MarketWalkResult>> => {
  const layers: Map<number, number>[] = [];
  const seen = new Set<string>();
  for (const row of marketRows) {
    const id = `${row.typeID}:${row.quantity}`;
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    const layer = layers.find((entry) => !entry.has(row.typeID));
    if (layer) {
      layer.set(row.typeID, row.quantity);
    } else {
      layers.push(new Map([[row.typeID, row.quantity]]));
    }
  }
  const total = seen.size;
  const controller = new AbortController();
  abortController = controller;
  cancelling.value = false;
  const results = new Map<string, MarketWalkResult>();
  let offset = 0;
  try {
    for (const layer of layers) {
      const items = [...layer].map(([typeId, quantity]) => ({ typeId, quantity }));
      const base = offset;
      const { results: part } = await getMarketWalkBatch(marketStore.location, items, {
        onProgress: (done) => onProgress(base + done, total),
        signal: controller.signal,
        fallback: (list, report, signal) =>
          walkItemsOneByOne(marketStore.location, list, report, signal),
        onFallback: () => {
          if (run === priceRun) {
            directNotice.value = true;
          }
        },
      });
      for (const [typeId, value] of part) {
        results.set(`${typeId}:${layer.get(typeId)}`, value);
      }
      offset += items.length;
      if (controller.signal.aborted) {
        break;
      }
    }
    if (controller.signal.aborted && run === priceRun) {
      cancelledNote.value = i18n.t('appraisal.cancelledNote', { done: results.size, total });
    }
  } finally {
    directNotice.value = false;
    abortController = undefined;
  }
  return results;
};

/** 市场上查不到价格的普通物品：精确模式买卖都没有订单，快速模式没有参考价 */
const hasNoMarketPrice = (row: AppraisalRow): boolean =>
  row.kind === 'market' &&
  (mode.value === 'quick'
    ? row.reference === undefined
    : row.priced === true && row.buy === 0 && row.sell === 0);

const contractRequestOf = (row: AppraisalRow): ContractPriceRequest | undefined => {
  if (row.kind === 'bpc') {
    return { typeId: row.typeID, copy: true, runs: row.bpcRuns ?? 1, me: row.bpcMe };
  }
  return row.kind === 'abyssal' || hasNoMarketPrice(row) ? { typeId: row.typeID } : undefined;
};

/**
 * 公开合同挂价：BPC、深渊装备和市场没价的物品一次汇总去重，每 1000 个键一次请求。
 * 有数据就用「第 25 百分位 – 中位数」做估价区间（只进区间合计，不进买卖合计）；没有就保持原样。
 */
const applyContractPrices = async (list: AppraisalRow[]): Promise<AppraisalRow[]> => {
  const requests = list.flatMap((row) => contractRequestOf(row) ?? []);
  if (requests.length === 0) {
    return list;
  }
  const prices = await getContractPrices(requests);
  return list.map((row) => {
    const request = contractRequestOf(row);
    const price = request ? prices.get(contractKey(request)) : undefined;
    return price && price.median > 0
      ? {
          ...row,
          estimateLow: price.low,
          estimateHigh: price.median,
          contract: { n: price.n, basis: price.basis, snapshotAt: price.snapshotAt },
        }
      : row;
  });
};

const refreshPrices = async () => {
  const run = ++priceRun;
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
    const sources = new Map(
      bpcRows.map((row) => [row.typeID, inventionSourcesOf(row.typeID, table)]),
    );
    // 势力 / 剧情等特殊蓝图：蓝图自己或成品的元组别命中即是；成品资料一次查搜索索引，不逐个请求
    const removed = new Map<number, boolean>();
    const productOf = (typeID: number) =>
      byId.get(typeID)?.activities.manufacturing?.products?.[0]?.typeID;
    const products = await loadTypeInfos(
      bpcRows.flatMap((row) => productOf(row.typeID) ?? []),
      await searchRows(),
      lang.value,
      getType,
    );
    const special = new Map(
      bpcRows.map((row) => {
        const productID = productOf(row.typeID);
        const product = productID === undefined ? undefined : products.get(productID);
        removed.set(row.typeID, row.published === false || product?.published === false);
        return [
          row.typeID,
          isSpecialMetaGroup(row.metaGroupID) || isSpecialMetaGroup(product?.metaGroupID),
        ] as const;
      }),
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
      // 进度每 100 毫秒刷新一次：物品多时每个物品都刷一次会让页面反复重绘
      let lastReport = 0;
      const onProgress = (done: number, total: number) => {
        const now = Date.now();
        if (run === priceRun && (done >= total || now - lastReport >= PROGRESS_INTERVAL_MS)) {
          lastReport = now;
          progress.value = { done, total };
        }
      };
      const method = pricing.value;
      if (method === 'walk') {
        const results = await loadWalkResults(
          current.filter((row) => row.kind === 'market'),
          run,
          onProgress,
        );
        withPrices = (row) => withWalkPrices(row, results.get(`${row.typeID}:${row.quantity}`));
      } else {
        const stats = await getMarketStatsBatch(marketStore.location, marketIds, onProgress);
        withPrices = (row) => withMethodPrices(row, stats.get(row.typeID), method);
      }
    }
    if (run !== priceRun) {
      return;
    }

    const priced = current.map((row): AppraisalRow => {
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
          contract: undefined,
        };
      }
      return row.kind === 'abyssal' || row.kind === 'removed'
        ? { ...row, estimateLow: undefined, estimateHigh: undefined, contract: undefined }
        : { ...withPrices(row), estimateLow: undefined, estimateHigh: undefined, contract: undefined };
    });
    const withContracts = await applyContractPrices(priced);
    if (run !== priceRun) {
      return;
    }
    rows.value = withContracts;
  } catch (err) {
    if (run === priceRun) {
      error.value = err instanceof Error ? err.message : String(err);
    }
  } finally {
    if (run === priceRun) {
      progress.value = undefined;
    }
  }
};

const estimate = async (source: string = text.value) => {
  const run = ++estimateRun;
  // 还在读取或打不开的分享链接也要离开，否则旧的错误和 share 参数会留着，晚到的快照会盖掉这次估价
  if (atShare()) {
    await leaveSnapshot();
  }
  submitted.value = source;
  busy.value = true;
  error.value = undefined;
  rows.value = [];
  unrecognized.value = [];
  directNotice.value = false;
  cancelledNote.value = undefined;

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
    const blueprintByID = new Map(table.map((blueprint) => [blueprint.blueprintTypeID, blueprint]));
    const blueprintIds = new Set(blueprintByID.keys());
    const indexRows = await searchRows();
    // 有没有原版：T1 才有（T2、T3、势力等按不存在处理）；没有原版的只能是副本，不给切换
    // 蓝图自己和成品的元组别一次查搜索索引取齐，循环里不再等网络
    const keptBlueprints = [...new Set(kept.map((item) => item.typeID).filter((id) => blueprintIds.has(id)))];
    const productIdOf = (typeID: number) =>
      blueprintByID.get(typeID)?.activities.manufacturing?.products?.[0]?.typeID;
    const infos = await loadTypeInfos(
      keptBlueprints.flatMap((typeID) => productIdOf(typeID) ?? []).concat(keptBlueprints),
      indexRows,
      lang.value,
      getType,
    );
    const originals = new Map<number, boolean>();
    for (const typeID of keptBlueprints) {
      const blueprint = blueprintByID.get(typeID);
      const productID = productIdOf(typeID);
      const own = infos.get(typeID);
      const product = productID === undefined ? undefined : infos.get(productID);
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

    // 物品资料（名称、体积、元组别、是否发布）先查搜索索引，只有索引里找不到的才逐条取记录
    const types = await loadTypeInfos(
      entries.map(([, group]) => group.typeID),
      indexRows,
      lang.value,
      getType,
    );
    if (run !== estimateRun) {
      return;
    }
    rows.value = entries.flatMap(([key, group]) => {
      const type = types.get(group.typeID);
      return type
        ? [
            {
              key,
              kind: type.published ? group.kind : ('removed' as const),
              blueprint: group.blueprint,
              canToggle: group.canToggle,
              form: group.form,
              formKnown: group.formKnown,
              bpcRuns: group.bpcRuns,
              bpcMe: group.bpcMe,
              metaGroupID: type.metaGroupID,
              published: type.published,
              typeID: type.typeID,
              name: type.name,
              quantity: group.quantity,
              volume: type.volume,
              buy: 0,
              sell: 0,
            },
          ]
        : [];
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
  goLive();
  void refreshPrices();
};

/** 程序改模式 / 计价方式时不触发下面的监听（不写本地设定，也不重新取价） */
let applyingConfig = false;
const applyConfig = async (
  nextMode: AppraisalMode,
  nextPricing: AppraisalPricing,
  nextCoefficient: number,
) => {
  applyingConfig = true;
  mode.value = nextMode;
  pricing.value = nextPricing;
  coefficient.value = nextCoefficient;
  await nextTick();
  applyingConfig = false;
};

watch(pricing, (value) => {
  if (applyingConfig) {
    return;
  }
  // 看别人分享的快照时改的计价方式只对这一页有效，不覆盖自己的设定
  if (!snapshot.value) {
    writeAppraisalPricing(value);
  }
  // 订单与估算输入都有缓存，直接重算
  if (mode.value === 'exact') {
    goLive();
    void refreshPrices();
  }
});

// 系数不影响取价，改了只重新显示
watch(coefficient, (value) => {
  // 看别人分享的快照时改的系数只对这一页有效，不覆盖自己的设定
  if (applyingConfig || snapshot.value) {
    return;
  }
  writeCoefficient(value);
  resetShare();
});

onMounted(() => {
  const shared = route?.query.share;
  if (typeof shared === 'string' && shared) {
    void openSnapshot(shared);
    return;
  }
  const pending = takePendingAppraisal();
  if (pending.length > 0) {
    // 从别的页面点“估价”跳过来的，直接估
    text.value = pending.map(appraisalLine).join('\n');
    void estimate();
  } else if (submitted.value.trim()) {
    // 从物品详情返回：恢复上次估价的结果
    void estimate(submitted.value);
  }
});

watch([text, mode, submitted], () => {
  // 看别人分享的快照时不写自己的会话
  if (!snapshot.value) {
    saveAppraisalSession({ text: text.value, mode: mode.value, submitted: submitted.value });
  }
});

watch(scope, () => {
  if (submitted.value.trim()) {
    void estimate(submitted.value);
  }
});

watch(text, (value) => {
  if (!value.trim() && !snapshot.value) {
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
      goLive();
      void refreshPrices();
    }
  },
);

// ---- 分享快照 ----

/** 分享链接：本页地址加 ?share=<id> */
const shareLink = (id: string): string =>
  `${window.location.origin}${router.resolve({ name: 'appraisal', query: { share: id } }).href}`;

/** 估价时选的市场：全宇宙市场没有单一地点，取价时按交易中心处理，快照也这样记 */
const currentLocation = (): SnapshotLocation =>
  marketStore.mode === 'region'
    ? { mode: 'region', regionId: marketStore.regionId }
    : { mode: 'hub', hubKey: marketStore.hubKey, regionId: marketStore.hub.regionId };

const copyShareLink = async (id: string) => {
  const url = shareLink(id);
  shareStatus.value = (await copyText(url))
    ? i18n.t('appraisal.linkCopied')
    : i18n.t('appraisal.copyLinkFailed', { url });
};

const shareErrorText = (failure: unknown): string => {
  const code = failure instanceof ShareError ? failure.code : 'failed';
  switch (code) {
    case 'offline':
      return i18n.t('appraisal.shareError.offline');
    case 'network':
      return i18n.t('appraisal.shareError.network');
    case 'too_large':
      return i18n.t('appraisal.shareError.tooLarge');
    case 'rate_limited':
      return i18n.t('appraisal.shareError.rateLimited');
    default:
      return i18n.t('appraisal.shareError.failed');
  }
};

/** 点分享：存快照并复制链接；分享过之后这个按钮只复制链接 */
const onShare = async () => {
  if (shareId.value) {
    shareError.value = '';
    await copyShareLink(shareId.value);
    return;
  }
  if (sharing.value || rows.value.length === 0) {
    return;
  }
  sharing.value = true;
  shareStatus.value = '';
  shareError.value = '';
  const shared = rows.value;
  const sharedCoefficient = coefficient.value;
  try {
    const id = await createSnapshot(
      'appraisal',
      buildSnapshot({
        rows: shared,
        mode: mode.value,
        pricing: pricing.value,
        coefficient: sharedCoefficient,
        location: currentLocation(),
        unrecognized: unrecognized.value,
      }),
    );
    // 等待期间结果变了（重新估价、改了系数等）：这份快照不是现在看到的，不接管按钮
    if (rows.value === shared && coefficient.value === sharedCoefficient) {
      shareId.value = id;
      await copyShareLink(id);
    }
  } catch (failure) {
    shareError.value = shareErrorText(failure);
  } finally {
    sharing.value = false;
  }
};

/** 结果变了：之前的分享链接不再对应现在的内容，按钮回到「分享」 */
function resetShare() {
  shareId.value = undefined;
  shareStatus.value = '';
  shareError.value = '';
}

watch(rows, () => {
  if (!snapshot.value) {
    resetShare();
  }
});

const locationLabel = async (location: SnapshotLocation): Promise<string> => {
  try {
    const regions = await listRegions();
    const regionName = (regionId: number): string => {
      const region = regions.find((item) => item.regionID === regionId);
      return region ? pickLocale(region.name, lang.value) : `#${regionId}`;
    };
    const hub = location.mode === 'hub' && location.hubKey ? getTradeHub(location.hubKey) : undefined;
    if (hub) {
      const system = await getSolarSystem(hub.systemId);
      return `${system ? pickLocale(system.name, lang.value) : hub.nameEn} · ${regionName(hub.regionId)}`;
    }
    return regionName(location.regionId);
  } catch {
    return '';
  }
};

/** 行数超过快照上限：分享的人和打开的人都要知道合计不完整 */
const shareCut = computed(() => {
  if (snapshot.value) return snapshot.value.cut;
  return shareId.value && rows.value.length > MAX_SNAPSHOT_ROWS
    ? { shown: MAX_SNAPSHOT_ROWS, total: rows.value.length }
    : undefined;
});

const snapshotInfo = computed(() => {
  const current = snapshot.value;
  if (!current) {
    return '';
  }
  const detail = [
    ...(current.mode === 'quick'
      ? [i18n.t('appraisal.modeQuick')]
      : [i18n.t('appraisal.modeExact'), pricingText(current.pricing), snapshotLocationLabel.value]),
    current.coefficient === DEFAULT_COEFFICIENT
      ? ''
      : `${i18n.t('appraisal.coefficient')} ${current.coefficient.toLocaleString(uiLang.value)}%`,
  ]
    .filter(Boolean)
    .join(' · ');
  return i18n.t('appraisal.snapshot.info', {
    time: new Date(current.savedAt).toLocaleString(uiLang.value),
    detail,
  });
});

const snapshotExpires = computed(() =>
  snapshot.value?.expiresAt
    ? i18n.t('appraisal.snapshot.expires', {
        time: new Date(snapshot.value.expiresAt * 1000).toLocaleString(uiLang.value),
      })
    : '',
);

const snapshotErrorText = (failure: unknown): string => {
  const code = failure instanceof ShareError ? failure.code : 'failed';
  return i18n.t(code === 'offline' ? 'appraisal.snapshot.unavailable' : 'appraisal.snapshot.failed');
};

/** 打开分享链接：读快照、补上本地的物品资料，默认显示当时的价格 */
const openSnapshot = async (id: string) => {
  const run = ++snapshotRun;
  estimateRun++;
  priceRun++;
  abortController?.abort();
  busy.value = true;
  snapshotLoading.value = true;
  error.value = undefined;
  snapshotError.value = undefined;
  progress.value = undefined;
  directNotice.value = false;
  cancelledNote.value = undefined;
  try {
    const loaded = await readSnapshot(id);
    if (run !== snapshotRun) {
      return;
    }
    const parsed = loaded?.kind === 'appraisal' ? parseSnapshot(loaded.data) : undefined;
    if (!loaded || !parsed) {
      snapshotError.value = i18n.t(
        loaded ? 'appraisal.snapshot.invalid' : 'appraisal.snapshot.notFound',
      );
      return;
    }
    const infos = await loadTypeInfos(
      parsed.rows.map((row) => row.typeID),
      await searchRows(),
      lang.value,
      getType,
    );
    const hydrated = hydrateRows(parsed.rows, infos);
    if (run !== snapshotRun) {
      return;
    }
    if (hydrated.length === 0) {
      snapshotError.value = i18n.t('appraisal.snapshot.invalid');
      return;
    }
    await applyConfig(parsed.mode, parsed.pricing, parsed.coefficient);
    snapshot.value = {
      id,
      savedAt: parsed.savedAt,
      expiresAt: loaded.expiresAt ?? undefined,
      mode: parsed.mode,
      pricing: parsed.pricing,
      coefficient: parsed.coefficient,
      location: parsed.location,
      rows: hydrated,
      cut: parsed.totalRows ? { shown: parsed.rows.length, total: parsed.totalRows } : undefined,
    };
    priceView.value = 'snapshot';
    hasSections.value = false;
    hasUnknownSection.value = false;
    rows.value = hydrated.map((row) => ({ ...row }));
    unrecognized.value = parsed.unrecognized;
    shareId.value = id;
    shareStatus.value = '';
    shareError.value = '';
    void locationLabel(parsed.location).then((label) => {
      if (run === snapshotRun) {
        snapshotLocationLabel.value = label;
      }
    });
  } catch (failure) {
    if (run === snapshotRun) {
      snapshotError.value = snapshotErrorText(failure);
    }
  } finally {
    if (run === snapshotRun) {
      busy.value = false;
      snapshotLoading.value = false;
    }
  }
};

/** 正在看、正在读取或没能打开分享链接 */
const atShare = (): boolean =>
  snapshot.value !== undefined || snapshotError.value !== undefined || snapshotLoading.value;

/** 离开快照：恢复自己的模式、计价方式和系数，去掉地址里的 share 参数 */
const leaveSnapshot = async () => {
  snapshotRun++;
  if (snapshotLoading.value) {
    snapshotLoading.value = false;
    busy.value = false;
  }
  snapshot.value = undefined;
  snapshotError.value = undefined;
  snapshotLocationLabel.value = '';
  priceView.value = 'snapshot';
  shareId.value = undefined;
  await applyConfig(loadAppraisalSession().mode, readAppraisalPricing(), readCoefficient());
  if (route?.query.share !== undefined) {
    await router.replace({ query: {} }).catch(() => undefined);
  }
};

/** 在快照页改了模式 / 计价方式 / 市场地点：不再是快照里的价格，切到实时价格 */
const goLive = () => {
  const current = snapshot.value;
  if (!current || priceView.value === 'live') {
    return;
  }
  priceView.value = 'live';
  rows.value = current.rows.map(clearPrices);
};

const setPriceView = async (view: 'snapshot' | 'live') => {
  const current = snapshot.value;
  if (!current || view === priceView.value) {
    return;
  }
  // 作废还在途的取价
  priceRun++;
  abortController?.abort();
  progress.value = undefined;
  error.value = undefined;
  cancelledNote.value = undefined;
  directNotice.value = false;
  if (view === 'snapshot') {
    priceView.value = 'snapshot';
    await applyConfig(current.mode, current.pricing, current.coefficient);
    rows.value = current.rows.map((row) => ({ ...row }));
    return;
  }
  priceView.value = 'live';
  rows.value = current.rows.map(clearPrices);
  await refreshPrices();
};

// 地址里的 share 参数变了（粘贴了另一个分享链接，或点了导航里的「估价」回到普通页面）
watch(
  () => route?.query.share,
  (id) => {
    if (typeof id === 'string' && id) {
      if (id !== snapshot.value?.id) {
        void openSnapshot(id);
      }
    } else if (atShare()) {
      void leaveSnapshot().then(() => {
        rows.value = [];
        unrecognized.value = [];
        if (submitted.value.trim()) {
          void estimate(submitted.value);
        }
      });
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

.appraisal-coefficient {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
  font-size: var(--t-sm);
  color: var(--muted);
}

.appraisal-coefficient :deep(.n-input-number) {
  width: 100px;
}

/* 用了系数：提示、合计和价格都用警示色，和市场原价区分开 */
.appraisal-adjusted-note {
  margin: 0;
  padding: var(--s2) var(--s4);
  border: 1px solid var(--warn);
  border-radius: var(--radius);
  background: var(--warn-soft);
  color: var(--warn);
  font-size: var(--t-sm);
}

.appraisal-totals--adjusted .appraisal-total b:not(.appraisal-volume),
.appraisal-table :deep(.appraisal-adjusted) {
  color: var(--warn);
}

.appraisal-progress {
  font-size: var(--t-sm);
  color: var(--muted);
}

.appraisal-note {
  margin: 0;
  white-space: pre-line;
  font-size: var(--t-sm);
  color: var(--muted);
}

.appraisal-help-lines {
  white-space: pre-line;
}

.appraisal-note.appraisal-short {
  color: var(--danger);
}

.appraisal-snapshot {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--s3) var(--s4);
}

.appraisal-short {
  color: var(--danger);
  font-size: var(--t-sm);
}

.appraisal-totals {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s4);
}

.appraisal-total {
  flex: 1 1 180px;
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
  /* 每项保持一行：宽了让格子变宽，不换行 */
  white-space: nowrap;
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

/* 名称后面的标签放不下时换行，不挤进旁边的列 */
.appraisal-table :deep(.appraisal-name) {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px var(--s2);
  white-space: normal;
}

.appraisal-table :deep(.appraisal-name .appraisal-tag) {
  margin-left: 0;
  white-space: normal;
}

.appraisal-table :deep(.price) {
  align-items: center;
}

/* 表格单元格由表格组件渲染，不带本组件的 scoped 标记，所以这些类都要用 :deep */
.appraisal-table :deep(.appraisal-unit) {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--s2);
  white-space: nowrap;
}

.appraisal-table :deep(.appraisal-delta) {
  font-size: var(--t-sm);
  cursor: help;
  white-space: nowrap;
}

.appraisal-table :deep(.appraisal-better) {
  color: var(--ok);
}

.appraisal-table :deep(.appraisal-worse) {
  color: var(--danger);
}

/* 挂单不足优先标红，包括乘过系数的价格 */
.appraisal-table :deep(.appraisal-short),
.appraisal-table :deep(.appraisal-short .appraisal-adjusted) {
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
