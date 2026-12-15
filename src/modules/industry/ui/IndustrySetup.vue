<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { searchSystems, systemRowName, type SdeSystemSearchRow } from '@/core/industry';
import { getType, pickLocale } from '@/core/sde';
import { useIndustrySetup } from '@/modules/industry/store/useIndustrySetup';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { ADVANCED_INDUSTRY_SKILL_TYPE_ID, INDUSTRY_SKILL_TYPE_ID } from '@/modules/industry/domain/constants';
import { MAX_MANUFACTURING_RIGS, rigGroupApplies, rigSecurityMultiplier, type RigProduct } from '@/modules/industry/domain/rigs';
import { INDUSTRY_STRUCTURES } from '@/modules/industry/domain/setup';
import { MANUAL_SOURCE_ID } from '@/shared/skillLevels';
import '@/modules/industry/ui/blueprint/blueprint.css';

/**
 * 制造工具的设置面板：技能来源与等级（含一键预设）、设施（NPC / Raitaru / Azbel / Sotiyo、星系、税、
 * 最多 3 个工程改装件）、Alpha、销售税与经纪费。改装件的数值读 SDE，哪些对当前产物生效按组推断（标「估算」）。
 */
const props = defineProps<{
  api: ReturnType<typeof useIndustrySetup>;
  product: RigProduct | undefined;
}>();

const i18n = useI18n();
const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
const { setup, source, profile, level, profiles, systemRow, security } = props.api;

const skillIds = [INDUSTRY_SKILL_TYPE_ID, ADVANCED_INDUSTRY_SKILL_TYPE_ID];
const skillNames = ref<Record<number, string>>({});
onMounted(async () => {
  const types = await Promise.all(skillIds.map((id) => getType(id).catch(() => undefined)));
  skillNames.value = Object.fromEntries(types.flatMap((type) => (type ? [[type.typeID, pickLocale(type.name, lang.value)]] : [])));
});
const nameOf = (typeID: number): string => skillNames.value[typeID] ?? String(typeID);

const options = computed(() => [
  { value: MANUAL_SOURCE_ID, label: i18n.t('reprocess.manualSkills') },
  ...profiles.characters.map((entry) => ({ value: entry.id, label: entry.name })),
]);
const sourceLabel = computed(() => {
  const kind = source.value.kind;
  const label = i18n.t(
    kind === 'esi' ? 'reprocess.sourceEsi' : kind === 'allV' ? 'reprocess.sourceAllV' : kind === 'profile' ? 'reprocess.sourceProfile' : 'reprocess.sourceManual',
  );
  return kind === 'esi' && profile.value ? `${label} · ${profile.value.name}` : label;
});
const choose = (id: string) => {
  setup.profileId = id;
  setup.profileChosen = true;
};
const setLevel = (id: number, value: number | null) => {
  setup.manualLevels = { ...setup.manualLevels, [id]: Math.min(5, Math.max(0, value ?? 0)) };
};

const structureOptions = computed(() =>
  INDUSTRY_STRUCTURES.map((kind) => ({
    value: kind,
    label: kind === 'npc' ? i18n.t('industry.facilityNpc') : kind.charAt(0).toUpperCase() + kind.slice(1),
  })),
);
const onStructure = (kind: (typeof INDUSTRY_STRUCTURES)[number]) => {
  setup.structure = kind;
  // 换了建筑尺寸，旧改装件装不上；NPC 空间站没有改装件
  setup.rigs = [];
};

const rigName = (typeID: number): string => {
  const entry = props.api.catalog.value.get(typeID);
  return entry ? pickLocale(entry.name, lang.value) : String(typeID);
};
const rigOptions = computed(() => {
  const full = setup.rigs.length >= MAX_MANUFACTURING_RIGS;
  const toOption = (rig: (typeof props.api.fittableRigs.value)[number]) => ({
    value: rig.typeID,
    label: rigName(rig.typeID),
    disabled: full && !setup.rigs.includes(rig.typeID),
  });
  const sorted = [...props.api.fittableRigs.value].sort((a, b) => rigName(a.typeID).localeCompare(rigName(b.typeID)));
  const applies = props.product ? sorted.filter((rig) => rigGroupApplies(rig.groupID, props.product!)) : [];
  const rest = sorted.filter((rig) => !applies.includes(rig));
  return [
    ...(applies.length ? [{ type: 'group' as const, label: i18n.t('industry.setup.rigsApply'), key: 'apply', children: applies.map(toOption) }] : []),
    { type: 'group' as const, label: i18n.t('industry.setup.rigsOther'), key: 'other', children: rest.map(toOption) },
  ];
});
const setRigs = (value: number[]) => (setup.rigs = value.slice(0, MAX_MANUFACTURING_RIGS));

const rigLines = computed(() =>
  props.api.installedRigs.value.map((rig) => {
    const mult = rigSecurityMultiplier(rig, security.value);
    const applied = props.api.rigFactors.value.applied.includes(rig.typeID);
    return {
      id: rig.typeID,
      applied,
      text: i18n.t('industry.setup.rigLine', {
        name: rigName(rig.typeID),
        material: rig.materialPercent,
        time: rig.timePercent,
        mult,
      }),
    };
  }),
);

const systemRows = ref<SdeSystemSearchRow[]>([]);
const systemLoading = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
const onSystemSearch = (query: string) => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    if (!query.trim()) return;
    systemLoading.value = true;
    try {
      systemRows.value = await searchSystems(query.trim());
    } finally {
      systemLoading.value = false;
    }
  }, 200);
};
const systemOptions = computed(() =>
  [
    ...(systemRow.value && !systemRows.value.some((row) => row[0] === systemRow.value?.[0]) ? [systemRow.value] : []),
    ...systemRows.value,
  ].map((row) => ({ value: row[0], label: `${systemRowName(row, lang.value)} (${row[4].toFixed(2)})` })),
);
const setTax = (value: number | null) => (setup.taxPercent = value ?? 0);
</script>

<template>
  <section class="bp-card">
    <p class="bp-note">
      <n-tag size="small" :bordered="false" :type="source.kind === 'esi' ? 'success' : 'default'">
        {{ $t('reprocess.skillSource') }}：{{ sourceLabel }}
      </n-tag>
      <template v-if="source.kind === 'allV'">
        {{ source.needsImport ? $t('reprocess.needImport') : $t('reprocess.notLoggedAllV') }}
        <router-link v-if="source.needsImport" to="/character">{{ $t('reprocess.goCharacter') }}</router-link>
      </template>
    </p>
    <div class="bp-grid">
      <label class="bp-field">
        <span>{{ $t('reprocess.character') }}</span>
        <n-select :value="source.id" :options="options" size="small" @update:value="choose" />
      </label>
      <label v-for="id in skillIds" :key="id" class="bp-field">
        <span>{{ nameOf(id) }}</span>
        <n-input-number
          v-if="!profile"
          :value="setup.manualLevels[id] ?? 5"
          :min="0"
          :max="5"
          :precision="0"
          size="small"
          @update:value="(value: number | null) => setLevel(id, value)"
        />
        <strong v-else>{{ level(id) }}</strong>
      </label>
      <div v-if="!profile" class="bp-field">
        <span>{{ $t('industry.setup.preset') }}</span>
        <n-button-group size="small">
          <n-button @click="api.applyPreset(0)">{{ $t('industry.setup.preset0') }}</n-button>
          <n-button @click="api.applyPreset(5)">{{ $t('industry.setup.preset5') }}</n-button>
        </n-button-group>
      </div>
      <label class="bp-field">
        <span>{{ $t('industry.alpha') }}</span>
        <n-switch v-model:value="setup.alpha" size="small" />
      </label>
    </div>

    <h3>{{ $t('blueprint.setup.facility') }}</h3>
    <div class="bp-grid">
      <label class="bp-field">
        <span>{{ $t('blueprint.setup.structure') }}</span>
        <n-select :value="setup.structure" :options="structureOptions" size="small" @update:value="onStructure" />
      </label>
      <label class="bp-field">
        <span>{{ $t('blueprint.setup.system') }}</span>
        <n-select
          :value="setup.systemId"
          :options="systemOptions"
          :loading="systemLoading"
          filterable
          remote
          size="small"
          :placeholder="$t('blueprint.setup.systemPlaceholder')"
          @search="onSystemSearch"
          @update:value="(value: number) => (setup.systemId = value)"
        />
      </label>
      <label class="bp-field">
        <span>{{ $t('blueprint.setup.tax') }}</span>
        <n-input-number :value="setup.taxPercent" :min="0" :max="100" :step="0.25" size="small" @update:value="setTax" />
      </label>
      <label class="bp-field" style="grid-column: 1 / -1; max-width: 520px">
        <span>{{ $t('industry.setup.rigs', { max: MAX_MANUFACTURING_RIGS }) }}</span>
        <n-select
          :value="setup.rigs"
          :options="rigOptions"
          :disabled="setup.structure === 'npc'"
          :loading="api.catalogLoading.value"
          multiple
          clearable
          filterable
          size="small"
          :placeholder="setup.structure === 'npc' ? $t('industry.setup.rigsNpc') : $t('industry.setup.rigsPlaceholder')"
          @update:value="setRigs"
        />
        <span v-if="api.catalogError.value" class="bp-note">{{ $t('industry.setup.rigIndexMissing') }}</span>
      </label>
      <label class="bp-field">
        <span>{{ $t('reaction.salesTax') }}</span>
        <n-input-number v-model:value="setup.salesTaxPercent" :min="0" :max="100" :step="0.1" size="small" />
      </label>
      <label class="bp-field">
        <span>{{ $t('reaction.brokerFee') }}</span>
        <n-input-number v-model:value="setup.brokerPercent" :min="0" :max="100" :step="0.1" size="small" />
      </label>
    </div>
    <ul class="bp-list">
      <li>
        {{ $t('blueprint.setup.costIndex', { index: `${$t('industry.costIndex')} ${(api.costIndex.value * 100).toFixed(2)}%` }) }}
        <n-tag v-if="api.indexError.value" size="tiny" :bordered="false" type="warning">{{ $t('blueprint.setup.indexMissing') }}</n-tag>
      </li>
      <li>
        {{
          $t('industry.setup.structureBonus', {
            material: api.structureBonuses.value.material,
            cost: api.structureBonuses.value.cost,
            time: api.structureBonuses.value.time,
          })
        }}
      </li>
      <li>{{ $t('industry.setup.security', { klass: $t(`blueprint.security.${security}`), status: api.securityStatus.value.toFixed(2) }) }}</li>
      <li v-for="line in rigLines" :key="line.id">
        {{ line.text }}
        <n-tag v-if="!line.applied" size="tiny" :bordered="false" type="warning">{{ $t('industry.setup.rigIdle') }}</n-tag>
      </li>
      <li v-if="setup.rigs.length > 0" :class="{ 'bp-warn': api.calibrationOver.value }">
        {{ $t('industry.setup.calibration', { used: api.calibrationUsed.value, max: api.structureSlots.value.calibration }) }}
        <template v-if="api.calibrationOver.value"> · {{ $t('industry.setup.calibrationOver') }}</template>
      </li>
      <li class="bp-note">{{ $t('industry.setup.note') }}</li>
    </ul>
  </section>
</template>
