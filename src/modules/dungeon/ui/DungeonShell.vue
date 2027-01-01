<template>
  <section class="panel">
    <header class="panel-head">
      <h1>{{ $t('dungeon.title') }}</h1>
      <nav class="dungeon-nav" :aria-label="$t('dungeon.title')">
        <router-link
          v-for="tab in tabs"
          :key="tab.section"
          :to="tab.to"
          :class="{ active: tab.section === section }"
          :data-test="`tab-${tab.section}`"
          >{{ $t(`dungeon.tab.${tab.section}`)
          }}<span v-if="tab.count !== undefined" class="muted">{{ tab.count }}</span></router-link
        >
      </nav>
    </header>
    <div class="panel-body dungeon-body">
      <n-alert v-if="error" type="error" :title="$t('dungeon.failed')">
        <p>{{ error }}</p>
        <n-button size="small" @click="emit('retry')">{{ $t('dungeon.retry') }}</n-button>
      </n-alert>
      <n-skeleton v-else-if="!list" text :repeat="6" />
      <slot v-else />
      <p class="dungeon-source muted">
        {{ $t('dungeon.sourceShort') }}
        <HelpHint :label="$t('dungeon.help')">{{ $t('dungeon.source') }}</HelpHint>
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import HelpHint from '@/shared/ui/HelpHint.vue';
import type { DungeonList } from '../domain/data';
import { filterQuery, filterRows, parseFilter } from '../domain/filter';

const props = defineProps<{
  section: 'sites' | 'missions';
  /** 没读到时是加载中 */
  list?: DungeonList;
  error?: string;
}>();
const emit = defineEmits<{ retry: [] }>();
const route = useRoute();
const language = useLanguageStore();

/** 站点和任务用同一组条件：换标签时带过去，并写另一边找到几个。种类只有站点有 */
const tabs = computed(() => {
  const filter = parseFilter(route.query);
  const shared = { ...filter, kind: undefined };
  const query = filterQuery(shared);
  const { list, section } = props;
  const lang = language.getNameLang();
  const countOf = (one: 'sites' | 'missions') =>
    list && one !== section && Object.keys(query).length
      ? (one === 'sites'
          ? filterRows(list.sites, shared, lang)
          : filterRows(list.missions, shared, lang)
        ).length
      : undefined;
  return [
    { section: 'sites' as const, to: { name: 'dungeons', query }, count: countOf('sites') },
    {
      section: 'missions' as const,
      to: { name: 'dungeons-missions', query },
      count: countOf('missions'),
    },
  ];
});
</script>

<style scoped>
.dungeon-nav {
  display: flex;
  gap: var(--s4);
  margin-left: auto;
}
.dungeon-nav a {
  padding: var(--s2) var(--s4);
  color: var(--text-soft);
  text-decoration: none;
  border-bottom: 2px solid transparent;
}
.dungeon-nav a > span {
  margin-left: var(--s2);
}
.dungeon-nav a.active {
  color: var(--accent);
  border-bottom-color: var(--accent);
}
.dungeon-body {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
}
.dungeon-source {
  margin: 0;
  font-size: var(--t-sm);
}
</style>
