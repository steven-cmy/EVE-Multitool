<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { pickLocale, type SdeType } from '@/core/sde';
import { npcEntityName } from '@/core/sde/npcNames';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import {
  type DropPlace,
  type DungeonDrop,
  type DungeonDropsFile,
  dungeonDropsOf,
  loadDungeonDrops,
} from '@/modules/items/domain/dungeonDrops';
import FinePrint from '@/shared/ui/FinePrint.vue';
import TabError from '../TabError.vue';

/** 副本掉落：哪个副本的第几间、谁掉的。来自 EVE University Wiki */
const props = defineProps<{ type: SdeType; blueprint: boolean }>();
/** 多于这么多个副本时先收起 */
const FEW = 10;
/** 几种怪之一时最多写几个名字 */
const NAMES = 3;

const { t } = useI18n();
const language = useLanguageStore();
const lang = computed(() => language.getNameLang());

const file = shallowRef<DungeonDropsFile>();
const error = ref<string>();
const open = ref(false);
const load = async () => {
  error.value = undefined;
  open.value = false;
  try {
    file.value = await loadDungeonDrops();
  } catch (reason) {
    error.value = (reason as Error).message;
  }
};
watch(() => props.type.typeID, load, { immediate: true });

const drops = computed(() => (file.value ? dungeonDropsOf(file.value, props.type.typeID) : []));
const shown = computed(() => (open.value ? drops.value : drops.value.slice(0, FEW)));

const route = ({ versions }: DungeonDrop, id = versions[0]!.id, room?: number) => {
  const mission = versions.find((version) => version.id === id)?.mission;
  return {
    name: 'dungeon',
    params: { id },
    query: { ...(room !== undefined && { room: room + 1 }), ...(mission && { mission }) },
  };
};
const about = ({ factionID, level }: DungeonDrop) =>
  [factionID && npcEntityName(factionID, lang.value), level && t('types.sources.level', { level })]
    .filter(Boolean)
    .join(' · ');
const who = ({ npcs, box }: DropPlace) => {
  const names = [
    ...new Set(npcs.map(({ id, name }) => pickLocale(name, lang.value) || String(id))),
  ];
  return names.length
    ? names.slice(0, NAMES).join(' / ') + (names.length > NAMES ? ' …' : '')
    : box;
};
</script>

<template>
  <TabError v-if="error" :message="error" @retry="load" />
  <n-spin v-else-if="!file" size="small" />
  <template v-else>
    <ul>
      <li v-for="drop in shown" :key="drop.key" class="drop" data-test="dungeon-drop">
        <div class="head">
          <RouterLink :to="route(drop)">{{ pickLocale(drop.name, lang) }}</RouterLink>
          <span class="muted">{{ about(drop) }}</span>
          <a class="muted wiki" :href="drop.page.url" target="_blank" rel="noopener">wiki</a>
        </div>
        <ul>
          <li v-for="(place, i) in drop.places" :key="i" class="place">
            <strong :class="{ sure: place.sure }">{{
              $t(`types.sources.${place.sure ? 'sure' : 'maybe'}`)
            }}</strong>
            <RouterLink
              v-if="place.room !== undefined"
              :to="route(drop, place.dungeonID, place.room)"
              >{{ $t('types.sources.room', { number: place.room + 1 }) }}</RouterLink
            >
            <span v-else class="muted">{{ $t('types.sources.roomUnknown') }}</span>
            <span>{{ who(place) }}</span>
            <span v-if="place.task" class="muted">{{ $t('types.sources.task') }}</span>
          </li>
        </ul>
        <!-- 同名的几个版本 -->
        <p v-if="drop.versions.length > 1" class="versions muted">
          {{ $t('types.sources.versions') }}
          <RouterLink v-for="{ id } in drop.versions" :key="id" :to="route(drop, id)">{{
            id
          }}</RouterLink>
        </p>
      </li>
    </ul>
    <button
      v-if="drops.length > FEW"
      type="button"
      :aria-expanded="open"
      data-test="dungeon-more"
      @click="open = !open"
    >
      {{ open ? $t('types.sources.less') : $t('types.sources.more', { count: drops.length }) }}
    </button>
    <FinePrint
      >{{ $t('types.sources.dungeonNote') }}
      <a href="https://wiki.eveuniversity.org/" target="_blank" rel="noopener"
        >EVE University Wiki</a
      >
      (<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener"
        >CC BY-SA 4.0</a
      >)</FinePrint
    >
  </template>
</template>

<style scoped>
.muted {
  color: var(--muted);
  font-size: var(--t-xs);
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.drop {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  padding: var(--s3) 0;
  border-top: 1px solid var(--line);
}
.head,
.place,
.versions {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s3);
  align-items: baseline;
  margin: 0;
}
.place {
  font-size: var(--t-sm);
}
.place strong {
  font-weight: normal;
  color: var(--muted);
}
.place strong.sure {
  color: var(--text);
}
.place span {
  min-width: 0;
  overflow-wrap: anywhere;
}
.wiki {
  margin-inline-start: auto;
}
button {
  padding: var(--s2) 0;
  font: inherit;
  font-size: var(--t-sm);
  color: var(--accent);
  background: none;
  border: 0;
  cursor: pointer;
}
button:hover {
  text-decoration: underline;
}
</style>
