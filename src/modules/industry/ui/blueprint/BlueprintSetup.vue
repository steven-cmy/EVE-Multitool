<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useBlueprintSetup } from '@/modules/industry/store/useBlueprintSetup';
import { RIG_SECURITY_MULTIPLIER } from '@/modules/industry/domain/blueprints/science';
import { MANUAL_SOURCE_ID } from '@/shared/skillLevels';
import ProductionSiteCard from '@/modules/industry/ui/site/ProductionSiteCard.vue';
import './blueprint.css';

/**
 * 图纸类工具共用的设置面板：技能来源与等级、生产地点（建筑、星系、税、改装件）、Alpha。
 * 值全部存在共用的 blueprintSetup() 里，四个工具共享。
 */
const props = defineProps<{
  api: ReturnType<typeof useBlueprintSetup>;
  /** 要显示的技能 typeID */
  skills: number[];
  nameOf: (typeID: number) => string;
  /** 这个工具用的成本指数活动键，例如 copying */
  indexActivities: string[];
  /** 是否显示图纸类改装件的加成说明 */
  rigs?: boolean;
}>();

const i18n = useI18n();
const { setup, source, profile, level, profiles, structureBonus, security } = props.api;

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

const rigNames = computed(() => props.api.installedRigs.value.map((rig) => props.nameOf(rig.typeID)).join(' · '));

const indexText = computed(() =>
  props.indexActivities.map((activity) => `${i18n.t(`blueprint.activity.${activity}`)} ${(props.api.costIndexOf(activity) * 100).toFixed(2)}%`).join(' · '),
);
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

    <ProductionSiteCard family="engineering" />
    <n-checkbox v-model:checked="setup.alpha">{{ $t('blueprint.setup.alpha') }}</n-checkbox>
    <ul class="bp-list">
      <li>
        {{ $t('blueprint.setup.costIndex', { index: indexText }) }}
        <n-tag v-if="api.indexError.value" size="tiny" :bordered="false" type="warning">{{ $t('blueprint.setup.indexMissing') }}</n-tag>
      </li>
      <li v-if="setup.structure !== 'npc'">
        {{ $t('blueprint.setup.structureBonus', { cost: structureBonus.cost, time: structureBonus.time }) }}
      </li>
      <li v-if="rigs && rigNames">{{ rigNames }}</li>
      <li v-if="rigs && rigNames">
        {{ $t('blueprint.setup.security', { klass: $t(`blueprint.security.${security}`), mult: RIG_SECURITY_MULTIPLIER[security] }) }}
      </li>
    </ul>
  </section>
</template>
