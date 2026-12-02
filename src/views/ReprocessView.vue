<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ i18n.t('reprocess.kicker') }}</span>
      <h1>{{ i18n.t('reprocess.title') }}</h1>
      <span class="spacer"></span>
      <MarketLocationPicker />
    </header>

    <div class="panel-body reprocess-body">
      <p class="panel-sub">{{ i18n.t('reprocess.subtitle') }}</p>

      <div class="reprocess-controls">
        <n-radio-group v-model:value="mode" size="small" @update:value="saveMode">
          <n-radio-button value="browse">{{ i18n.t('reprocess.modeBrowse') }}</n-radio-button>
          <n-radio-button value="paste">{{ i18n.t('reprocess.modePaste') }}</n-radio-button>
        </n-radio-group>

        <template v-if="mode === 'browse'">
          <n-select
            v-model:value="selectedGroupId"
            :options="groupOptions"
            size="small"
            filterable
            class="reprocess-group"
            @update:value="saveGroup"
          />

          <n-radio-group v-model:value="params.variant" size="small">
            <n-radio-button value="all">{{ i18n.t('reprocess.variantAll') }}</n-radio-button>
            <n-radio-button value="raw">{{ i18n.t('reprocess.variantRaw') }}</n-radio-button>
            <n-radio-button value="compressed">{{
              i18n.t('reprocess.variantCompressed')
            }}</n-radio-button>
          </n-radio-group>
        </template>

        <n-radio-group v-model:value="priceBasis" size="small" @update:value="savePriceBasis">
          <n-radio-button value="sellBest">{{ i18n.t('market.basis.sellBest') }}</n-radio-button>
          <n-radio-button value="buyBest">{{ i18n.t('market.basis.buyBest') }}</n-radio-button>
        </n-radio-group>

        <n-tag v-if="yieldEstimated" size="small" type="warning" :bordered="false">
          {{ i18n.t('reprocess.estimated') }}
        </n-tag>
      </div>

      <div class="reprocess-params">
        <label class="reprocess-field">
          <span>{{ i18n.t('reprocess.character') }}</span>
          <n-select
            :value="skillSource.id"
            :options="profileOptions"
            size="small"
            @update:value="onProfileChosen"
          />
        </label>
        <label class="reprocess-field">
          <span>{{ i18n.t('reprocess.facility') }}</span>
          <n-select v-model:value="params.facility" :options="facilityOptions" size="small" />
        </label>
        <label v-if="params.facility === 'npc'" class="reprocess-field">
          <span>{{ i18n.t('reprocess.stationEfficiency') }}</span>
          <n-select
            v-model:value="params.stationEfficiency"
            :options="stationEfficiencyOptions"
            size="small"
          />
        </label>
        <template v-else>
          <label class="reprocess-field">
            <span>{{ i18n.t('reprocess.rig') }}</span>
            <n-select v-model:value="params.rig" :options="rigOptions" size="small" />
          </label>
          <label class="reprocess-field">
            <span>{{ i18n.t('reprocess.security') }}</span>
            <n-select v-model:value="params.security" :options="securityOptions" size="small" />
          </label>
        </template>
        <label class="reprocess-field">
          <span>{{ i18n.t('reprocess.implant') }}</span>
          <n-select v-model:value="params.implant" :options="implantOptions" size="small" />
        </label>
        <label v-if="params.facility === 'npc'" class="reprocess-field">
          <span>{{ i18n.t('reprocess.standing') }}</span>
          <n-input-number
            v-model:value="params.standing"
            :min="-10"
            :max="10"
            :precision="2"
            size="small"
          />
        </label>
        <label class="reprocess-field">
          <span>
            {{ i18n.t('reprocess.tax') }}
            <template v-if="params.facility === 'npc'">
              ({{ i18n.t('reprocess.taxFromStanding') }})
            </template>
          </span>
          <n-input-number
            v-model:value="taxPercent"
            :min="0"
            :max="100"
            :precision="2"
            :disabled="params.facility === 'npc'"
            size="small"
          >
            <template #suffix>%</template>
          </n-input-number>
        </label>
      </div>

      <p class="reprocess-note reprocess-source">
        <n-tag
          size="small"
          :bordered="false"
          :type="skillSource.kind === 'esi' ? 'success' : 'default'"
        >
          {{ i18n.t('reprocess.skillSource') }}：{{ skillSourceLabel }}
        </n-tag>
        <template v-if="skillSource.kind === 'allV'">
          {{
            skillSource.needsImport
              ? i18n.t('reprocess.needImport')
              : i18n.t('reprocess.notLoggedAllV')
          }}
          <router-link v-if="skillSource.needsImport" to="/character">{{
            i18n.t('reprocess.goCharacter')
          }}</router-link>
        </template>
      </p>

      <div v-if="!selectedProfile" class="reprocess-params">
        <label v-for="skill in manualSkills" :key="skill.id" class="reprocess-field">
          <span>{{ skill.name }}</span>
          <n-input-number
            :value="params.manualLevels[skill.id] ?? 5"
            :min="0"
            :max="5"
            size="small"
            @update:value="(value: number | null) => setManualLevel(skill.id, value)"
          />
        </label>
      </div>

      <p class="reprocess-note">{{ i18n.t('reprocess.wholePortion') }}</p>

      <template v-if="mode === 'browse'">
        <n-skeleton v-if="loading" text :repeat="5" />
        <n-alert v-else-if="error" type="error" :title="i18n.t('types.loadFailed')">
          {{ error }}
        </n-alert>
        <n-data-table
          v-else
          :columns="columns"
          :data="sortedRows"
          :scroll-x="760"
          :row-key="(row: OreRow) => row.typeID"
          size="small"
          :bordered="false"
          :single-line="false"
          @update:sorter="onSorter"
        />
      </template>

      <template v-else>
        <n-input
          v-model:value="pasteText"
          type="textarea"
          :rows="6"
          :placeholder="i18n.t('reprocess.pastePlaceholder')"
        />
        <div>
          <n-button type="primary" size="small" :loading="pasteBusy" @click="runPaste">
            {{ i18n.t('reprocess.pasteRun') }}
          </n-button>
        </div>
        <n-alert v-if="pasteError" type="error" :title="i18n.t('types.loadFailed')">
          {{ pasteError }}
        </n-alert>

        <template v-if="pasteLines.length > 0">
          <div class="reprocess-summary">
            <div
              class="reprocess-stat"
              :class="{ 'reprocess-stat-better': inventoryAdvice === 'refine' }"
            >
              <span>{{ i18n.t('reprocess.summaryRefined') }}</span>
              <strong>{{ formatIsk(inventory.refinedValue) }}</strong>
            </div>
            <div
              class="reprocess-stat"
              :class="{ 'reprocess-stat-better': inventoryAdvice === 'sell' }"
            >
              <span>{{ i18n.t('reprocess.summaryDirect') }}</span>
              <strong>{{ formatIsk(inventory.directValue) }}</strong>
            </div>
            <div class="reprocess-stat">
              <span>{{ i18n.t('reprocess.summaryDifference') }}</span>
              <strong :class="inventory.difference >= 0 ? 'gain' : 'loss'">
                {{ inventoryAdvice === 'unknown' ? '—' : formatIsk(inventory.difference) }}
              </strong>
            </div>
            <div class="reprocess-stat">
              <span>{{ i18n.t('reprocess.column.advice') }}</span>
              <strong>{{ adviceText(inventoryAdvice) }}</strong>
            </div>
          </div>
          <p v-if="inventory.missingPrices.length > 0" class="reprocess-note reprocess-warn">
            {{ i18n.t('reprocess.missingPrices', { names: missingNames }) }}
          </p>
          <p class="reprocess-note">{{ i18n.t('reprocess.leftoverNote') }}</p>

          <h3 class="reprocess-h">{{ i18n.t('reprocess.pasteInputTitle') }}</h3>
          <n-data-table
            :columns="inputColumns"
            :data="inputRows"
            :scroll-x="640"
            :row-key="(row: InputRow) => row.typeID"
            size="small"
            :bordered="false"
            :single-line="false"
          />

          <h3 class="reprocess-h">{{ i18n.t('reprocess.pasteOutputTitle') }}</h3>
          <n-data-table
            :columns="outputColumns"
            :data="outputRows"
            :scroll-x="520"
            :row-key="(row: OutputRow) => row.typeID"
            size="small"
            :bordered="false"
            :single-line="false"
          />
        </template>

        <div v-if="pasteUnrefinable.length > 0" class="reprocess-note">
          <strong>{{ i18n.t('reprocess.unrefinableTitle') }}</strong>
          <div v-for="entry in pasteUnrefinable" :key="entry">{{ entry }}</div>
        </div>
        <div v-if="pasteUnrecognized.length > 0" class="reprocess-note">
          <strong>{{ i18n.t('reprocess.unrecognizedTitle') }}</strong>
          <div v-for="entry in pasteUnrecognized" :key="entry">{{ entry }}</div>
        </div>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, h, onMounted, ref, watch } from 'vue';
import TypeLabel from '@/components/Type/TypeLabel.vue';
import { useI18n } from 'vue-i18n';
import { getMarketStatsBatch, type MarketStats } from '@/api/market';
import {
  findTypeByExactName,
  getCompressedTypeMap,
  getType,
  pickLocale,
  type Localized,
} from '@/api/sde';
import MarketLocationPicker from '@/components/Market/MarketLocationPicker.vue';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useMarketStore } from '@/stores/MarketStore';
import { useProfileStore } from '@/stores/ProfileStore';
import { useTokenStore } from '@/stores/TokenStore';
import { useCharacterStore } from '@/stores/CharacterStore';
import { isEstimated } from '@/tools/industry/formulaSources';
import { parseLines } from '@/tools/appraisal/parse';
import {
  loadGroupItems,
  loadReprocessItem,
  listOreGroups,
  type ReprocessItem,
} from '@/tools/reprocess/data';
import { compareOptions, type ReprocessAdvice } from '@/tools/reprocess/compare';
import {
  computeInventory,
  mergeInventoryLines,
  type InventoryLine,
} from '@/tools/reprocess/inventory';
import { levelResolver, resolveSkillSource, MANUAL_SOURCE_ID } from '@/tools/reprocess/skills';
import {
  REPROCESSING_EFFICIENCY_SKILL_ID,
  REPROCESSING_SKILL_ID,
  SCRAPMETAL_SKILL_ID,
  computeScrapYield,
  computeYield,
  npcStationTax,
  refinedValuePerUnit,
  type FacilityType,
  type ReprocessParams,
  type RigType,
  type SecurityType,
} from '@/tools/reprocess/yield';

const PARAMS_STORAGE_KEY = 'reprocess-params-v2';
const BASIS_STORAGE_KEY = 'reprocess-price-basis';
const GROUP_STORAGE_KEY = 'reprocess-group';
const MODE_STORAGE_KEY = 'reprocess-mode';
const MANUAL_PROFILE = MANUAL_SOURCE_ID;
/** 默认分组：Veldspar（groupID 462） */
const DEFAULT_GROUP_ID = 462;
/** 粘贴库存最多处理的不同物品数 */
const MAX_PASTE_ITEMS = 300;

const i18n = useI18n();
const langStore = useLanguageStore();
const marketStore = useMarketStore();
const profileStore = useProfileStore();
const tokenStore = useTokenStore();
const characterStore = useCharacterStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

type PriceBasis = 'sellBest' | 'buyBest';
type Variant = 'all' | 'raw' | 'compressed';

interface StoredParams {
  facility: FacilityType;
  /** NPC 空间站的设备效率（0.3~0.5） */
  stationEfficiency: number;
  rig: RigType;
  security: SecurityType;
  /** 0 / 0.01 / 0.02 / 0.04 */
  implant: number;
  /** NPC 站有效声望（个人与军团较高者，含 Connections） */
  standing: number;
  /** 玩家建筑的税率，小数 */
  tax: number;
  /** 共用档案里的角色 id，或 'manual' */
  profileId: string;
  /** 用户是否在下拉里手选过来源（没选过就按登录状态给默认口径） */
  profileChosen: boolean;
  /** 手动输入时：精炼技能 typeID → 等级 */
  manualLevels: Record<number, number>;
  variant: Variant;
}

const DEFAULT_PARAMS: StoredParams = {
  facility: 'npc',
  stationEfficiency: 0.5,
  rig: 'none',
  security: 'high',
  implant: 0,
  standing: 0,
  tax: 0.05,
  profileId: MANUAL_PROFILE,
  profileChosen: false,
  manualLevels: {},
  variant: 'all',
};

const readStoredParams = (): StoredParams => {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_PARAMS };
  }
  try {
    const raw = localStorage.getItem(PARAMS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_PARAMS };
    }
    const parsed = JSON.parse(raw) as Partial<StoredParams>;
    const number = (value: unknown, fallback: number) =>
      Number.isFinite(Number(value)) ? Number(value) : fallback;
    return {
      facility: ['npc', 'athanor', 'tatara', 'upwell'].includes(String(parsed.facility))
        ? (parsed.facility as FacilityType)
        : DEFAULT_PARAMS.facility,
      stationEfficiency: Math.min(0.5, Math.max(0.3, number(parsed.stationEfficiency, 0.5))),
      rig: ['none', 't1', 't2'].includes(String(parsed.rig))
        ? (parsed.rig as RigType)
        : DEFAULT_PARAMS.rig,
      security: ['high', 'low', 'null'].includes(String(parsed.security))
        ? (parsed.security as SecurityType)
        : DEFAULT_PARAMS.security,
      implant: [0, 0.01, 0.02, 0.04].includes(Number(parsed.implant)) ? Number(parsed.implant) : 0,
      standing: number(parsed.standing, 0),
      tax: Math.min(1, Math.max(0, number(parsed.tax, 0.05))),
      profileId: typeof parsed.profileId === 'string' ? parsed.profileId : MANUAL_PROFILE,
      // 旧数据没有这个标记：存的不是 manual 就说明当时是用户手选的
      profileChosen:
        typeof parsed.profileChosen === 'boolean'
          ? parsed.profileChosen
          : typeof parsed.profileId === 'string' && parsed.profileId !== MANUAL_PROFILE,
      manualLevels:
        parsed.manualLevels && typeof parsed.manualLevels === 'object' ? parsed.manualLevels : {},
      variant: ['all', 'raw', 'compressed'].includes(String(parsed.variant))
        ? (parsed.variant as Variant)
        : 'all',
    };
  } catch {
    return { ...DEFAULT_PARAMS };
  }
};

const readPriceBasis = (): PriceBasis => {
  if (typeof localStorage === 'undefined') {
    return 'sellBest';
  }
  try {
    const raw = localStorage.getItem(BASIS_STORAGE_KEY);
    return raw === 'buyBest' ? 'buyBest' : 'sellBest';
  } catch {
    return 'sellBest';
  }
};

const readStoredGroup = (): number | undefined => {
  if (typeof localStorage === 'undefined') return undefined;
  try {
    const value = Number(localStorage.getItem(GROUP_STORAGE_KEY));
    return Number.isInteger(value) && value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
};

type Mode = 'browse' | 'paste';
const readMode = (): Mode => {
  if (typeof localStorage === 'undefined') return 'browse';
  try {
    return localStorage.getItem(MODE_STORAGE_KEY) === 'paste' ? 'paste' : 'browse';
  } catch {
    return 'browse';
  }
};

const params = ref<StoredParams>(readStoredParams());
const mode = ref<Mode>(readMode());
const priceBasis = ref<PriceBasis>(readPriceBasis());

/** 已登录角色本机已读到的 ESI 技能（不发请求，只看已落库/已在内存的数据） */
const esiSkills = computed(() =>
  tokenStore.activeId ? characterStore.data[tokenStore.activeId]?.skills : undefined,
);

const skillSource = computed(() =>
  resolveSkillSource({
    activeCharacterId: tokenStore.activeId ?? undefined,
    chosenId: params.value.profileChosen ? params.value.profileId : undefined,
    profileIds: profileStore.characters.map((entry) => entry.id),
    hasEsiSkills: !!esiSkills.value,
  }),
);
const selectedProfile = computed(() =>
  skillSource.value.id === MANUAL_PROFILE
    ? undefined
    : profileStore.characters.find((entry) => entry.id === skillSource.value.id),
);
const onProfileChosen = (id: string) => {
  params.value.profileId = id;
  params.value.profileChosen = true;
};
const skillSourceLabel = computed(() => {
  const kind = skillSource.value.kind;
  const label = i18n.t(
    kind === 'esi'
      ? 'reprocess.sourceEsi'
      : kind === 'allV'
        ? 'reprocess.sourceAllV'
        : kind === 'profile'
          ? 'reprocess.sourceProfile'
          : 'reprocess.sourceManual',
  );
  return kind === 'esi' && selectedProfile.value
    ? `${label} · ${selectedProfile.value.name}`
    : label;
});

// 已登录且读过 ESI 技能、还没有对应档案时，用已读到的技能生成（只写本机，不发请求）
watch(
  () => [skillSource.value.needsEsiProfile, esiSkills.value] as const,
  async ([needs, skills]) => {
    const id = tokenStore.activeId;
    const name = tokenStore.activeCharacter?.name;
    if (needs && skills && id && name) {
      await profileStore.saveFromEsi(id, name, skills);
    }
  },
  { immediate: true },
);
const level = computed(() =>
  levelResolver(
    selectedProfile.value
      ? { preset: selectedProfile.value.preset, skills: selectedProfile.value.skills }
      : undefined,
    params.value.manualLevels,
  ),
);

/** NPC 站按声望算税，建筑用手填税率 */
const effectiveTax = computed(() =>
  params.value.facility === 'npc' ? npcStationTax(params.value.standing) : params.value.tax,
);
const taxPercent = computed({
  get: () => Math.round(effectiveTax.value * 10000) / 100,
  set: (value: number | null) => {
    params.value.tax = Math.min(1, Math.max(0, (value ?? 0) / 100));
  },
});

const yieldEstimated = computed(
  () =>
    isEstimated('reprocess.yield') ||
    isEstimated('reprocess.npcTax') ||
    (params.value.facility === 'npc'
      ? isEstimated('reprocess.npcTaxCurve')
      : isEstimated('reprocess.upwellModifiers')),
);

const groups = ref<Awaited<ReturnType<typeof listOreGroups>>>([]);
const selectedGroupId = ref<number | undefined>(readStoredGroup());
const items = ref<ReprocessItem[]>([]);
const stats = ref<Map<number, MarketStats>>(new Map());
const skillNames = ref<Map<number, string>>(new Map());
const loading = ref(true);
const error = ref<string>();

const kindLabel = (kind: 'ore' | 'ice' | 'moon') => i18n.t(`reprocess.kind.${kind}`);
const groupName = (group: { name: Localized }) => pickLocale(group.name, lang.value);

const groupOptions = computed(() =>
  [...groups.value]
    .sort(
      (a, b) =>
        a.kind.localeCompare(b.kind) || groupName(a).localeCompare(groupName(b), lang.value),
    )
    .map((group) => ({
      value: group.groupID,
      label: `${groupName(group)} · ${kindLabel(group.kind)}`,
    })),
);

const profileOptions = computed(() => [
  { value: MANUAL_PROFILE, label: i18n.t('reprocess.manualSkills') },
  ...profileStore.characters.map((entry) => ({ value: entry.id, label: entry.name })),
]);

const facilityOptions = computed(() => [
  { value: 'npc', label: i18n.t('reprocess.facilityNpc') },
  { value: 'athanor', label: i18n.t('reprocess.facilityAthanor') },
  { value: 'tatara', label: i18n.t('reprocess.facilityTatara') },
  { value: 'upwell', label: i18n.t('reprocess.facilityUpwell') },
]);

const stationEfficiencyOptions = [0.5, 0.4, 0.3].map((value) => ({
  value,
  label: `${Math.round(value * 100)}%`,
}));

const rigOptions = computed(() => [
  { value: 'none', label: i18n.t('reprocess.rigNone') },
  { value: 't1', label: i18n.t('reprocess.rigT1') },
  { value: 't2', label: i18n.t('reprocess.rigT2') },
]);

const securityOptions = computed(() => [
  { value: 'high', label: i18n.t('reprocess.securityHigh') },
  { value: 'low', label: i18n.t('reprocess.securityLow') },
  { value: 'null', label: i18n.t('reprocess.securityNull') },
]);

const implantOptions = computed(() => [
  { value: 0, label: i18n.t('reprocess.implantNone') },
  { value: 0.01, label: 'RX-801 (+1%)' },
  { value: 0.02, label: 'RX-802 (+2%)' },
  { value: 0.04, label: 'RX-804 (+4%)' },
]);

/** 手动输入时需要填的技能：Reprocessing、Reprocessing Efficiency 与当前列表里用到的具体精炼技能 */
const manualSkills = computed(() => {
  const ids = new Set<number>([REPROCESSING_SKILL_ID, REPROCESSING_EFFICIENCY_SKILL_ID]);
  for (const item of [...items.value, ...pasteItems.value.values()]) {
    if (item?.skillID !== undefined) ids.add(item.skillID);
  }
  // 技能名还没加载出来时先不渲染，避免露出 typeID 数字
  return [...ids]
    .filter((id) => skillNames.value.has(id))
    .map((id) => ({ id, name: skillNames.value.get(id)! }));
});

const setManualLevel = (skillID: number, value: number | null) => {
  params.value.manualLevels = {
    ...params.value.manualLevels,
    [skillID]: Math.min(5, Math.max(0, value ?? 0)),
  };
};

const priceOf = (typeID: number): number => {
  const entry = stats.value.get(typeID);
  if (!entry) {
    return 0;
  }
  return priceBasis.value === 'buyBest' ? entry.buy.best : entry.sell.best;
};

interface OreRow {
  typeID: number;
  name: string;
  compressed: boolean;
  yieldRatio: number;
  /** 没有价格（0 或没有挂单）时为 undefined */
  unitPrice: number | undefined;
  refinedValue: number;
  /** 原矿或任一产出材料缺价时为 undefined，不拿 0 去算差额 */
  diff: number | undefined;
  /** 缺价时为 unknown：不高亮、建议显示 — */
  advice: ReprocessAdvice;
  perM3: number;
}

const adviceText = (advice: ReprocessAdvice): string =>
  advice === 'refine'
    ? i18n.t('reprocess.adviceRefine')
    : advice === 'sell'
      ? i18n.t('reprocess.adviceSell')
      : advice === 'tie'
        ? i18n.t('reprocess.adviceTie')
        : '—';

/** 高亮更划算的一格；其余原样输出 */
const betterCell = (text: string, better: boolean) =>
  better ? h('span', { class: 'reprocess-better' }, text) : text;

const formatIsk = (value: number): string =>
  value.toLocaleString(lang.value, { maximumFractionDigits: 2 });

const NO_PRICE = '—';
const formatOptionalIsk = (value: number | undefined): string =>
  value === undefined ? NO_PRICE : formatIsk(value);

type SortOrder = 'ascend' | 'descend';
const sortState = ref<{ key: string; order: SortOrder }>();

const sortableTitle = (key: keyof OreRow) => ({
  key,
  sorter: true as const,
  sortOrder: sortState.value?.key === key ? sortState.value.order : (false as const),
});

const columns = computed(() => [
  {
    title: i18n.t('reprocess.column.ore'),
    ...sortableTitle('name'),
    render: (row: OreRow) => h(TypeLabel, { typeId: row.typeID, name: row.name }),
  },
  {
    title: i18n.t('reprocess.column.yield'),
    ...sortableTitle('yieldRatio'),
    render: (row: OreRow) => `${(row.yieldRatio * 100).toFixed(2)} %`,
  },
  {
    title: i18n.t('reprocess.column.unitPrice'),
    ...sortableTitle('unitPrice'),
    render: (row: OreRow) => betterCell(formatOptionalIsk(row.unitPrice), row.advice === 'sell'),
  },
  {
    title: i18n.t('reprocess.column.refinedValue'),
    ...sortableTitle('refinedValue'),
    render: (row: OreRow) => betterCell(formatIsk(row.refinedValue), row.advice === 'refine'),
  },
  {
    title: i18n.t('reprocess.column.diff'),
    ...sortableTitle('diff'),
    render: (row: OreRow) => formatOptionalIsk(row.diff),
  },
  {
    title: i18n.t('reprocess.column.advice'),
    key: 'advice',
    render: (row: OreRow) => adviceText(row.advice),
  },
  {
    title: i18n.t('reprocess.column.perM3'),
    ...sortableTitle('perM3'),
    render: (row: OreRow) => formatIsk(row.perM3),
  },
]);

const generalParams = computed<ReprocessParams>(() => ({
  facility: params.value.facility,
  stationEfficiency: params.value.stationEfficiency,
  rig: params.value.rig,
  security: params.value.security,
  reprocessing: level.value(REPROCESSING_SKILL_ID),
  efficiency: level.value(REPROCESSING_EFFICIENCY_SKILL_ID),
  oreProcessing: 0,
  implant: params.value.implant,
}));

/** 某个物品的产率：残骸只吃 Scrapmetal Processing，其余用通用公式加具体精炼技能 */
const yieldOfItem = (item: ReprocessItem): number =>
  item.kind === 'scrap'
    ? computeScrapYield({
        facility: params.value.facility,
        stationEfficiency: params.value.stationEfficiency,
        scrapmetal: level.value(SCRAPMETAL_SKILL_ID),
      })
    : computeYield({ ...generalParams.value, oreProcessing: level.value(item.skillID) });

const rows = computed<OreRow[]>(() =>
  items.value
    .filter(
      (item) =>
        params.value.variant === 'all' ||
        (params.value.variant === 'compressed') === item.compressed,
    )
    .map((item) => {
      const yieldRatio = yieldOfItem(item);
      const refinedValue = refinedValuePerUnit(
        item.materials,
        yieldRatio,
        item.portionSize,
        effectiveTax.value,
        priceOf,
      );
      const price = priceOf(item.typeID);
      const unitPrice = price > 0 ? price : undefined;
      const materialsPriced = item.materials.every(
        (material) => priceOf(material.materialTypeID) > 0,
      );
      const priced = unitPrice !== undefined && materialsPriced;
      return {
        typeID: item.typeID,
        name: pickLocale(item.type.name, lang.value),
        compressed: item.compressed,
        yieldRatio,
        unitPrice,
        refinedValue,
        diff: unitPrice !== undefined && materialsPriced ? refinedValue - unitPrice : undefined,
        advice: compareOptions(unitPrice ?? 0, refinedValue, !priced),
        perM3: item.volume > 0 ? refinedValue / item.volume : 0,
      };
    }),
);

/** 排序在这里做：缺价（undefined）无论升降序都排在最后 */
const sortedRows = computed<OreRow[]>(() => {
  const state = sortState.value;
  if (!state) return rows.value;
  const key = state.key as keyof OreRow;
  const sign = state.order === 'ascend' ? 1 : -1;
  return [...rows.value].sort((a, b) => {
    const left = a[key];
    const right = b[key];
    if (left === undefined && right === undefined) return 0;
    if (left === undefined) return 1;
    if (right === undefined) return -1;
    if (typeof left === 'string' && typeof right === 'string') {
      return sign * left.localeCompare(right, lang.value);
    }
    return sign * (Number(left) - Number(right));
  });
});

const onSorter = (sorter: { columnKey: string | number; order: SortOrder | false } | null) => {
  sortState.value =
    sorter && sorter.order ? { key: String(sorter.columnKey), order: sorter.order } : undefined;
};

// ---- 粘贴库存
const pasteText = ref('');
const pasteBusy = ref(false);
const pasteError = ref<string>();
/** 解析出的行（typeID + 数量），每次点“计算”重新生成 */
const pasteLines = ref<InventoryLine[]>([]);
const pasteItems = ref<Map<number, ReprocessItem | undefined>>(new Map());
const pasteNames = ref<Map<number, string>>(new Map());
const pasteUnrecognized = ref<string[]>([]);

const inventory = computed(() =>
  computeInventory(pasteLines.value, {
    items: pasteItems.value,
    yieldOf: yieldOfItem,
    priceOf,
    tax: effectiveTax.value,
  }),
);

const inventoryAdvice = computed(() =>
  compareOptions(
    inventory.value.directValue,
    inventory.value.refinedValue,
    inventory.value.missingPrices.length > 0,
  ),
);

const nameOf = (typeID: number) => pasteNames.value.get(typeID) ?? String(typeID);

const pasteUnrefinable = computed(() =>
  inventory.value.unrefinable.map((typeID) => nameOf(typeID)),
);
const missingNames = computed(() =>
  inventory.value.missingPrices.map((typeID) => nameOf(typeID)).join(', '),
);

interface InputRow {
  typeID: number;
  name: string;
  quantity: number;
  portions: number;
  leftover: number;
  yieldRatio: number;
}
interface OutputRow {
  typeID: number;
  name: string;
  quantity: number;
  unitPrice: number | undefined;
  value: number;
}

const inputRows = computed<InputRow[]>(() =>
  inventory.value.rows
    .filter((row) => row.item)
    .map((row) => ({
      typeID: row.typeID,
      name: nameOf(row.typeID),
      quantity: row.quantity,
      portions: row.portions,
      leftover: row.leftover,
      yieldRatio: row.yieldRatio,
    })),
);

const outputRows = computed<OutputRow[]>(() =>
  inventory.value.outputs.map((line) => ({
    typeID: line.typeID,
    name: nameOf(line.typeID),
    quantity: line.quantity,
    unitPrice: line.unitPrice > 0 ? line.unitPrice : undefined,
    value: line.value,
  })),
);

const inputColumns = computed(() => [
  {
    title: i18n.t('reprocess.column.item'),
    key: 'name',
    render: (row: InputRow) => h(TypeLabel, { typeId: row.typeID, name: row.name }),
  },
  {
    title: i18n.t('reprocess.column.quantity'),
    key: 'quantity',
    render: (row: InputRow) => formatIsk(row.quantity),
  },
  {
    title: i18n.t('reprocess.column.portions'),
    key: 'portions',
    render: (row: InputRow) => formatIsk(row.portions),
  },
  {
    title: i18n.t('reprocess.column.leftover'),
    key: 'leftover',
    render: (row: InputRow) => formatIsk(row.leftover),
  },
  {
    title: i18n.t('reprocess.column.yield'),
    key: 'yieldRatio',
    render: (row: InputRow) => `${(row.yieldRatio * 100).toFixed(2)} %`,
  },
]);

const outputColumns = computed(() => [
  {
    title: i18n.t('reprocess.column.material'),
    key: 'name',
    render: (row: OutputRow) => h(TypeLabel, { typeId: row.typeID, name: row.name }),
  },
  {
    title: i18n.t('reprocess.column.quantity'),
    key: 'quantity',
    render: (row: OutputRow) => formatIsk(row.quantity),
  },
  {
    title: i18n.t('reprocess.column.unitPrice'),
    key: 'unitPrice',
    render: (row: OutputRow) => formatOptionalIsk(row.unitPrice),
  },
  {
    title: i18n.t('reprocess.column.subtotal'),
    key: 'value',
    render: (row: OutputRow) => formatIsk(row.value),
  },
]);

const runPaste = async () => {
  pasteBusy.value = true;
  pasteError.value = undefined;
  try {
    const { lines } = parseLines(pasteText.value);
    const unrecognized: string[] = [];
    const resolved: InventoryLine[] = [];
    const nameCache = new Map<string, number | undefined>();

    for (const line of lines) {
      if (line.error || !line.name) {
        unrecognized.push(line.raw);
        continue;
      }
      const key = line.name.toLowerCase();
      if (!nameCache.has(key)) {
        nameCache.set(key, await findTypeByExactName(line.name));
      }
      const typeID = nameCache.get(key);
      if (typeID === undefined) {
        unrecognized.push(line.raw);
        continue;
      }
      resolved.push({ typeID, quantity: line.quantity ?? 1 });
    }

    const merged = mergeInventoryLines(resolved).slice(0, MAX_PASTE_ITEMS);
    const compressedMap = await getCompressedTypeMap().catch(() => new Map<number, number>());
    const compressedIds = new Set(compressedMap.values());
    const loaded = await Promise.all(
      merged.map((line) => loadReprocessItem(line.typeID, compressedIds)),
    );
    const nextItems = new Map<number, ReprocessItem | undefined>();
    merged.forEach((line, index) => nextItems.set(line.typeID, loaded[index]));

    const nextNames = new Map<number, string>();
    await Promise.all(
      merged.map(async (line) => {
        const type =
          loaded[merged.indexOf(line)]?.type ?? (await getType(line.typeID).catch(() => undefined));
        if (type) nextNames.set(line.typeID, pickLocale(type.name, lang.value));
      }),
    );

    pasteItems.value = nextItems;
    pasteNames.value = nextNames;
    pasteUnrecognized.value = unrecognized;
    pasteLines.value = merged;
    await Promise.all([loadPrices(), loadSkillNames()]);
    await loadMaterialNames();
  } catch (err) {
    pasteError.value = err instanceof Error ? err.message : String(err);
  } finally {
    pasteBusy.value = false;
  }
};

/** 产出材料的名字（三钛等）也要能显示 */
const loadMaterialNames = async () => {
  const next = new Map(pasteNames.value);
  const ids = new Set<number>();
  for (const item of pasteItems.value.values()) {
    for (const material of item?.materials ?? []) ids.add(material.materialTypeID);
  }
  await Promise.all(
    [...ids]
      .filter((id) => !next.has(id))
      .map(async (id) => {
        const type = await getType(id).catch(() => undefined);
        if (type) next.set(id, pickLocale(type.name, lang.value));
      }),
  );
  pasteNames.value = next;
};

const loadPrices = async () => {
  const typeIds = new Set<number>();
  for (const item of [...items.value, ...pasteItems.value.values()]) {
    if (!item) continue;
    typeIds.add(item.typeID);
    for (const material of item.materials) {
      typeIds.add(material.materialTypeID);
    }
  }

  if (typeIds.size === 0) {
    stats.value = new Map();
    return;
  }

  stats.value = await getMarketStatsBatch(marketStore.location, [...typeIds]).catch(
    () => new Map<number, MarketStats>(),
  );
};

const loadSkillNames = async () => {
  const ids = [REPROCESSING_SKILL_ID, REPROCESSING_EFFICIENCY_SKILL_ID];
  for (const item of [...items.value, ...pasteItems.value.values()]) {
    if (item?.skillID !== undefined) ids.push(item.skillID);
  }
  const next = new Map(skillNames.value);
  await Promise.all(
    [...new Set(ids)]
      .filter((id) => !next.has(id))
      .map(async (id) => {
        const type = await getType(id).catch(() => undefined);
        if (type) next.set(id, pickLocale(type.name, lang.value));
      }),
  );
  skillNames.value = next;
};

const loadOres = async () => {
  loading.value = true;
  error.value = undefined;
  items.value = [];

  try {
    const groupId = selectedGroupId.value;
    if (groupId === undefined) {
      return;
    }
    items.value = await loadGroupItems(groupId);
    await Promise.all([loadPrices(), loadSkillNames()]);
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};

const loadGroups = async () => {
  try {
    groups.value = await listOreGroups();
    if (
      selectedGroupId.value === undefined ||
      !groups.value.some((g) => g.groupID === selectedGroupId.value)
    ) {
      // 默认 Veldspar；没有就取第一个普通矿分组，再不行取列表第一项
      selectedGroupId.value =
        groups.value.find((g) => g.groupID === DEFAULT_GROUP_ID)?.groupID ??
        groups.value.find((g) => g.kind === 'ore')?.groupID ??
        groupOptions.value[0]?.value;
    } else {
      await loadOres();
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
    loading.value = false;
  }
};

const savePriceBasis = (next: PriceBasis) => {
  priceBasis.value = next;
  try {
    localStorage.setItem(BASIS_STORAGE_KEY, next);
  } catch {
    // 忽略存储错误
  }
};

const saveGroup = (next: number | null) => {
  try {
    if (next !== null) localStorage.setItem(GROUP_STORAGE_KEY, String(next));
  } catch {
    // 忽略存储错误
  }
};

const saveMode = (next: Mode) => {
  try {
    localStorage.setItem(MODE_STORAGE_KEY, next);
  } catch {
    // 忽略存储错误
  }
};

watch(selectedGroupId, () => {
  void loadOres();
});

watch(
  () => [marketStore.mode, marketStore.hubKey, marketStore.regionId],
  () => {
    if (items.value.length > 0 || pasteItems.value.size > 0) {
      void loadPrices();
    }
  },
);

watch(
  params,
  () => {
    try {
      localStorage.setItem(PARAMS_STORAGE_KEY, JSON.stringify(params.value));
    } catch {
      // 忽略存储错误
    }
  },
  { deep: true },
);

onMounted(() => {
  // 只读本机已落库的角色数据，不发请求（刷新由角色页按限流处理）
  if (tokenStore.activeId) void characterStore.load(tokenStore.activeId);
  void loadGroups();
});
</script>

<style scoped>
.spacer {
  flex: 1;
}

.reprocess-body {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}

.reprocess-controls {
  display: flex;
  align-items: center;
  gap: var(--s4);
  flex-wrap: wrap;
}

.reprocess-group {
  width: 240px;
}

.reprocess-params {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: var(--s3) var(--s4);
}

.reprocess-field {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}

.reprocess-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}

.reprocess-warn {
  color: var(--warn);
}

.reprocess-h {
  margin: 0;
  font-size: var(--t-md);
}

.reprocess-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: var(--s3) var(--s4);
}

.reprocess-stat {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}

.reprocess-stat strong {
  font-size: var(--t-lg);
  color: var(--text);
}

.reprocess-stat-better {
  padding: var(--s2) var(--s3);
  border-radius: 6px;
  background: var(--ok-soft);
}

.reprocess-stat-better strong {
  font-weight: 700;
  color: var(--ok);
}

.reprocess-stat .gain {
  color: var(--ok);
}

.reprocess-stat .loss {
  color: var(--danger);
}

@media (max-width: 600px) {
  .reprocess-group {
    width: 100%;
  }

  .reprocess-controls {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>

<style>
/* 渲染函数生成的单元格不带 scoped 标记，所以这里用全局样式 */
.reprocess-better {
  display: inline-block;
  padding: 0 var(--s2);
  border-radius: 4px;
  font-weight: 700;
  color: var(--ok);
  background: var(--ok-soft);
}
</style>
