<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { searchSystems, systemRowName, type SdeSystemSearchRow } from '@/core/industry';
import { useBlueprintSetup } from '@/modules/industry/store/useBlueprintSetup';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { SCIENCE_STRUCTURES, RIG_SECURITY_MULTIPLIER } from '@/modules/industry/domain/blueprints/science';
import { MANUAL_SOURCE_ID } from '@/shared/skillLevels';
import './blueprint.css';

/**
 * 图纸类工具共用的设置面板：技能来源与等级、设施（建筑、星系、税、改装件、Alpha）。
 * 值全部存在共用的 blueprintSetup() 里，四个工具共享。
 */
const props = defineProps<{
  api: ReturnType<typeof useBlueprintSetup>;
  /** 要显示的技能 typeID */
  skills: number[];
  nameOf: (typeID: number) => string;
  /** 这个工具用的成本指数活动键，例如 copying */
  indexActivities: string[];
  /** 是否显示改装件输入 */
  rigs?: boolean;
}>();

const i18n = useI18n();
const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
const { setup, source, profile, level, profiles, structureBonus, systemRow, security } = props.api;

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
  SCIENCE_STRUCTURES.map((kind) => ({
    value: kind,
    label: kind === 'npc' ? i18n.t('industry.facilityNpc') : kind.charAt(0).toUpperCase() + kind.slice(1),
  })),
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

const indexText = computed(() =>
  props.indexActivities.map((activity) => `${i18n.t(`blueprint.activity.${activity}`)} ${(props.api.costIndexOf(activity) * 100).toFixed(2)}%`).join(' · '),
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
      <label v-for="id in skills" :key="id" class="bp-field">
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
    </div>

    <h3>{{ $t('blueprint.setup.facility') }}</h3>
    <div class="bp-grid">
      <label class="bp-field">
        <span>{{ $t('blueprint.setup.structure') }}</span>
        <n-select v-model:value="setup.structure" :options="structureOptions" size="small" />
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
      <template v-if="rigs && setup.structure !== 'npc'">
        <label class="bp-field">
          <span>{{ $t('blueprint.setup.rigTime') }}</span>
          <n-input-number v-model:value="setup.rigTimePercent" :min="-100" :max="0" :step="4" size="small" />
        </label>
        <label class="bp-field">
          <span>{{ $t('blueprint.setup.rigCost') }}</span>
          <n-input-number v-model:value="setup.rigCostPercent" :min="-100" :max="0" :step="2" size="small" />
        </label>
      </template>
    </div>
    <n-checkbox v-model:checked="setup.alpha">{{ $t('blueprint.setup.alpha') }}</n-checkbox>
    <ul class="bp-list">
      <li>
        {{ $t('blueprint.setup.costIndex', { index: indexText }) }}
        <n-tag v-if="api.indexError.value" size="tiny" :bordered="false" type="warning">{{ $t('blueprint.setup.indexMissing') }}</n-tag>
      </li>
      <li v-if="setup.structure !== 'npc'">
        {{ $t('blueprint.setup.structureBonus', { cost: structureBonus.cost, time: structureBonus.time }) }}
      </li>
      <li v-if="rigs && setup.structure !== 'npc'">
        {{ $t('blueprint.setup.security', { klass: $t(`blueprint.security.${security}`), mult: RIG_SECURITY_MULTIPLIER[security] }) }}
      </li>
    </ul>
  </section>
</template>
