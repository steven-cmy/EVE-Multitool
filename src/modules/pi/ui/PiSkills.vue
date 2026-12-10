<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { usePiSkills } from '@/modules/pi/store/usePi';
import { MANUAL_SOURCE_ID } from '@/shared/skillLevels';
import { PI_SKILL, COMMAND_CENTER_LEVELS } from '@/modules/pi/domain/skills';
import { piSetup } from '@/modules/pi/domain/setup';

const props = defineProps<{ nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const setup = piSetup();
const { source, profile, level, derived, profiles } = usePiSkills();

const skillIds = [
  PI_SKILL.commandCenterUpgrades,
  PI_SKILL.interplanetaryConsolidation,
  PI_SKILL.remoteSensing,
  PI_SKILL.planetology,
  PI_SKILL.advancedPlanetology,
  PI_SKILL.customsCodeExpertise,
];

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
const ccRow = computed(() => COMMAND_CENTER_LEVELS[derived.value.ccLevel]!);
void props;
</script>

<template>
  <section class="pi-skills">
    <p class="pi-note">
      <n-tag size="small" :bordered="false" :type="source.kind === 'esi' ? 'success' : 'default'">
        {{ $t('reprocess.skillSource') }}：{{ sourceLabel }}
      </n-tag>
      <template v-if="source.kind === 'allV'">
        {{ source.needsImport ? $t('reprocess.needImport') : $t('reprocess.notLoggedAllV') }}
        <router-link v-if="source.needsImport" to="/character">{{ $t('reprocess.goCharacter') }}</router-link>
      </template>
    </p>
    <div class="pi-skill-grid">
      <label class="pi-field">
        <span>{{ $t('reprocess.character') }}</span>
        <n-select :value="source.id" :options="options" size="small" @update:value="choose" />
      </label>
      <label v-for="id in skillIds" :key="id" class="pi-field">
        <span>{{ props.nameOf(id) }}</span>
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
    <ul class="pi-effects">
      <li>
        {{ $t('pi.skills.cc', { level: derived.ccLevel, cpu: ccRow.cpu.toLocaleString(), power: ccRow.power.toLocaleString() }) }}
        <n-tag size="tiny" :bordered="false" :type="ccRow.fromSde ? 'success' : 'warning'">
          {{ ccRow.fromSde ? $t('pi.verified.sde') : $t('pi.verified.wiki') }}
        </n-tag>
      </li>
      <li>
        {{ $t('pi.skills.colonies', { count: derived.colonies }) }}
        <n-tag size="tiny" :bordered="false" type="warning">{{ $t('pi.verified.wiki') }}</n-tag>
      </li>
      <li>
        {{ derived.rangeLy > 0 ? $t('pi.skills.range', { ly: derived.rangeLy }) : $t('pi.skills.rangeNone') }}
        <n-tag size="tiny" :bordered="false" type="warning">{{ $t('pi.verified.wiki') }}</n-tag>
      </li>
      <li>{{ $t('pi.skills.customs', { level: derived.customs }) }}</li>
      <li>{{ $t('pi.skills.planetology') }}</li>
    </ul>
  </section>
</template>

<style scoped>
.pi-skills {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.pi-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  align-items: center;
}
.pi-skill-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 240px));
  gap: var(--s3) var(--s4);
}
.pi-field {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}
.pi-effects {
  margin: 0;
  padding-left: 1.2em;
  font-size: var(--t-sm);
  display: flex;
  flex-direction: column;
  gap: var(--s1);
}
</style>
