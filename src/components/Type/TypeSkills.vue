<template>
  <div v-if="rows.length > 0" class="data-list">
    <RouterLink
      v-for="row in rows"
      :key="row.skillID"
      :to="{ name: 'types-showinfo', params: { typeid: row.skillID } }"
      class="data-row skill-row"
    >
      <span class="skill-name">{{ row.name }}</span>
      <span class="skill-level num">{{ row.levelLabel }}</span>
    </RouterLink>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { getRequiredSkills, getType, pickLocale, type SdeTypeDogma } from '@/api/sde';
import { romanLevel } from '@/api/sde/format';
import { useLanguageStore } from '@/stores/LanguageStore';

const props = defineProps<{ dogma?: SdeTypeDogma }>();

const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const names = ref<Map<number, string>>(new Map());

const rows = computed(() =>
  getRequiredSkills(props.dogma).map((skill) => ({
    skillID: skill.skillID,
    levelLabel: romanLevel(skill.level),
    name: names.value.get(skill.skillID) ?? String(skill.skillID),
  })),
);

const loadNames = async () => {
  const skills = getRequiredSkills(props.dogma);
  if (skills.length === 0) {
    names.value = new Map();
    return;
  }

  const types = await Promise.all(skills.map((skill) => getType(skill.skillID)));
  names.value = new Map(
    types
      .filter((type): type is NonNullable<typeof type> => Boolean(type))
      .map((type) => [type.typeID, pickLocale(type.name, lang.value)]),
  );
};

watch(
  [() => props.dogma, lang],
  () => {
    void loadNames();
  },
  { immediate: true },
);
</script>

<style scoped>
.skill-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
  text-decoration: none;
  color: inherit;
}

.skill-name {
  color: var(--text);
}

.skill-level {
  color: var(--muted);
}
</style>
