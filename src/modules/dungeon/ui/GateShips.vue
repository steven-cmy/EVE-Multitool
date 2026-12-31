<template>
  <p v-if="!lists.length">{{ $t('dungeon.gate.anyShip') }}</p>
  <p v-else-if="failed" class="muted">
    {{ $t('dungeon.gate.shipsFailed') }}
    <n-button size="tiny" @click="load">{{ $t('dungeon.retry') }}</n-button>
  </p>
  <template v-else-if="records">
    <p v-for="line in described" :key="line">{{ line }}</p>
    <details v-if="groups.length || types.length" :open="groups.length + types.length <= SHORT">
      <summary>{{ $t('dungeon.gate.ships', { count: groups.length + types.length }) }}</summary>
      <ul>
        <li v-for="id in groups" :key="id">{{ groupNames.get(id) ?? id }}</li>
        <li v-for="id in types" :key="id">
          <TypeLabel :type-id="id" :name="nameOf(id)" :icon="false" />
        </li>
      </ul>
    </details>
    <p v-if="except.length" class="muted">
      {{ $t('dungeon.gate.except', { names: except.map(nameOf).join(', ') }) }}
    </p>
  </template>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { pickText } from '@/core/sde/locale';
import { getTypeList } from '@/core/sde/queries';
import type { SdeTypeList } from '@/core/sde/types';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useGroupNames } from '@/shared/type/useGroupNames';
import { useTypeNames } from '@/shared/type/useTypeNames';

/** 一道门让哪些船进：SDE 的 typeLists，少数有官方写的说明 */
const props = defineProps<{ lists: readonly number[] }>();
/** 不多于这么多种时直接展开 */
const SHORT = 8;
const language = useLanguageStore();
const { nameOf } = useTypeNames();
const records = shallowRef<SdeTypeList[]>();
const failed = ref(false);
let ticket = 0;
const load = async () => {
  const mine = ++ticket;
  failed.value = false;
  records.value = undefined;
  try {
    const found = await Promise.all(props.lists.map(getTypeList));
    if (mine === ticket) records.value = found.filter((list) => !!list);
  } catch {
    if (mine === ticket) failed.value = true;
  }
};
watch(() => props.lists.join(), load, { immediate: true });

const all = (key: 'includedGroupIDs' | 'includedTypeIDs' | 'excludedTypeIDs') =>
  computed(() => [...new Set(records.value?.flatMap((list) => list[key] ?? []))]);
const groups = all('includedGroupIDs');
const types = all('includedTypeIDs');
const except = all('excludedTypeIDs');
const groupNames = useGroupNames(() => groups.value);
const described = computed(
  () =>
    records.value?.flatMap(({ displayDescription }) => {
      const text = pickText(displayDescription, language.getShortLocale());
      return text ? [text.replace(/<[^>]+>/g, '')] : [];
    }) ?? [],
);
</script>

<style scoped>
p {
  margin: 0;
}
ul {
  margin: var(--s1) 0 0;
  padding-left: var(--s5);
}
summary {
  cursor: pointer;
}
</style>
