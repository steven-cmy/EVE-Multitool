<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useReactionSetup } from '@/modules/industry/store/useReactionSetup';
import { REACTION_SKILL, rigSecurityMultiplier } from '@/modules/industry/domain/jobs/reaction/reaction';
import { MANUAL_SOURCE_ID } from '@/shared/skillLevels';
import ProductionSiteCard from '@/modules/industry/ui/site/ProductionSiteCard.vue';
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
const { setup, source, profile, level, profiles, security } = props.api;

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

    <ProductionSiteCard family="reaction" />
    <div class="bp-grid">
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
