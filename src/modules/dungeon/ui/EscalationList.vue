<template>
  <p v-if="failed" role="alert">
    {{ $t('dungeon.escalation.failed') }}
    <n-button size="tiny" @click="load">{{ $t('dungeon.retry') }}</n-button>
  </p>
  <section v-for="{ way, rows } in lists" :key="way" :data-test="`escalation-${way}`">
    <h3>
      {{ $t(`dungeon.escalation.${way}`) }}
      <HelpHint :label="$t('dungeon.help')">
        <p>{{ $t('dungeon.escalation.note') }}</p>
        <p v-for="page in found!.pages" :key="page.url"><WikiCredit :page="page" /></p>
      </HelpHint>
    </h3>
    <ul>
      <li v-for="{ site: other, checked } in rows" :key="other.id">
        <router-link :to="{ name: 'dungeon', params: { id: other.id } }">{{
          official(other.name)
        }}</router-link>
        <span v-if="!checked" class="tag">{{ $t('dungeon.rats.unchecked') }}</span>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import HelpHint from '@/shared/ui/HelpHint.vue';
import type { DungeonList, Site } from '../domain/data';
import { type EscalationsFile, escalationsOf } from '../domain/escalations';
import { loadEscalations } from '../domain/load';
import WikiCredit from './WikiCredit.vue';
import { useDungeonText } from './useDungeons';

/** 这个站点可能触发的远征，或者远征由哪些站点触发；wiki 没写的什么都不显示 */
const props = defineProps<{ list: DungeonList; site: Site }>();
const { official } = useDungeonText(() => props.list);

const file = shallowRef<EscalationsFile>();
const failed = ref(false);
let gone = false;
onScopeDispose(() => (gone = true));
const load = async () => {
  failed.value = false;
  try {
    const next = await loadEscalations();
    if (!gone) file.value = next;
  } catch {
    if (!gone) failed.value = true;
  }
};
void load();

const found = computed(() => file.value && escalationsOf(file.value, props.list.sites, props.site));
const lists = computed(() =>
  (['to', 'from'] as const)
    .map((way) => ({ way, rows: found.value?.[way] ?? [] }))
    .filter(({ rows }) => rows.length),
);
</script>

<style scoped>
h3 {
  margin: var(--s5) 0 var(--s2);
  font-size: var(--t-md);
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  padding: var(--s1) 0;
}
.tag {
  margin-inline-start: var(--s2);
  padding: 0 var(--s1);
  font-size: var(--t-xs);
  color: var(--muted);
  border: 1px solid var(--line-strong);
}
</style>
