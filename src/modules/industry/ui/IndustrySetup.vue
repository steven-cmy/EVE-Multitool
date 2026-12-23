<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { getType, pickLocale } from '@/core/sde';
import { useIndustrySetup } from '@/modules/industry/store/useIndustrySetup';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { ADVANCED_INDUSTRY_SKILL_TYPE_ID, INDUSTRY_SKILL_TYPE_ID } from '@/modules/industry/domain/constants';
import { rigSecurityMultiplier, type RigProduct } from '@/modules/industry/domain/rigs';
import { MANUAL_SOURCE_ID } from '@/shared/skillLevels';
import ProductionSiteCard from '@/modules/industry/ui/site/ProductionSiteCard.vue';
import '@/modules/industry/ui/blueprint/blueprint.css';

/**
 * 制造工具的设置面板：技能来源与等级（含一键预设）、生产地点（星系、建筑、税、改装件）、Alpha、销售税与经纪费。改装件的数值读 SDE，哪些对当前产物生效按组推断（标「估算」）。
 */
const props = defineProps<{
  api: ReturnType<typeof useIndustrySetup>;
  product: RigProduct | undefined;
}>();

const i18n = useI18n();
const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
const { setup, source, profile, level, profiles, security } = props.api;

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

const rigName = (typeID: number): string => {
  const entry = props.api.catalog.value.get(typeID);
  return entry ? pickLocale(entry.name, lang.value) : String(typeID);
};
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

    <ProductionSiteCard family="engineering" />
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
      <li class="bp-note">{{ $t('industry.setup.note') }}</li>
    </ul>
  </section>
</template>
