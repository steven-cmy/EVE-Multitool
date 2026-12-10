<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { searchSystems, systemRowName, type SdeSystemSearchRow } from '@/core/industry';
import { useReactionRigDefs } from '@/modules/industry/store/useReactionRigDefs';
import { useReactionSetup } from '@/modules/industry/store/useReactionSetup';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { MAX_REACTION_RIGS, REACTION_SKILL, REACTION_STRUCTURES, rigSecurityMultiplier } from '@/modules/industry/domain/jobs/reaction/reaction';
import { MANUAL_SOURCE_ID } from '@/shared/skillLevels';
import '@/modules/industry/ui/blueprint/blueprint.css';

/**
 * 反应工具的设置面板：技能来源与等级、设施（Athanor / Tatara、星系、税、最多 3 个反应改装件）、销售税与经纪费。
 * 反应的建筑和改装件用独立的 SDE 属性，数值读 SDE，不与制造共用。
 */
const props = defineProps<{
  api: ReturnType<typeof useReactionSetup>;
  nameOf: (typeID: number) => string;
}>();

const i18n = useI18n();
const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
const { setup, source, profile, level, profiles, systemRow, security } = props.api;

const skillIds = [REACTION_SKILL.reactions, REACTION_SKILL.massReactions, REACTION_SKILL.advancedMassReactions];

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

const structureOptions = computed(() => REACTION_STRUCTURES.map((kind) => ({ value: kind, label: kind === 'athanor' ? props.nameOf(35835) : props.nameOf(35836) })));

const kindText = (kinds: readonly string[]) => (kinds.length === 3 ? i18n.t('reaction.kind.all') : i18n.t(`reaction.kind.${kinds[0]}`));
const rigDefs = useReactionRigDefs();
const rigOptions = computed(() =>
  rigDefs.value.map((def) => ({
    value: def.typeID,
    label: `${props.nameOf(def.typeID)} · ${kindText(def.kinds)}`,
    disabled: !setup.rigs.includes(def.typeID) && setup.rigs.length >= MAX_REACTION_RIGS,
  })),
);
const setRigs = (value: number[]) => (setup.rigs = value.slice(0, MAX_REACTION_RIGS));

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

const rigLines = computed(() =>
  props.api.rigs.value.map((rig) => {
    const mult = rigSecurityMultiplier(rig, security.value);
    return {
      id: rig.typeID,
      text: i18n.t('reaction.rigLine', {
        name: props.nameOf(rig.typeID),
        time: rig.timePercent,
        material: rig.materialPercent,
        mult: mult ?? '—',
      }),
    };
  }),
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
      <label class="bp-field" style="grid-column: 1 / -1; max-width: 520px">
        <span>{{ $t('reaction.rigs', { max: MAX_REACTION_RIGS }) }}</span>
        <n-select :value="setup.rigs" :options="rigOptions" multiple clearable size="small" :placeholder="$t('reaction.rigsPlaceholder')" @update:value="setRigs" />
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
        {{ $t('blueprint.setup.costIndex', { index: `${$t('reaction.costIndexName')} ${(api.costIndex.value * 100).toFixed(2)}%` }) }}
        <n-tag v-if="api.indexError.value" size="tiny" :bordered="false" type="warning">{{ $t('blueprint.setup.indexMissing') }}</n-tag>
      </li>
      <li>{{ $t('reaction.structureBonus', { time: api.structureTime.value, skill: api.skillPercentPerLevel.value }) }}</li>
      <li>{{ $t('reaction.security', { klass: $t(`blueprint.security.${security}`), status: api.securityStatus.value.toFixed(2) }) }}</li>
      <li v-for="line in rigLines" :key="line.id">{{ line.text }}</li>
      <li class="bp-note">{{ $t('reaction.setupNote') }}</li>
    </ul>
  </section>
</template>
