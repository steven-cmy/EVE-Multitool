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
        <n-select
          v-model:value="selectedGroupId"
          :options="groupOptions"
          size="small"
          filterable
          class="reprocess-group"
        />

        <n-radio-group v-model:value="params.variant" size="small">
          <n-radio-button value="all">{{ i18n.t('reprocess.variantAll') }}</n-radio-button>
          <n-radio-button value="raw">{{ i18n.t('reprocess.variantRaw') }}</n-radio-button>
          <n-radio-button value="compressed">{{ i18n.t('reprocess.variantCompressed') }}</n-radio-button>
        </n-radio-group>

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
          <n-select v-model:value="params.profileId" :options="profileOptions" size="small" />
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

      <n-skeleton v-if="loading" text :repeat="5" />
      <n-alert v-else-if="error" type="error" :title="i18n.t('types.loadFailed')">
        {{ error }}
      </n-alert>
      <n-data-table
        v-else
        :columns="columns"
        :data="rows"
        :scroll-x="760"
        :row-key="(row: OreRow) => row.typeID"
        size="small"
        :bordered="false"
        :single-line="false"
      />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, h, onMounted, ref, watch } from 'vue';
import TypeLabel from '@/components/Type/TypeLabel.vue';
import { useI18n } from 'vue-i18n';
import { getMarketStatsBatch, type MarketStats } from '@/api/market';
import { getType, pickLocale, type Localized } from '@/api/sde';
import MarketLocationPicker from '@/components/Market/MarketLocationPicker.vue';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useMarketStore } from '@/stores/MarketStore';
import { useProfileStore } from '@/stores/ProfileStore';
import { isEstimated } from '@/tools/industry/formulaSources';
import { loadGroupItems, listOreGroups, type ReprocessItem } from '@/tools/reprocess/data';
import { levelResolver } from '@/tools/reprocess/skills';
import {
  REPROCESSING_EFFICIENCY_SKILL_ID,
  REPROCESSING_SKILL_ID,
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
const MANUAL_PROFILE = 'manual';

const i18n = useI18n();
const langStore = useLanguageStore();
const marketStore = useMarketStore();
const profileStore = useProfileStore();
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

const params = ref<StoredParams>(readStoredParams());
const priceBasis = ref<PriceBasis>(readPriceBasis());

const selectedProfile = computed(() =>
  params.value.profileId === MANUAL_PROFILE
    ? undefined
    : profileStore.characters.find((entry) => entry.id === params.value.profileId),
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
  () => isEstimated('reprocess.yield') || isEstimated('reprocess.npcTax'),
);

const groups = ref<Awaited<ReturnType<typeof listOreGroups>>>([]);
const selectedGroupId = ref<number>();
const items = ref<ReprocessItem[]>([]);
const stats = ref<Map<number, MarketStats>>(new Map());
const skillNames = ref<Map<number, string>>(new Map());
const loading = ref(true);
const error = ref<string>();

const kindLabel = (kind: 'ore' | 'ice' | 'moon') => i18n.t(`reprocess.kind.${kind}`);
const groupName = (group: { name: Localized }) =>
  pickLocale(group.name, lang.value);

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
  for (const item of items.value) {
    if (item.skillID !== undefined) ids.add(item.skillID);
  }
  return [...ids].map((id) => ({ id, name: skillNames.value.get(id) ?? String(id) }));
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
  unitPrice: number;
  refinedValue: number;
  diff: number;
  perM3: number;
}

const formatIsk = (value: number): string =>
  value.toLocaleString(lang.value, { maximumFractionDigits: 2 });

const columns = computed(() => [
  {
    title: i18n.t('reprocess.column.ore'),
    key: 'name',
    sorter: (a: OreRow, b: OreRow) => a.name.localeCompare(b.name),
    render: (row: OreRow) => h(TypeLabel, { typeId: row.typeID, name: row.name }),
  },
  {
    title: i18n.t('reprocess.column.yield'),
    key: 'yieldRatio',
    sorter: (a: OreRow, b: OreRow) => a.yieldRatio - b.yieldRatio,
    render: (row: OreRow) => `${(row.yieldRatio * 100).toFixed(2)} %`,
  },
  {
    title: i18n.t('reprocess.column.unitPrice'),
    key: 'unitPrice',
    sorter: (a: OreRow, b: OreRow) => a.unitPrice - b.unitPrice,
    render: (row: OreRow) => formatIsk(row.unitPrice),
  },
  {
    title: i18n.t('reprocess.column.refinedValue'),
    key: 'refinedValue',
    sorter: (a: OreRow, b: OreRow) => a.refinedValue - b.refinedValue,
    render: (row: OreRow) => formatIsk(row.refinedValue),
  },
  {
    title: i18n.t('reprocess.column.diff'),
    key: 'diff',
    sorter: (a: OreRow, b: OreRow) => a.diff - b.diff,
    render: (row: OreRow) => formatIsk(row.diff),
  },
  {
    title: i18n.t('reprocess.column.perM3'),
    key: 'perM3',
    sorter: (a: OreRow, b: OreRow) => a.perM3 - b.perM3,
    render: (row: OreRow) => formatIsk(row.perM3),
  },
]);

const rows = computed<OreRow[]>(() => {
  const generalParams: ReprocessParams = {
    facility: params.value.facility,
    stationEfficiency: params.value.stationEfficiency,
    rig: params.value.rig,
    security: params.value.security,
    reprocessing: level.value(REPROCESSING_SKILL_ID),
    efficiency: level.value(REPROCESSING_EFFICIENCY_SKILL_ID),
    oreProcessing: 0,
    implant: params.value.implant,
  };
  return items.value
    .filter(
      (item) =>
        params.value.variant === 'all' ||
        (params.value.variant === 'compressed') === item.compressed,
    )
    .map((item) => {
      const yieldRatio = computeYield({
        ...generalParams,
        oreProcessing: level.value(item.skillID),
      });
      const refinedValue = refinedValuePerUnit(
        item.materials,
        yieldRatio,
        item.portionSize,
        effectiveTax.value,
        priceOf,
      );
      const unitPrice = priceOf(item.typeID);
      return {
        typeID: item.typeID,
        name: pickLocale(item.type.name, lang.value),
        compressed: item.compressed,
        yieldRatio,
        unitPrice,
        refinedValue,
        diff: refinedValue - unitPrice,
        perM3: item.volume > 0 ? refinedValue / item.volume : 0,
      };
    });
});

const loadPrices = async () => {
  const typeIds = new Set<number>();
  for (const item of items.value) {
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
  for (const item of items.value) {
    if (item.skillID !== undefined) ids.push(item.skillID);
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
    if (selectedGroupId.value === undefined || !groups.value.some((g) => g.groupID === selectedGroupId.value)) {
      const first = groupOptions.value[0];
      selectedGroupId.value = first?.value;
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

watch(selectedGroupId, () => {
  void loadOres();
});

watch(
  () => [marketStore.mode, marketStore.hubKey, marketStore.regionId],
  () => {
    if (items.value.length > 0) {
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
