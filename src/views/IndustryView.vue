<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ i18n.t('industry.kicker') }}</span>
      <h1>{{ i18n.t('industry.title') }}</h1>
      <span class="spacer"></span>
      <MarketLocationPicker />
    </header>

    <div class="panel-body industry-body">
      <p class="panel-sub">{{ i18n.t('industry.subtitle') }}</p>

      <div class="industry-controls">
        <TypePicker
          class="industry-product"
          :placeholder="i18n.t('industry.pickProduct')"
          @select="onProductSelected"
        />

        <label class="industry-field">
          <span>{{ i18n.t('industry.runs') }}</span>
          <n-input-number v-model:value="runs" :min="1" :max="maxRuns" size="small" />
        </label>
        <label class="industry-field">
          <span>{{ i18n.t('industry.me') }}</span>
          <n-input-number v-model:value="me" :min="0" :max="10" size="small" />
        </label>
        <label class="industry-field">
          <span>{{ i18n.t('industry.te') }}</span>
          <n-input-number v-model:value="te" :min="0" :max="20" size="small" />
        </label>
      </div>

      <div class="industry-controls">
        <label class="industry-field">
          <span>{{ i18n.t('industry.facility') }}</span>
          <n-select v-model:value="structureKind" :options="structureOptions" size="small" />
        </label>
        <label class="industry-field industry-field-wide">
          <span>{{ i18n.t('industry.system') }}</span>
          <n-select
            v-model:value="systemId"
            :options="systemOptions"
            size="small"
            filterable
            remote
            :loading="systemLoading"
            :placeholder="i18n.t('industry.systemPlaceholder')"
            @search="onSystemSearch"
          />
        </label>
        <label class="industry-field">
          <span>{{ i18n.t('industry.tax') }}</span>
          <n-input-number v-model:value="taxPercent" :min="0" :max="100" :precision="4" size="small">
            <template #suffix>%</template>
          </n-input-number>
        </label>
        <label class="industry-field">
          <span>{{ i18n.t('industry.industrySkill') }}</span>
          <n-input-number v-model:value="industrySkill" :min="0" :max="5" size="small" />
        </label>
        <label class="industry-field">
          <span>{{ i18n.t('industry.advancedIndustrySkill') }}</span>
          <n-input-number v-model:value="advancedIndustrySkill" :min="0" :max="5" size="small" />
        </label>
        <label class="industry-field industry-check">
          <span>{{ i18n.t('industry.alpha') }}</span>
          <n-switch v-model:value="alpha" size="small" />
        </label>
        <label class="industry-field">
          <span>{{ i18n.t('industry.materialPrice') }}</span>
          <n-radio-group v-model:value="materialBasis" size="small">
            <n-radio-button value="sellBest">{{ i18n.t('industry.sellBest') }}</n-radio-button>
            <n-radio-button value="buyBest">{{ i18n.t('industry.buyBest') }}</n-radio-button>
          </n-radio-group>
        </label>
      </div>

      <n-alert v-if="error" type="error" :title="i18n.t('types.loadFailed')">{{ error }}</n-alert>
      <n-alert v-else-if="!loadingProduct && !blueprint" type="info">
        {{ i18n.t('industry.noBlueprint') }}
      </n-alert>

      <n-skeleton v-if="loadingProduct" text :repeat="4" />

      <template v-else-if="result && blueprint">
        <div class="industry-cards">
          <div class="industry-card">
            <span class="industry-card-title">{{ i18n.t('industry.output') }}</span>
            <div class="industry-output">
              <TypeImage v-if="productType" :typeid="productType.typeID" />
              <div>
                <div class="industry-output-name">{{ productName }}</div>
                <div class="industry-output-qty num">
                  × {{ (result.baseQuantity * runs).toLocaleString(lang) }}
                </div>
              </div>
              <div class="industry-output-value num">{{ formatIsk(result.productValue) }}</div>
            </div>
          </div>

          <div class="industry-card">
            <span class="industry-card-title">{{ i18n.t('industry.jobTime') }}</span>
            <b class="industry-stat num">{{ formatDuration(result.timeSeconds) }}</b>
            <span class="industry-card-note">
              {{ i18n.t('industry.baseTime') }} {{ formatDuration(result.baseTimeSeconds * runs) }}
            </span>
          </div>

          <div class="industry-card">
            <span class="industry-card-title">{{ i18n.t('industry.jobCost') }}</span>
            <b class="industry-stat num">{{ formatIsk(result.jobCost) }}</b>
            <details class="industry-breakdown">
              <summary>{{ i18n.t('industry.breakdown') }}</summary>
              <div class="industry-breakdown-row"><span>EIV</span><span class="num">{{ formatIsk(result.eiv) }}</span></div>
              <div class="industry-breakdown-row"><span>{{ i18n.t('industry.costIndex') }}</span><span class="num">{{ formatIsk(result.costBreakdown.costIndexPart) }}</span></div>
              <div class="industry-breakdown-row"><span>{{ i18n.t('industry.facilityTax') }}</span><span class="num">{{ formatIsk(result.costBreakdown.facilityTax) }}</span></div>
              <div class="industry-breakdown-row"><span>{{ i18n.t('industry.scc') }}</span><span class="num">{{ formatIsk(result.costBreakdown.sccSurcharge) }}</span></div>
              <div class="industry-breakdown-row"><span>{{ i18n.t('industry.alphaTax') }}</span><span class="num">{{ formatIsk(result.costBreakdown.alphaTax) }}</span></div>
            </details>
          </div>

          <div class="industry-card">
            <span class="industry-card-title">{{ i18n.t('industry.profit') }}</span>
            <b class="industry-stat num" :class="{ 'is-negative': result.profit < 0 }">
              {{ formatIsk(result.profit) }}
            </b>
            <span class="industry-card-note">
              {{ i18n.t('industry.materialCost') }} {{ formatIsk(result.materialCost) }}
            </span>
          </div>
        </div>

        <div class="industry-tree" v-if="productType">
          <div class="industry-tree-head">
            <h3>{{ i18n.t('industry.tree.title') }}</h3>
            <span v-if="tree" class="industry-tree-total num">{{ formatIsk(tree.totalCost) }}</span>
            <n-button v-if="tree" size="tiny" @click="copyPurchases">{{ i18n.t('industry.tree.copy') }}</n-button>
            <span v-if="treeCopied" class="industry-card-note">{{ i18n.t('industry.tree.copied') }}</span>
          </div>

          <div class="industry-tree-controls">
            <label>{{ i18n.t('industry.tree.depth') }}
              <n-input-number v-model:value="treeDepth" size="tiny" :min="1" :max="6" />
            </label>
            <label>ME
              <n-input-number v-model:value="treeMe" size="tiny" :min="0" :max="10" />
            </label>
            <label>TE
              <n-input-number v-model:value="treeTe" size="tiny" :min="0" :max="20" />
            </label>
            <n-button size="tiny" type="primary" :loading="treeLoading" @click="buildManufacturingTree">
              {{ i18n.t('industry.tree.build') }}
            </n-button>
            <span v-if="treeError" class="industry-card-note is-negative">{{ treeError }}</span>
          </div>

          <div v-if="tree" class="industry-tree-list">
            <div
              v-for="row in treeRows"
              :key="row.key"
              class="industry-tree-row"
              :style="{ paddingLeft: `${row.depth * 18}px` }"
            >
              <span class="industry-tree-name">
                {{ row.leaf ? '🛒' : '🏭' }} {{ treeName(row.typeID) }}
              </span>
              <span class="num">×{{ row.quantity }}</span>
              <span v-if="row.extra > 0" class="industry-tree-extra">
                {{ i18n.t('industry.tree.extra', { count: row.extra }) }}
              </span>
              <span class="num industry-tree-cost">{{ formatIsk(row.cost) }}</span>
            </div>
          </div>

          <div v-if="tree && tree.purchases.length > 0" class="industry-tree-purchases">
            <h4>{{ i18n.t('industry.tree.purchases') }}</h4>
            <div v-for="entry in tree.purchases" :key="entry.typeID" class="industry-tree-row">
              <span class="industry-tree-name">{{ treeName(entry.typeID) }}</span>
              <span class="num">×{{ entry.quantity }}</span>
              <span class="num industry-tree-cost">{{ formatIsk(entry.cost) }}</span>
            </div>
          </div>
        </div>

        <div class="industry-materials">
          <h3>{{ i18n.t('industry.materials') }}</h3>
          <div class="industry-material-grid">
            <div
              v-for="material in result.materials"
              :key="material.typeID"
              class="industry-material"
              :class="{ 'is-missing': !materialPrices.has(material.typeID) }"
              :title="materialTooltip(material)"
            >
              <TypeImage :typeid="material.typeID" />
              <span class="industry-material-qty num">{{ formatCompact(material.quantity) }}</span>
              <span class="industry-material-name">{{ materialName(material.typeID) }}</span>
            </div>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  getBlueprint,
  getBlueprintByProduct,
  getEngineeringBonuses,
  getIndustrySystems,
  getSkillBonus,
  searchSystems,
  type BlueprintActivity,
  type SdeBlueprint,
  type SdeSystemSearchRow,
} from '@/api/industry';
import type { SdeSearchRow } from '@/api/sde';
import { getType, pickLocale, type SdeType } from '@/api/sde';
import { getMarketStatsBatch, getReferencePrices, type MarketStats } from '@/api/market';
import TypeImage from '@/components/Type/TypeImage.vue';
import TypePicker from '@/components/Type/TypePicker.vue';
import MarketLocationPicker from '@/components/Market/MarketLocationPicker.vue';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useMarketStore } from '@/stores/MarketStore';
import {
  ALPHA_TAX,
  FACILITY_TAX_NPC_DEFAULT,
  INDUSTRY_SKILL_TYPE_ID,
  INDUSTRY_TIME_ATTRIBUTE_ID,
  ADVANCED_INDUSTRY_SKILL_TYPE_ID,
  ADVANCED_INDUSTRY_TIME_ATTRIBUTE_ID,
  SCC_SURCHARGE,
  STRUCTURE_TYPE_IDS,
  type StructureKind,
} from '@/tools/industry/constants';
import { computeManufacturing, jobCost } from '@/tools/industry/manufacturing';
import { buildTree, formatPurchaseLine, type BuildNode, type BuildTreeResult, type TreeBlueprint } from '@/tools/industry/buildTree';

const i18n = useI18n();
const langStore = useLanguageStore();
const marketStore = useMarketStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const STORAGE_KEY = 'industry-params';

type MaterialBasis = 'sellBest' | 'buyBest';

const productType = ref<SdeType>();
const blueprint = ref<SdeBlueprint>();
const baseMaterials = ref<{ typeID: number; quantity: number }[]>([]);
const baseTimeSeconds = ref(0);
const baseQuantity = ref(1);
const maxRuns = ref(1);
const runs = ref(1);
const me = ref(0);
const te = ref(0);
const structureKind = ref<StructureKind>('npc');
const systemId = ref<number>(30000142);
const systemRows = ref<SdeSystemSearchRow[]>([]);
const systemLoading = ref(false);
const taxPercent = ref(FACILITY_TAX_NPC_DEFAULT * 100);
const alpha = ref(false);
const industrySkill = ref(5);
const advancedIndustrySkill = ref(5);
const materialBasis = ref<MaterialBasis>('sellBest');

const structureBonuses = ref({ material: 1, cost: 1, time: 1 });
const industryPerLevel = ref(-4);
const advancedPerLevel = ref(-3);

const materialTypes = ref<Map<number, SdeType>>(new Map());
const stats = ref<Map<number, MarketStats>>(new Map());
const adjustedPrices = ref<Map<number, number>>(new Map());
const costIndex = ref(0.1714);
const loadingProduct = ref(false);
const error = ref<string>();

const structureOptions = computed(() => [
  { value: 'npc', label: i18n.t('industry.facilityNpc') },
  { value: 'raitaru', label: 'Raitaru' },
  { value: 'azbel', label: 'Azbel' },
  { value: 'sotiyo', label: 'Sotiyo' },
]);

const systemOptions = computed(() =>
  systemRows.value.map((row) => ({
    value: row[0],
    label: `${pickLocale({ en: row[1], zh: row[2] }, lang.value)} (${row[4].toFixed(2)})`,
  })),
);

const productName = computed(() =>
  productType.value ? pickLocale(productType.value.name, lang.value) : '',
);

const materialPrices = computed(() => {
  const prices = new Map<number, number>();
  for (const material of baseMaterials.value) {
    const entry = stats.value.get(material.typeID);
    if (entry) {
      prices.set(
        material.typeID,
        materialBasis.value === 'buyBest' ? entry.buy.best : entry.sell.best,
      );
    }
  }
  return prices;
});

const result = computed(() => {
  if (!blueprint.value || baseMaterials.value.length === 0) {
    return undefined;
  }

  const computedResult = computeManufacturing({
    baseMaterials: baseMaterials.value,
    runs: runs.value,
    me: me.value,
    te: te.value,
    baseTimeSeconds: baseTimeSeconds.value,
    materialBonus: structureBonuses.value.material,
    costBonus: structureBonuses.value.cost,
    timeBonus: structureBonuses.value.time,
    skills: {
      industry: industrySkill.value,
      advancedIndustry: advancedIndustrySkill.value,
      industryPerLevel: industryPerLevel.value,
      advancedIndustryPerLevel: advancedPerLevel.value,
    },
    facilityTax: taxPercent.value / 100,
    sccSurcharge: SCC_SURCHARGE,
    alphaTax: ALPHA_TAX,
    alpha: alpha.value,
    costIndex: costIndex.value,
    adjustedPrices: adjustedPrices.value,
    materialPrices: materialPrices.value,
  });

  const productPrice = productType.value
    ? (stats.value.get(productType.value.typeID)?.sell.best ?? 0)
    : 0;
  const productValue = productPrice * baseQuantity.value * runs.value;

  return {
    ...computedResult,
    baseQuantity: baseQuantity.value,
    baseTimeSeconds: baseTimeSeconds.value,
    productValue,
    profit: productValue - computedResult.materialCost - computedResult.jobCost,
  };
});

const formatIsk = (value: number): string =>
  value.toLocaleString(lang.value, { maximumFractionDigits: 2 });

const formatCompact = (value: number): string => {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 10_000) return `${(value / 1_000).toFixed(2)}K`;
  return value.toLocaleString(lang.value);
};

const formatDuration = (seconds: number): string => {
  const total = Math.max(0, Math.round(seconds));
  const days = Math.floor(total / 86_400);
  const rest = total % 86_400;
  const hh = String(Math.floor(rest / 3600)).padStart(2, '0');
  const mm = String(Math.floor((rest % 3600) / 60)).padStart(2, '0');
  const ss = String(rest % 60).padStart(2, '0');
  return days > 0 ? `${days}D ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`;
};

const materialName = (typeID: number): string => {
  const type = materialTypes.value.get(typeID);
  return type ? pickLocale(type.name, lang.value) : String(typeID);
};

const materialTooltip = (material: { typeID: number; quantity: number }): string => {
  const price = materialPrices.value.get(material.typeID) ?? 0;
  return `${materialName(material.typeID)}: ${material.quantity.toLocaleString(lang.value)} × ${formatIsk(price)} = ${formatIsk(material.quantity * price)}`;
};

const loadPrices = async () => {
  const ids = [...baseMaterials.value.map((material) => material.typeID)];
  if (productType.value) {
    ids.push(productType.value.typeID);
  }
  if (ids.length === 0) {
    return;
  }

  stats.value = await getMarketStatsBatch(marketStore.location, [...new Set(ids)]).catch(
    () => new Map<number, MarketStats>(),
  );
};

const loadSystemCost = async () => {
  const systems = await getIndustrySystems().catch(() => new Map());
  const costs = systems.get(systemId.value);
  costIndex.value = costs?.manufacturing ?? 0;
};

const loadProduct = async (typeID: number) => {
  loadingProduct.value = true;
  error.value = undefined;
  blueprint.value = undefined;
  baseMaterials.value = [];
  try {
    const type = await getType(typeID);
    if (!type) {
      error.value = i18n.t('types.notFound.description');
      return;
    }
    productType.value = type;

    const refs = await getBlueprintByProduct(typeID, 'manufacturing' as BlueprintActivity);
    if (refs.length === 0) {
      return;
    }
    const record = await getBlueprint(refs[0]!.blueprintTypeID);
    if (!record) {
      return;
    }

    blueprint.value = record;
    const activity = record.activities.manufacturing;
    baseMaterials.value = activity?.materials ?? [];
    baseTimeSeconds.value = activity?.time ?? 0;
    baseQuantity.value = activity?.products?.[0]?.quantity ?? 1;
    maxRuns.value = record.maxProductionLimit ?? 1;
    if (runs.value > maxRuns.value) {
      runs.value = maxRuns.value;
    }

    const types = await Promise.all(
      baseMaterials.value.map((material) => getType(material.typeID)),
    );
    materialTypes.value = new Map(
      types
        .filter((entry): entry is SdeType => Boolean(entry))
        .map((entry) => [entry.typeID, entry]),
    );

    const references = await getReferencePrices().catch(() => new Map());
    adjustedPrices.value = new Map(
      [...references.entries()].map(([id, price]) => [id, price.adjustedPrice]),
    );

    await Promise.all([loadPrices(), loadSystemCost()]);
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loadingProduct.value = false;
  }
};


const onProductSelected = (row: SdeSearchRow) => {
  void loadProduct(row[0]);
};

let systemTimer: ReturnType<typeof setTimeout> | undefined;
const onSystemSearch = (query: string) => {
  if (systemTimer) {
    clearTimeout(systemTimer);
  }
  systemTimer = setTimeout(async () => {
    const normalized = query.trim();
    if (!normalized) {
      return;
    }
    systemLoading.value = true;
    try {
      systemRows.value = await searchSystems(normalized);
    } finally {
      systemLoading.value = false;
    }
  }, 200);
};

const readParams = () => {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return;
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.runs === 'number') runs.value = parsed.runs;
    if (typeof parsed.me === 'number') me.value = Math.min(10, Math.max(0, parsed.me));
    if (typeof parsed.te === 'number') te.value = Math.min(20, Math.max(0, parsed.te));
    if (typeof parsed.structureKind === 'string') {
      structureKind.value = parsed.structureKind as StructureKind;
    }
    if (typeof parsed.systemId === 'number') systemId.value = parsed.systemId;
    if (typeof parsed.taxPercent === 'number') taxPercent.value = parsed.taxPercent;
    if (typeof parsed.alpha === 'boolean') alpha.value = parsed.alpha;
    if (typeof parsed.industrySkill === 'number') industrySkill.value = parsed.industrySkill;
    if (typeof parsed.advancedIndustrySkill === 'number') {
      advancedIndustrySkill.value = parsed.advancedIndustrySkill;
    }
    if (parsed.materialBasis === 'buyBest' || parsed.materialBasis === 'sellBest') {
      materialBasis.value = parsed.materialBasis;
    }
    if (typeof parsed.productTypeID === 'number') {
      productType.value = undefined;
      void loadProduct(parsed.productTypeID);
    }
  } catch {
    // 忽略损坏的本地存储
  }
};

const saveParams = () => {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        productTypeID: productType.value?.typeID,
        runs: runs.value,
        me: me.value,
        te: te.value,
        structureKind: structureKind.value,
        systemId: systemId.value,
        taxPercent: taxPercent.value,
        alpha: alpha.value,
        industrySkill: industrySkill.value,
        advancedIndustrySkill: advancedIndustrySkill.value,
        materialBasis: materialBasis.value,
      }),
    );
  } catch {
    // 忽略存储错误
  }
};

watch(
  () => [structureKind.value, systemId.value, alpha.value, materialBasis.value],
  () => {
    void (async () => {
      structureBonuses.value = await getEngineeringBonuses(
        STRUCTURE_TYPE_IDS[structureKind.value] ?? 0,
      ).catch(() => ({ material: 1, cost: 1, time: 1 }));
      await loadSystemCost();
      if (blueprint.value) {
        await loadPrices();
      }
      saveParams();
    })();
  },
);

watch(
  () => [
    runs.value,
    me.value,
    te.value,
    taxPercent.value,
    industrySkill.value,
    advancedIndustrySkill.value,
  ],
  saveParams,
);

watch(
  () => [marketStore.mode, marketStore.hubKey, marketStore.regionId],
  () => {
    if (blueprint.value) {
      void loadPrices();
    }
  },
);

const treeDepth = ref(3);
const treeMe = ref(10);
const treeTe = ref(20);
const tree = ref<BuildTreeResult>();
const treeLoading = ref(false);
const treeError = ref<string>();
const treeCopied = ref(false);
const treeNames = ref<Map<number, string>>(new Map());

const treeName = (typeID: number): string => treeNames.value.get(typeID) ?? String(typeID);

const collectBlueprints = async (
  typeID: number,
  depth: number,
  map: Map<number, TreeBlueprint[]>,
  visited: Set<number>,
) => {
  if (depth > treeDepth.value || visited.has(typeID)) {
    return;
  }
  visited.add(typeID);

  let activity: 'manufacturing' | 'reaction' = 'manufacturing';
  let refs = await getBlueprintByProduct(typeID, activity);
  if (refs.length === 0) {
    activity = 'reaction';
    refs = await getBlueprintByProduct(typeID, activity);
  }
  if (refs.length === 0) {
    return;
  }

  const record = await getBlueprint(refs[0]!.blueprintTypeID);
  const act = record?.activities[activity];
  if (!act) {
    return;
  }

  map.set(typeID, [
    {
      blueprintTypeID: refs[0]!.blueprintTypeID,
      productTypeID: typeID,
      activity,
      outputQuantity: act.products?.[0]?.quantity ?? 1,
      materials: act.materials ?? [],
      timeSeconds: act.time ?? 0,
    },
  ]);

  for (const material of act.materials ?? []) {
    await collectBlueprints(material.typeID, depth + 1, map, visited);
  }
};

const buildManufacturingTree = async () => {
  if (!productType.value) {
    return;
  }
  treeLoading.value = true;
  treeError.value = undefined;
  try {
    const blueprints = new Map<number, TreeBlueprint[]>();
    await collectBlueprints(productType.value.typeID, 0, blueprints, new Set());

    const prices = new Map<number, number>([...adjustedPrices.value, ...materialPrices.value]);
    tree.value = buildTree({
      rootTypeID: productType.value.typeID,
      runs: runs.value,
      blueprints,
      prices,
      me: treeMe.value,
      te: treeTe.value,
      depthLimit: treeDepth.value,
      jobCost: (eiv) =>
        jobCost(
          eiv,
          costIndex.value,
          structureBonuses.value.cost,
          taxPercent.value / 100,
          SCC_SURCHARGE,
          ALPHA_TAX,
          alpha.value,
        ).total,
    });

    const ids = new Set<number>();
    const walk = (node: BuildNode) => {
      ids.add(node.typeID);
      node.children.forEach(walk);
    };
    walk(tree.value.root);

    const names = new Map(treeNames.value);
    await Promise.all(
      [...ids].map(async (id) => {
        if (names.has(id)) {
          return;
        }
        const type = await getType(id);
        if (type) {
          names.set(id, pickLocale(type.name, lang.value));
        }
      }),
    );
    treeNames.value = names;
  } catch (err) {
    treeError.value = err instanceof Error ? err.message : String(err);
  } finally {
    treeLoading.value = false;
  }
};

interface TreeRow extends BuildNode {
  key: string;
  depth: number;
}

const treeRows = computed<TreeRow[]>(() => {
  if (!tree.value) {
    return [];
  }
  const rows: TreeRow[] = [];
  const walk = (node: BuildNode, depth: number, path: string) => {
    rows.push({ ...node, key: `${path}-${node.typeID}`, depth });
    node.children.forEach((child, index) => walk(child, depth + 1, `${path}-${index}`));
  };
  walk(tree.value.root, 0, 'r');
  return rows;
});

const copyPurchases = async () => {
  if (!tree.value) {
    return;
  }
  const text = tree.value.purchases
    .map((entry) => formatPurchaseLine(treeName(entry.typeID), entry.quantity))
    .join('\n');
  await navigator.clipboard.writeText(text);
  treeCopied.value = true;
  setTimeout(() => (treeCopied.value = false), 2000);
};

onMounted(async () => {
  const [industry, advanced] = await Promise.all([
    getSkillBonus(INDUSTRY_SKILL_TYPE_ID, INDUSTRY_TIME_ATTRIBUTE_ID).catch(() => -4),
    getSkillBonus(
      ADVANCED_INDUSTRY_SKILL_TYPE_ID,
      ADVANCED_INDUSTRY_TIME_ATTRIBUTE_ID,
    ).catch(() => -3),
  ]);
  industryPerLevel.value = industry;
  advancedPerLevel.value = advanced;
  structureBonuses.value = await getEngineeringBonuses(
    STRUCTURE_TYPE_IDS[structureKind.value] ?? 0,
  ).catch(() => ({ material: 1, cost: 1, time: 1 }));

  readParams();

  if (!productType.value) {
    void loadProduct(587);
  }
});
</script>

<style scoped>
.spacer {
  flex: 1;
}

.industry-body {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.industry-controls {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: var(--s3) var(--s4);
}

.industry-product {
  min-width: 240px;
  max-width: 320px;
}

.industry-field {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
  min-width: 120px;
}

.industry-field-wide {
  min-width: 220px;
}

.industry-check {
  align-items: flex-start;
}

.industry-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: var(--s4);
}

.industry-card {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s4);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
  min-width: 0;
}

.industry-card-title {
  font-size: var(--t-sm);
  color: var(--muted);
}

.industry-tree {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s4);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
}

.industry-tree-head {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  flex-wrap: wrap;
}

.industry-tree-head h3,
.industry-tree-purchases h4 {
  margin: 0;
  font-size: var(--t-md);
}

.industry-tree-total {
  margin-left: auto;
  font-size: var(--t-md);
}

.industry-tree-controls {
  display: flex;
  align-items: center;
  gap: var(--s3);
  flex-wrap: wrap;
  font-size: var(--t-sm);
  color: var(--muted);
}

.industry-tree-controls label {
  display: flex;
  align-items: center;
  gap: var(--s1);
}

.industry-tree-list {
  display: flex;
  flex-direction: column;
  max-height: 320px;
  overflow: auto;
  border-top: 1px solid var(--line-soft);
}

.industry-tree-row {
  display: flex;
  align-items: baseline;
  gap: var(--s3);
  padding: var(--s1) 0;
  border-bottom: 1px solid var(--line-soft);
  font-size: var(--t-sm);
}

.industry-tree-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.industry-tree-extra {
  color: var(--muted);
  font-size: var(--t-xs);
}

.industry-tree-cost {
  color: var(--text-soft);
}

.industry-tree-purchases {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
}

.industry-stat {
  font-size: var(--t-xl);
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.industry-stat.is-negative {
  color: var(--danger, #d76a6a);
}

.industry-card-note {
  font-size: var(--t-sm);
  color: var(--muted);
}

.industry-output {
  display: flex;
  align-items: center;
  gap: var(--s3);
}

.industry-output-name {
  font-weight: 600;
  color: var(--text);
}

.industry-output-qty {
  color: var(--muted);
  font-size: var(--t-sm);
}

.industry-output-value {
  margin-left: auto;
  color: var(--text);
}

.industry-breakdown {
  font-size: var(--t-sm);
  color: var(--muted);
}

.industry-breakdown summary {
  cursor: pointer;
}

.industry-breakdown-row {
  display: flex;
  justify-content: space-between;
  gap: var(--s3);
  padding-top: var(--s1);
}

.industry-material-grid {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
}

.industry-material {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--s1);
  width: 92px;
  padding: var(--s2);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
  text-align: center;
}

.industry-material.is-missing {
  border-color: var(--danger, #d76a6a);
}

.industry-material-qty {
  font-weight: 600;
  color: var(--text);
}

.industry-material-name {
  font-size: var(--t-xs);
  color: var(--muted);
  line-height: 1.2;
  overflow-wrap: anywhere;
}

@media (max-width: 600px) {
  .industry-product,
  .industry-field,
  .industry-field-wide {
    width: 100%;
    max-width: none;
  }
}
</style>
