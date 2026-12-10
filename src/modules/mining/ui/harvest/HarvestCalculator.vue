<template>
  <section class="harvest-setup">
    <n-skeleton v-if="loading" text :repeat="3" />
    <n-alert v-else-if="error" type="error" :title="$t('types.loadFailed')">{{ error }}</n-alert>
    <template v-else>
      <div class="harvest-params">
        <label class="harvest-field">
          <span>{{ $t('reprocess.character') }}</span>
          <n-select
            :value="skillSource.id"
            :options="profileOptions"
            size="small"
            @update:value="onProfileChosen"
          />
        </label>
        <label class="harvest-field">
          <span>{{ $t('harvest.setup.ship') }}</span>
          <n-select v-model:value="setup.shipGas" :options="shipOptions" size="small" />
        </label>
        <label class="harvest-field">
          <span>{{ $t('harvest.setup.module') }}</span>
          <n-select v-model:value="setup.moduleGas" :options="moduleOptions" size="small" />
        </label>
        <label class="harvest-field">
          <span>{{ $t('harvest.setup.count') }} (≤ {{ limit }})</span>
          <n-input-number
            :value="count"
            :min="0"
            :max="limit"
            :precision="0"
            size="small"
            @update:value="(value: number | null) => (setup.count = value ?? undefined)"
          />
        </label>
        <label class="harvest-field">
          <span>{{ $t('harvest.setup.implant') }}</span>
          <n-select v-model:value="setup.implantGas" :options="implantOptions" size="small" />
        </label>
        <label class="harvest-field">
          <span>{{ $t('harvest.setup.burst') }}</span>
          <n-select v-model:value="setup.burst" :options="burstOptions" size="small" />
        </label>
        <label v-if="setup.burst !== 'none'" class="harvest-field">
          <span>{{ $t('harvest.setup.burstStrength') }}</span>
          <n-input-number v-model:value="setup.burstStrength" :min="0.1" :max="5" :step="0.05" size="small" />
        </label>
        <label v-if="!ship?.ship.miningHold" class="harvest-field">
          <span>{{ $t('harvest.setup.hold') }}</span>
          <n-input-number v-model:value="setup.manualHold" :min="0" :precision="0" size="small" />
        </label>
      </div>

      <MiningCharacterActions
        :selected="selectedProfile"
        @added="onProfileChosen"
        @removed="setup.profileChosen = false"
      />

      <p class="harvest-note harvest-source">
        <n-tag size="small" :bordered="false" :type="skillSource.kind === 'esi' ? 'success' : 'default'">
          {{ $t('reprocess.skillSource') }}：{{ skillSourceLabel }}
        </n-tag>
        <template v-if="skillSource.kind === 'allV'">
          {{ skillSource.needsImport ? $t('reprocess.needImport') : $t('reprocess.notLoggedAllV') }}
          <router-link v-if="skillSource.needsImport" to="/character">{{ $t('reprocess.goCharacter') }}</router-link>
        </template>
        <n-tag v-if="setup.burst !== 'none'" size="small" type="warning" :bordered="false">
          {{ $t('harvest.setup.burstEstimated') }}
        </n-tag>
      </p>

      <div v-if="!selectedProfile || editable" class="harvest-params">
        <label v-for="skill in manualSkills" :key="skill.id" class="harvest-field">
          <span>{{ skill.name }}</span>
          <n-input-number
            :value="level(skill.id)"
            :min="0"
            :max="5"
            size="small"
            @update:value="(value: number | null) => setSkillLevel(skill.id, value)"
          />
        </label>
      </div>

      <p v-for="warning in warnings" :key="warning" class="harvest-note harvest-warn">{{ warning }}</p>

      <div v-if="result" class="harvest-summary">
        <div class="harvest-stat">
          <span>{{ $t('harvest.setup.cycle') }}</span>
          <strong>{{ result.cycleSeconds.toFixed(2) }} s</strong>
        </div>
        <div class="harvest-stat">
          <span>{{ $t('harvest.setup.cycleYield') }}</span>
          <strong>{{ result.cycleYield.toFixed(1) }} m³</strong>
        </div>
        <div class="harvest-stat">
          <span>{{ $t('harvest.setup.m3PerHour') }}</span>
          <strong>{{ Math.round(result.m3PerHour).toLocaleString() }} m³</strong>
        </div>
        <div class="harvest-stat">
          <span>{{ $t('harvest.setup.waste') }}</span>
          <strong>{{ result.wasteProbability.toFixed(1) }}% · ×{{ result.cloudUnitsPerCollected.toFixed(2) }}</strong>
        </div>
        <div v-if="result.holdFillSeconds !== undefined" class="harvest-stat">
          <span>{{ $t('harvest.setup.holdFill') }}</span>
          <strong>{{ formatJobDuration(result.holdFillSeconds) }}</strong>
        </div>
      </div>
      <p v-if="result" class="harvest-note">{{ $t('harvest.setup.wasteNote') }}</p>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { getType, pickLocale, type Localized } from '@/core/sde';
import { formatJobDuration } from '@/modules/industry/ui/format';
import MiningCharacterActions from '@/modules/mining/ui/MiningCharacterActions.vue';
import { useCharacterStore } from '@/modules/character/store/CharacterStore';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useProfileStore } from '@/modules/industry/store/ProfileStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import { isOwnCharacter, withEditedSkill } from '@/modules/mining/domain/characters';
import {
  SKILL,
  burstPercents,
  shipPercents,
} from '@/modules/mining/domain/harvest/catalog';
import { loadHarvestCatalog, type HarvestCatalog } from '@/modules/mining/domain/harvest/data';
import {
  canUseModule,
  computeHarvest,
  moduleLimit,
  type HarvestResult,
} from '@/modules/mining/domain/harvest/engine';
import { MANUAL_SOURCE_ID, levelResolver, resolveSkillSource } from '@/shared/skillLevels';
import type { HarvestRate } from '@/modules/mining/domain/fleet';
import type { Setup } from '@/modules/mining/domain/sharedSetup';

const props = defineProps({
  /** 这个矿工的配置（按矿工建实例，对象不会换） */
  miner: { type: Object as PropType<Setup>, required: true },
});
const rate = defineModel<HarvestRate | undefined>('rate');

const i18n = useI18n();
const langStore = useLanguageStore();
const profileStore = useProfileStore();
const tokenStore = useTokenStore();
const characterStore = useCharacterStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const NO_SHIP = 0;

// 与矿石、冰共用一份配置（技能来源、数量、指挥爆发、舱容量）；舰船、模块、植入体是气云自己的字段
const setup = props.miner;

const loading = ref(true);
const error = ref<string>();
const catalog = ref<HarvestCatalog>({ modules: [], ships: [], implants: [] });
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
      ? { preset: selectedProfile.value.preset, skills: selectedProfile.value.skills, base: selectedProfile.value.base }
      : undefined,
    setup.manualLevels,
  ),
);

const profileOptions = computed(() => [
  { value: MANUAL_SOURCE_ID, label: i18n.t('reprocess.manualSkills') },
  ...profileStore.characters.map((entry) => ({ value: entry.id, label: entry.name })),
]);

const manualSkillIds = [
  SKILL.gasCloudHarvesting,
  SKILL.miningFrigate,
  SKILL.miningDestroyer,
  SKILL.miningBarge,
  SKILL.exhumers,
];
const manualSkills = computed(() =>
  manualSkillIds
    .filter((id) => skillNames.value.has(id))
    .map((id) => ({ id, name: skillNames.value.get(id)! })),
);
/** 自己添加的角色改的是它自己的档案，手动输入改的是本页配置 */
const editable = computed(() => !!selectedProfile.value && isOwnCharacter(selectedProfile.value));
const setSkillLevel = (skillID: number, value: number | null) => {
  const next = Math.min(5, Math.max(0, value ?? 0));
  const profile = selectedProfile.value;
  if (profile) void profileStore.upsert('character', withEditedSkill(profile, skillID, next));
  else setup.manualLevels = { ...setup.manualLevels, [skillID]: next };
};

// ---- 选项 ----
const ship = computed(() => catalog.value.ships.find((entry) => entry.ship.typeID === setup.shipGas));
const shipOptions = computed(() => [
  { value: NO_SHIP, label: i18n.t('harvest.setup.noShip') },
  ...catalog.value.ships.map((entry) => ({ value: entry.ship.typeID, label: name(entry.name) })),
]);
const moduleOptions = computed(() =>
  catalog.value.modules.map((entry) => ({
    value: entry.module.typeID,
    label: name(entry.name),
  })),
);
const selectedModule = computed(
  () =>
    catalog.value.modules.find((entry) => entry.module.typeID === setup.moduleGas) ??
    catalog.value.modules[0],
);
const implantOptions = computed(() => [
  { value: 0, label: i18n.t('harvest.setup.implantNone') },
  ...catalog.value.implants.map((entry) => ({
    value: entry.typeID,
    label: `${name(entry.name)} (${entry.durationPercent}%)`,
  })),
]);
const burstOptions = computed(() => [
  { value: 'none', label: i18n.t('harvest.setup.burstNone') },
  { value: 'optimization', label: i18n.t('harvest.setup.burstOptimization') },
  { value: 'efficiency', label: i18n.t('harvest.setup.burstEfficiency') },
]);

// ---- 计算 ----
const gasLevel = computed(() => level.value(SKILL.gasCloudHarvesting));
const slots = computed(() => {
  const current = ship.value?.ship;
  if (!current || !selectedModule.value) return undefined;
  return selectedModule.value.module.kind === 'scoop' ? current.turretSlots : current.hiSlots;
});
const limit = computed(() => moduleLimit(gasLevel.value, slots.value));
const count = computed(() => Math.min(setup.count ?? limit.value, limit.value));
const holdCapacity = computed(() => ship.value?.ship.miningHold ?? setup.manualHold);

const result = computed<HarvestResult | undefined>(() => {
  const current = selectedModule.value;
  if (!current) return undefined;
  const fromShip = shipPercents(ship.value?.ship, level.value);
  const implant = catalog.value.implants.find((entry) => entry.typeID === setup.implantGas);
  const burst = burstPercents(setup.burst, setup.burstStrength);
  return computeHarvest({
    module: current.module,
    moduleCount: canUseModule(current.module, gasLevel.value) ? count.value : 0,
    yieldPercents: fromShip.yieldPercents,
    durationPercents: [
      ...fromShip.durationPercents,
      ...(implant ? [implant.durationPercent] : []),
      ...burst.durationPercents,
    ],
    wasteProbabilityPercents: burst.wasteProbabilityPercents,
    holdCapacity: holdCapacity.value,
    unitVolume: 1,
  });
});

const warnings = computed(() => {
  const out: string[] = [];
  const current = selectedModule.value;
  if (!current) return out;
  if (!canUseModule(current.module, gasLevel.value)) {
    out.push(
      i18n.t('harvest.setup.needLevel', {
        name: name(current.name),
        level: current.module.requiredLevel,
        have: gasLevel.value,
      }),
    );
  } else if (limit.value === 0) {
    out.push(
      current.module.kind === 'scoop'
        ? i18n.t('harvest.setup.noTurret')
        : i18n.t('harvest.setup.noSlot'),
    );
  }
  return out;
});

const minerRate = computed<HarvestRate | undefined>(() => {
  const current = result.value;
  const module = selectedModule.value;
  if (!current || !module) return undefined;
  return {
    info: {
      character: selectedProfile.value?.name ?? i18n.t('reprocess.manualSkills'),
      ship: ship.value ? name(ship.value.name) : i18n.t('harvest.setup.noShip'),
      module: name(module.name),
      count: canUseModule(module.module, gasLevel.value) ? count.value : 0,
      cycleSeconds: current.cycleSeconds,
      m3PerHour: current.m3PerHour,
      effectiveM3PerHour: current.m3PerHour,
      holdCapacity: holdCapacity.value,
      holdFillSeconds: current.holdFillSeconds,
    },
  };
});
watch(minerRate, (value) => (rate.value = value), { immediate: true });

onMounted(async () => {
  try {
    catalog.value = await loadHarvestCatalog();
    if (!setup.moduleGas || !catalog.value.modules.some((entry) => entry.module.typeID === setup.moduleGas)) {
      setup.moduleGas = catalog.value.modules[0]?.module.typeID;
    }
    const next = new Map<number, string>();
    await Promise.all(
      manualSkillIds.map(async (id) => {
        const type = await getType(id).catch(() => undefined);
        if (type) next.set(id, pickLocale(type.name, lang.value));
      }),
    );
    skillNames.value = next;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
});
</script>

<style scoped>
.harvest-setup {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  margin-bottom: var(--s4);
}
.harvest-params {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--s3) var(--s4);
}
.harvest-field {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}
.harvest-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
.harvest-warn {
  color: var(--warn);
}
.harvest-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: var(--s3) var(--s4);
}
.harvest-stat {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}
.harvest-stat strong {
  color: var(--text, inherit);
  font-size: var(--t-md);
}
</style>
