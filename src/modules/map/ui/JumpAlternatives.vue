<template>
  <div class="alternatives" data-test="alternatives">
    <p class="muted small">
      {{ $t('map.jump.alternatives', { shown: matching.length, count: alternatives.length }) }}
    </p>
    <p v-if="places.authorized.value" class="muted small">
      {{ $t('map.place.searched', { done: searched, count: alternatives.length }) }}
      <n-button
        v-if="searched < alternatives.length"
        size="tiny"
        :loading="searching"
        data-test="search-more"
        @click="searchMore"
        >{{ $t('map.place.searchMore', { count: nextBatch }) }}</n-button
      >
    </p>
    <ul>
      <li v-for="other in matching.slice(0, limit)" :key="other.system.id">
        <button type="button" class="choice" @click="choose(other.system.id)">
          <SecurityTag :security="other.system.security" />
          <strong>{{ other.system.name }}</strong>
          <span class="muted">{{ universe.regions.get(other.system.regionID) }}</span>
          <span class="num muted ends">{{
            $t('map.jump.legs', { before: other.before.toFixed(2), after: other.after.toFixed(2) })
          }}</span>
        </button>
        <span class="sub">
          <span v-if="kills" class="muted small">{{
            $t('map.jump.kills', { count: killsIn(other.system.id) })
          }}</span>
          <DropCount :row="drops.bySystem.value.get(other.system.id)" :now="drops.now.value" />
          <PlaceTags
            :places="places.placesIn(other.system.id)"
            :loading="places.isLoading(other.system.id)"
          />
        </span>
      </li>
    </ul>
    <n-button v-if="matching.length > limit" size="tiny" @click="limit += PAGE">{{
      $t('map.jump.more')
    }}</n-button>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Universe } from '@/shared/route/universe';
import type { SystemKills } from '../domain/activity';
import DropCount from './DropCount.vue';
import PlaceTags from './PlaceTags.vue';
import SecurityTag from './SecurityTag.vue';
import type { DropsState } from './useDrops';
import type { RoutePlanner } from './useRoutePlan';

/** 正在换的那一站能换成哪些星系 */
const props = defineProps<{
  plan: RoutePlanner;
  universe: Universe;
  kills?: ReadonlyMap<number, SystemKills>;
  drops: DropsState;
}>();
const { matching, alternatives, choose, places } = props.plan;

/** 一次多显示、多查几个星系；每查一个星系至少一次 ESI 请求 */
const PAGE = 30;
const limit = ref(PAGE);
const killsIn = (id: number) => {
  const row = props.kills?.get(id);
  return row ? row.ships + row.pods : 0;
};
const unsearched = computed(() =>
  alternatives.value.filter((row) => !places.isLoaded(row.system.id)),
);
const searched = computed(() => alternatives.value.length - unsearched.value.length);
const searching = computed(() => unsearched.value.some((row) => places.isLoading(row.system.id)));
const nextBatch = computed(() => Math.min(PAGE, unsearched.value.length));
const searchMore = () =>
  places.loadOwn(unsearched.value.slice(0, PAGE).map((row) => row.system.id));
// 打开时先查最近的一批
void searchMore();
</script>

<style scoped>
.alternatives {
  margin: var(--s2) 0;
  padding: var(--s2);
  max-height: 340px;
  overflow-y: auto;
  background: var(--panel-2);
  border-radius: 4px;
}
p {
  margin: 0;
}
ul {
  list-style: none;
  padding: 0;
  margin: 0;
}
li {
  padding: 4px 0;
}
.choice {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  align-items: center;
  width: 100%;
  padding: 2px 4px;
  background: none;
  border: 0;
  border-radius: 4px;
  color: inherit;
  cursor: pointer;
  text-align: left;
}
.choice:hover,
.choice:focus-visible {
  background: var(--panel);
}
.ends {
  margin-left: auto;
}
.sub {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  padding-left: var(--s4);
}
.small {
  font-size: var(--t-sm);
}
.muted {
  color: var(--muted);
}
</style>
