<template>
  <section class="mining-setup">
    <n-skeleton v-if="loading" text :repeat="3" />
    <n-alert v-else-if="error" type="error" :title="$t('types.loadFailed')">{{ error }}</n-alert>
    <template v-else>
      <div class="mining-params">
        <label class="mining-field">
          <span>{{ $t('reprocess.character') }}</span>
          <n-select
            :value="skillSource.id"
            :options="profileOptions"
            size="small"
            @update:value="onProfileChosen"
          />
        </label>
        <label class="mining-field">
          <span>{{ $t('mining.setup.ship') }}</span>
          <n-select v-model:value="shipId" :options="shipOptions" size="small" filterable />
        </label>
        <label class="mining-field">
          <span>{{ $t('mining.setup.module') }}</span>
          <n-select v-model:value="moduleId" :options="moduleOptions" size="small" filterable />
        </label>
        <label class="mining-field">
          <span>{{ $t('mining.setup.count') }} (≤ {{ limit }})</span>
          <n-input-number
            :value="count"
            :min="0"
            :max="limit"
            :precision="0"
            size="small"
            @update:value="(value: number | null) => (setup.count = value ?? undefined)"
          />
        </label>
        <label v-if="hasCrystals" class="mining-field">
          <span>{{ $t('mining.setup.crystal') }}</span>
          <n-select v-model:value="setup.crystal" :options="crystalOptions" size="small" filterable />
        </label>
        <label class="mining-field">
          <span>{{ $t('mining.setup.upgrade') }}</span>
          <n-select v-model:value="upgradeId" :options="upgradeOptions" size="small" filterable />
        </label>
        <label v-if="upgradeId" class="mining-field">
          <span>{{ $t('mining.setup.upgradeCount') }}</span>
          <n-input-number v-model:value="setup.upgradeCount" :min="0" :max="5" :precision="0" size="small" />
        </label>
        <label class="mining-field">
          <span>{{ $t('mining.setup.implant') }}</span>
          <n-select v-model:value="setup.implantMain" :options="mainImplantOptions" size="small" />
        </label>
        <label class="mining-field">
          <span>{{ $t('mining.setup.implantMichi') }}</span>
          <n-select v-model:value="setup.implantMichi" :options="michiOptions" size="small" />
        </label>
        <label class="mining-field">
          <span>{{ $t('mining.setup.burst') }}</span>
          <n-select v-model:value="setup.burst" :options="burstOptions" size="small" />
        </label>
        <label v-if="setup.burst !== 'none'" class="mining-field">
          <span>{{ $t('mining.setup.burstStrength') }}</span>
          <n-input-number v-model:value="setup.burstStrength" :min="0.1" :max="5" :step="0.05" size="small" />
        </label>
        <label class="mining-field">
          <span>{{ $t('mining.setup.extra') }}</span>
          <n-input-number v-model:value="setup.extraM3PerHour" :min="0" :precision="0" size="small" />
        </label>
        <label v-if="!ship?.value.miningHold" class="mining-field">
          <span>{{ $t('mining.setup.hold') }}</span>
          <n-input-number v-model:value="setup.manualHold" :min="0" :precision="0" size="small" />
        </label>
        <label class="mining-field">
          <span>{{ $t('mining.setup.roundTrip') }}</span>
          <n-input-number v-model:value="setup.roundTripMinutes" :min="0" :precision="1" size="small" />
        </label>
        <label class="mining-field">
          <span>{{ $t('mining.setup.haul') }}</span>
          <n-input-number v-model:value="setup.haulCapacity" :min="0" :precision="0" size="small" />
        </label>
      </div>

      <p class="mining-note mining-source">
        <n-tag size="small" :bordered="false" :type="skillSource.kind === 'esi' ? 'success' : 'default'">
          {{ $t('reprocess.skillSource') }}：{{ skillSourceLabel }}
        </n-tag>
        <template v-if="skillSource.kind === 'allV'">
          {{ skillSource.needsImport ? $t('reprocess.needImport') : $t('reprocess.notLoggedAllV') }}
          <router-link v-if="skillSource.needsImport" to="/character">{{ $t('reprocess.goCharacter') }}</router-link>
        </template>
        <n-tag size="small" type="warning" :bordered="false">{{ $t('mining.setup.estimated') }}</n-tag>
      </p>

      <div v-if="!selectedProfile" class="mining-params">
        <label v-for="skill in manualSkills" :key="skill.id" class="mining-field">
          <span>{{ skill.name }}</span>
          <n-input-number
            :value="setup.manualLevels[skill.id] ?? 5"
            :min="0"
            :max="5"
            size="small"
            @update:value="(value: number | null) => setManualLevel(skill.id, value)"
          />
        </label>
      </div>

      <p v-for="warning in warnings" :key="warning" class="mining-note mining-warn">{{ warning }}</p>

      <div v-if="summary" class="mining-summary">
        <div class="mining-stat">
          <span>{{ $t('mining.setup.cycle') }}</span>
          <strong>{{ summary.cycleSeconds.toFixed(2) }} s</strong>
        </div>
        <div class="mining-stat">
          <span>{{ $t('mining.setup.cycleYield') }}</span>
          <strong>{{ summary.cycleYield.toFixed(1) }} m³</strong>
        </div>
        <div class="mining-stat">
          <span>{{ $t('mining.setup.m3PerHour') }}</span>
          <strong>{{ Math.round(summary.m3PerHour).toLocaleString() }} m³</strong>
        </div>
        <div v-if="summary.utilisation < 1" class="mining-stat">
          <span>{{ $t('mining.setup.effective') }}</span>
          <strong>
            {{ Math.round(summary.effectiveM3PerHour).toLocaleString() }} m³ ·
            {{ (summary.utilisation * 100).toFixed(0) }}%
          </strong>
        </div>
        <div class="mining-stat">
          <span>{{ $t('mining.setup.waste') }}</span>
          <strong>{{ summary.wasteProbability.toFixed(1) }}% · ×{{ summary.rockPerCollected.toFixed(2) }}</strong>
        </div>
        <div v-if="summary.holdFillSeconds !== undefined" class="mining-stat">
          <span>{{ $t('mining.setup.holdFill') }}</span>
          <strong>{{ formatJobDuration(summary.holdFillSeconds) }}</strong>
        </div>
      </div>
      <p v-if="summary" class="mining-note">{{ $t('mining.setup.note') }}</p>
    </template>
  </section>
</template>

<script lang="ts">
import type { OreMining } from '@/tools/mining/setup';
import type { MinerKind } from '@/tools/mining/catalog';

/** 把配置交给矿石表：对每种矿石算采矿结果（晶体按矿石匹配），以及舱和运输船容量 */
export interface MiningRate {
  kind: MinerKind;
  mine: (ore: { typeID: number; groupID: number }) => OreMining;
  holdCapacity: number | undefined;
  haulCapacity: number | undefined;
  /** 晶体名称，用于表格里显示 */
  crystalName: (typeID: number) => string;
}
import { reactive } from 'vue';
import type { BurstId } from '@/tools/harvest/catalog';
import { MANUAL_SOURCE_ID } from '@/tools/reprocess/skills';

const STORAGE_KEY = 'mining-setup-v1';

export interface Setup {
  profileId: string;
  profileChosen: boolean;
  manualLevels: Record<number, number>;
  /** 采矿与冰各记一艘船：冰采集器只有少数舰船装得上 */
  shipOre: number;
  shipIce: number;
  moduleOre: number | undefined;
  moduleIce: number | undefined;
  /** undefined＝按舰船槽位能装的最多个数 */
  count: number | undefined;
  /** 'auto'、'none' 或晶体 typeID */
  crystal: CrystalChoice;
  upgradeOre: number;
  upgradeIce: number;
  upgradeCount: number;
  implantMain: number;
  implantMichi: number;
  burst: BurstId;
  burstStrength: number;
  extraM3PerHour: number;
  manualHold: number | undefined;
  roundTripMinutes: number;
  haulCapacity: number;
}

const DEFAULT_SETUP: Setup = {
  profileId: MANUAL_SOURCE_ID,
  profileChosen: false,
  manualLevels: {},
  shipOre: 22544, // Hulk
  shipIce: 37135, // Endurance
  moduleOre: undefined,
  moduleIce: undefined,
  count: undefined,
  crystal: 'auto',
  upgradeOre: 0,
  upgradeIce: 0,
  upgradeCount: 2,
  implantMain: 0,
  implantMichi: 0,
  burst: 'none',
  burstStrength: 1,
  extraM3PerHour: 0,
  manualHold: undefined,
  roundTripMinutes: 0,
  haulCapacity: 0,
};

const readSetup = (): Setup => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<Setup> | null;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_SETUP, manualLevels: {} };
    const num = (value: unknown, fallback: number) =>
      value !== null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : fallback;
    const optional = (value: unknown) =>
      value !== undefined && value !== null && Number.isFinite(Number(value)) && Number(value) > 0
        ? Number(value)
        : undefined;
    return {
      profileId: typeof parsed.profileId === 'string' ? parsed.profileId : MANUAL_SOURCE_ID,
      profileChosen: parsed.profileChosen === true,
      manualLevels:
        parsed.manualLevels && typeof parsed.manualLevels === 'object' ? parsed.manualLevels : {},
      shipOre: num(parsed.shipOre, DEFAULT_SETUP.shipOre),
      shipIce: num(parsed.shipIce, DEFAULT_SETUP.shipIce),
      moduleOre: optional(parsed.moduleOre),
      moduleIce: optional(parsed.moduleIce),
      count: optional(parsed.count),
      crystal:
        parsed.crystal === 'none' || parsed.crystal === 'auto'
          ? parsed.crystal
          : (optional(parsed.crystal) ?? 'auto'),
      upgradeOre: num(parsed.upgradeOre, 0),
      upgradeIce: num(parsed.upgradeIce, 0),
      upgradeCount: Math.min(5, Math.max(0, num(parsed.upgradeCount, 2))),
      implantMain: num(parsed.implantMain, 0),
      implantMichi: num(parsed.implantMichi, 0),
      burst: ['none', 'optimization'].includes(String(parsed.burst)) ? (parsed.burst as BurstId) : 'none',
      burstStrength: Math.min(5, Math.max(0.1, num(parsed.burstStrength, 1))),
      extraM3PerHour: Math.max(0, num(parsed.extraM3PerHour, 0)),
      manualHold: optional(parsed.manualHold),
      roundTripMinutes: Math.max(0, num(parsed.roundTripMinutes, 0)),
      haulCapacity: Math.max(0, num(parsed.haulCapacity, 0)),
    };
  } catch {
    return { ...DEFAULT_SETUP, manualLevels: {} };
  }
};


// 矿石与冰可能同时显示，两个面板共用同一份配置，避免互相覆盖本地存储
let shared: Setup | undefined;
const sharedSetup = (): Setup => (shared ??= reactive<Setup>(readSetup()) as Setup);
</script>

<script setup lang="ts">
import { computed, onMounted, ref, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { getType, pickLocale, type Localized } from '@/api/sde';
import { formatJobDuration } from '@/components/Industry/format';
import { useCharacterStore } from '@/stores/CharacterStore';
import { useLanguageStore } from '@/stores/LanguageStore';
import { useProfileStore } from '@/stores/ProfileStore';
import { useTokenStore } from '@/stores/TokenStore';
import { SKILL, canFitModule, type MiningImplant } from '@/tools/mining/catalog';
import {
  loadCrystals,
  loadMiningCatalog,
  loadOreSet,
  type MiningCatalog,
  type OreSet,
} from '@/tools/mining/data';
import {
  meetsRequirements,
  mineOre,
  type CrystalCandidate,
  type CrystalChoice,
  type SetupInput,
} from '@/tools/mining/setup';
import { levelResolver, resolveSkillSource } from '@/tools/reprocess/skills';

const props = defineProps({
  kind: { type: String as PropType<MinerKind>, required: true },
});
const rate = defineModel<MiningRate | undefined>('rate');

const i18n = useI18n();
const langStore = useLanguageStore();
const profileStore = useProfileStore();
const tokenStore = useTokenStore();
const characterStore = useCharacterStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const NO_SHIP = 0;
const DEFAULT_SLOTS = 8;

const setup = sharedSetup();
watch(
  setup,
  () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(setup));
    } catch {
      // 忽略存储错误
    }
  },
  { deep: true },
);

const loading = ref(true);
const error = ref<string>();
const catalog = ref<MiningCatalog>({
  modules: [],
  crystals: [],
  upgrades: [],
  implants: [],
  ships: [],
  skillBonus: { mining: 5, astrogeology: 5, iceHarvesting: -5 },
});
const oreSets = ref<Map<number, OreSet | undefined>>(new Map());
const skillNames = ref<Map<number, string>>(new Map());

const name = (value: Localized) => pickLocale(value, lang.value);

// ---- 技能来源（与精炼页一致：已登录取角色技能，未登录按全 V，也可手输） ----
const esiSkills = computed(() =>
  tokenStore.activeId ? characterStore.data[tokenStore.activeId]?.skills : undefined,
);
const skillSource = computed(() =>
  resolveSkillSource({
    activeCharacterId: tokenStore.activeId ?? undefined,
    chosenId: setup.profileChosen ? setup.profileId : undefined,
    profileIds: profileStore.characters.map((entry) => entry.id),
    hasEsiSkills: !!esiSkills.value,
  }),
);
const selectedProfile = computed(() =>
  skillSource.value.id === MANUAL_SOURCE_ID
    ? undefined
    : profileStore.characters.find((entry) => entry.id === skillSource.value.id),
);
const onProfileChosen = (id: string) => {
  setup.profileId = id;
  setup.profileChosen = true;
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
  return kind === 'esi' && selectedProfile.value ? `${label} · ${selectedProfile.value.name}` : label;
});
watch(
  () => [skillSource.value.needsEsiProfile, esiSkills.value] as const,
  async ([needs, skills]) => {
    const id = tokenStore.activeId;
    const characterName = tokenStore.activeCharacter?.name;
    if (needs && skills && id && characterName) {
      await profileStore.saveFromEsi(id, characterName, skills);
    }
  },
  { immediate: true },
);

const level = computed(() =>
  levelResolver(
    selectedProfile.value
      ? { preset: selectedProfile.value.preset, skills: selectedProfile.value.skills }
      : undefined,
    setup.manualLevels,
  ),
);

const profileOptions = computed(() => [
  { value: MANUAL_SOURCE_ID, label: i18n.t('reprocess.manualSkills') },
  ...profileStore.characters.map((entry) => ({ value: entry.id, label: entry.name })),
]);

// ---- 选项 ----
const shipId = computed({
  get: () => (props.kind === 'ice' ? setup.shipIce : setup.shipOre),
  set: (value: number) => {
    if (props.kind === 'ice') setup.shipIce = value;
    else setup.shipOre = value;
  },
});
const ship = computed(() => catalog.value.ships.find((entry) => entry.value.typeID === shipId.value));
const shipOptions = computed(() => [
  { value: NO_SHIP, label: i18n.t('mining.setup.noShip') },
  ...catalog.value.ships.map((entry) => ({ value: entry.value.typeID, label: name(entry.name) })),
]);

/** 当前类型（采矿 / 冰）下，这艘船装得上的矿机 */
const fittingModules = computed(() =>
  catalog.value.modules.filter(
    (entry) =>
      entry.value.kind === props.kind &&
      (!ship.value || canFitModule(entry.value, ship.value.value)),
  ),
);
const moduleOptions = computed(() =>
  fittingModules.value.map((entry) => ({ value: entry.value.typeID, label: name(entry.name) })),
);
const moduleId = computed({
  get: () => {
    const stored = props.kind === 'ice' ? setup.moduleIce : setup.moduleOre;
    return fittingModules.value.some((entry) => entry.value.typeID === stored)
      ? stored
      : fittingModules.value[fittingModules.value.length - 1]?.value.typeID;
  },
  set: (value: number | undefined) => {
    if (props.kind === 'ice') setup.moduleIce = value;
    else setup.moduleOre = value;
  },
});
const selectedModule = computed(() =>
  fittingModules.value.find((entry) => entry.value.typeID === moduleId.value),
);

const crystalCandidates = computed<(CrystalCandidate & { name: Localized })[]>(() => {
  const module = selectedModule.value?.value;
  if (!module || module.chargeGroups.length === 0) return [];
  return catalog.value.crystals
    .filter((entry) => module.chargeGroups.includes(entry.value.groupID))
    .map((entry) => ({
      crystal: entry.value,
      name: entry.name,
      ores: entry.value.typeListID === undefined ? undefined : oreSets.value.get(entry.value.typeListID),
    }));
});
const hasCrystals = computed(() => props.kind === 'ore' && crystalCandidates.value.length > 0);
const crystalOptions = computed(() => [
  { value: 'auto', label: i18n.t('mining.setup.crystalAuto') },
  { value: 'none', label: i18n.t('mining.setup.crystalNone') },
  ...crystalCandidates.value.map((entry) => ({ value: entry.crystal.typeID, label: name(entry.name) })),
]);
const crystalNames = computed(
  () => new Map(crystalCandidates.value.map((entry) => [entry.crystal.typeID, name(entry.name)])),
);

const upgradesOfKind = computed(() => catalog.value.upgrades.filter((entry) => entry.value.kind === props.kind));
const upgradeOptions = computed(() => [
  { value: 0, label: i18n.t('mining.setup.upgradeNone') },
  ...upgradesOfKind.value.map((entry) => ({
    value: entry.value.typeID,
    label: `${name(entry.name)} (${entry.value.percent > 0 ? '+' : ''}${entry.value.percent}%)`,
  })),
]);
const upgradeId = computed({
  get: () => {
    const stored = props.kind === 'ice' ? setup.upgradeIce : setup.upgradeOre;
    return upgradesOfKind.value.some((entry) => entry.value.typeID === stored) ? stored : 0;
  },
  set: (value: number) => {
    if (props.kind === 'ice') setup.upgradeIce = value;
    else setup.upgradeOre = value;
  },
});
const selectedUpgrade = computed(() =>
  upgradesOfKind.value.find((entry) => entry.value.typeID === upgradeId.value),
);

const implantLabel = (entry: { value: MiningImplant; name: Localized }) => {
  const percent = entry.value.yieldPercent || entry.value.durationPercent;
  return `${name(entry.name)} (${percent > 0 ? '+' : ''}${percent}%)`;
};
const slotImplants = (slot: number) =>
  catalog.value.implants.filter(
    (entry) =>
      entry.value.slot === slot &&
      (props.kind === 'ice' ? entry.value.durationPercent !== 0 : entry.value.yieldPercent !== 0),
  );
const mainImplantOptions = computed(() => [
  { value: 0, label: i18n.t('mining.setup.implantNone') },
  ...slotImplants(10).map((entry) => ({ value: entry.value.typeID, label: implantLabel(entry) })),
]);
const michiOptions = computed(() => [
  { value: 0, label: i18n.t('mining.setup.implantNone') },
  ...slotImplants(7).map((entry) => ({ value: entry.value.typeID, label: implantLabel(entry) })),
]);
const chosenImplants = computed<MiningImplant[]>(() =>
  [setup.implantMain, setup.implantMichi]
    .map((id) => catalog.value.implants.find((entry) => entry.value.typeID === id)?.value)
    .filter((entry): entry is MiningImplant => !!entry)
    .filter((entry) => (props.kind === 'ice' ? entry.durationPercent !== 0 : entry.yieldPercent !== 0)),
);

const burstOptions = computed(() => [
  { value: 'none', label: i18n.t('mining.setup.burstNone') },
  { value: 'optimization', label: i18n.t('mining.setup.burstOptimization') },
]);

// ---- 计算 ----
const slots = computed(() => (ship.value ? ship.value.value.hiSlots : undefined));
const limit = computed(() => Math.max(0, Math.floor(slots.value ?? DEFAULT_SLOTS)));
const count = computed(() => Math.min(setup.count ?? limit.value, limit.value));
const holdCapacity = computed(() => ship.value?.value.miningHold ?? setup.manualHold);
const moduleUsable = computed(
  () => !!selectedModule.value && meetsRequirements(selectedModule.value.value.requirements, level.value),
);

const input = computed<SetupInput | undefined>(() => {
  const module = selectedModule.value?.value;
  if (!module) return undefined;
  return {
    module,
    moduleCount: moduleUsable.value ? count.value : 0,
    ship: ship.value?.value,
    level: level.value,
    skillBonus: catalog.value.skillBonus,
    crystals: crystalCandidates.value,
    crystalChoice: setup.crystal,
    upgrade: selectedUpgrade.value?.value,
    upgradeCount: setup.upgradeCount,
    implants: chosenImplants.value,
    burst: setup.burst,
    burstStrength: setup.burstStrength,
    extraM3PerHour: setup.extraM3PerHour,
    holdCapacity: holdCapacity.value,
    roundTripSeconds: setup.roundTripMinutes * 60,
  };
});

/** 摘要是不含晶体的基础数字；晶体按矿石不同，在下面的矿石表里逐行体现 */
const summary = computed(() => {
  const current = input.value;
  if (!current) return undefined;
  return mineOre({ ...current, crystalChoice: 'none' }, { typeID: 0, groupID: 0 }).result;
});

const warnings = computed(() => {
  const out: string[] = [];
  const module = selectedModule.value;
  if (!module) {
    out.push(i18n.t('mining.setup.noModule'));
    return out;
  }
  for (const requirement of module.value.requirements) {
    if (level.value(requirement.skillID) < requirement.level) {
      out.push(
        i18n.t('mining.setup.needLevel', {
          name: name(module.name),
          skill: skillNames.value.get(requirement.skillID) ?? requirement.skillID,
          level: requirement.level,
          have: level.value(requirement.skillID),
        }),
      );
    }
  }
  if (moduleUsable.value && limit.value === 0) out.push(i18n.t('mining.setup.noSlot'));
  const upgrade = selectedUpgrade.value;
  if (upgrade && !meetsRequirements(upgrade.value.requirements, level.value)) {
    out.push(i18n.t('mining.setup.upgradeSkill', { name: name(upgrade.name) }));
  }
  return out;
});

// ---- 手填技能：只列出这套配置用到的 ----
const relevantSkillIds = computed(() => {
  const ids = new Set<number>(
    props.kind === 'ice' ? [SKILL.iceHarvesting] : [SKILL.mining, SKILL.astrogeology],
  );
  for (const bonus of ship.value?.value.bonuses ?? []) {
    if (bonus.skillID !== undefined) ids.add(bonus.skillID);
  }
  for (const requirement of selectedModule.value?.value.requirements ?? []) ids.add(requirement.skillID);
  for (const requirement of selectedUpgrade.value?.value.requirements ?? []) ids.add(requirement.skillID);
  if (hasCrystals.value && setup.crystal !== 'none') {
    const chosen =
      setup.crystal === 'auto'
        ? crystalCandidates.value
        : crystalCandidates.value.filter((entry) => entry.crystal.typeID === setup.crystal);
    for (const entry of chosen) for (const requirement of entry.crystal.requirements) ids.add(requirement.skillID);
  }
  return [...ids];
});
const manualSkills = computed(() =>
  relevantSkillIds.value
    .filter((id) => skillNames.value.has(id))
    .map((id) => ({ id, name: skillNames.value.get(id)! })),
);
const setManualLevel = (skillID: number, value: number | null) => {
  setup.manualLevels = { ...setup.manualLevels, [skillID]: Math.min(5, Math.max(0, value ?? 0)) };
};

watch(
  relevantSkillIds,
  async (ids) => {
    const missing = ids.filter((id) => !skillNames.value.has(id));
    if (missing.length === 0) return;
    const next = new Map(skillNames.value);
    await Promise.all(
      missing.map(async (id) => {
        const type = await getType(id).catch(() => undefined);
        if (type) next.set(id, pickLocale(type.name, lang.value));
      }),
    );
    skillNames.value = next;
  },
  { immediate: true },
);

watch(
  [input, holdCapacity, () => props.kind, () => setup.haulCapacity],
  () => {
    const current = input.value;
    rate.value = current
      ? {
          kind: props.kind,
          mine: (ore) => mineOre(current, ore),
          holdCapacity: holdCapacity.value,
          haulCapacity: setup.haulCapacity > 0 ? setup.haulCapacity : undefined,
          crystalName: (typeID) => crystalNames.value.get(typeID) ?? String(typeID),
        }
      : undefined;
  },
  { immediate: true },
);

onMounted(async () => {
  try {
    catalog.value = await loadMiningCatalog({ crystals: false });
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
    return;
  } finally {
    loading.value = false;
  }
  // 晶体请求量大，页面先出来，晶体在后台读完后表格自动更新
  try {
    const crystals = await loadCrystals();
    const listIds = [
      ...new Set(
        crystals.map((entry) => entry.value.typeListID).filter((id): id is number => id !== undefined),
      ),
    ];
    const entries = await Promise.all(listIds.map(async (id) => [id, await loadOreSet(id)] as const));
    oreSets.value = new Map(entries);
    catalog.value = { ...catalog.value, crystals };
  } catch (err) {
    console.warn('[mining] failed to load crystals:', err);
  }
});
</script>

<style scoped>
.mining-setup {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  margin-bottom: var(--s4);
}
.mining-params {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: var(--s3) var(--s4);
}
.mining-field {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}
.mining-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
.mining-warn {
  color: var(--warn);
}
.mining-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: var(--s3) var(--s4);
}
.mining-stat {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}
.mining-stat strong {
  color: var(--text, inherit);
  font-size: var(--t-md);
}
</style>
