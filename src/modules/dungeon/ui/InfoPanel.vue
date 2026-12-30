<template>
  <dl>
    <template v-if="site">
      <dt>{{ $t('dungeon.filter.kind') }}</dt>
      <dd>{{ siteKind(site.kind) }}</dd>
    </template>
    <dt>{{ $t('dungeon.filter.faction') }}</dt>
    <dd>
      <EntityLink v-if="row?.factionID" kind="faction" :id="row.factionID" />
      <template v-else>{{ $t('dungeon.unknown') }}</template>
    </dd>
    <dt>{{ $t(mission ? 'dungeon.column.missionLevel' : 'dungeon.filter.level') }}</dt>
    <dd>{{ row ? difficulty(row) : '—' }}</dd>
    <template v-if="mission">
      <template v-if="mission.item">
        <dt>{{ $t('dungeon.column.item') }}</dt>
        <dd>
          <GoodsLabel :goods="mission.item" />
          <p v-if="place">{{ $t(`dungeon.item.${place.kind}`) }}</p>
          <n-button
            v-for="spot in spots"
            :key="spot.room"
            size="tiny"
            :data-test="`find-${spot.room}`"
            @click="emit('find', spot.room, spot.ids)"
            >{{
              $t('dungeon.item.show', { room: roomName(spot.room), count: spot.ids.length })
            }}</n-button
          >
        </dd>
      </template>
      <dt>{{ $t('dungeon.column.reward') }}</dt>
      <dd>
        <GoodsLabel v-if="mission.reward" :goods="mission.reward" />
        <template v-else>{{ $t('dungeon.noReward') }}</template>
      </dd>
      <template v-if="mission.bonus">
        <dt>{{ $t('dungeon.column.bonus') }}</dt>
        <dd><GoodsLabel :goods="mission.bonus" :minutes="mission.bonus.minutes" /></dd>
      </template>
    </template>
  </dl>
  <section v-if="versions.length" data-test="versions">
    <h3>{{ $t('dungeon.versions') }}</h3>
    <ul>
      <li v-for="{ row: other, to } in versions" :key="other.id">
        <router-link :to="to">
          <EntityLink v-if="other.factionID" kind="faction" :id="other.factionID" />
          <template v-else>{{ $t('dungeon.unknown') }}</template>
          ·
          {{
            $t(mission ? 'dungeon.tier' : 'dungeon.level', { level: difficulty(other) })
          }}</router-link
        >
        <small class="muted">{{
          other.counts.rooms
            ? [$t('dungeon.rooms', { count: other.counts.rooms }), about(listCounts(other.counts))]
                .filter(Boolean)
                .join(' · ')
            : ''
        }}</small>
      </li>
    </ul>
  </section>
  <section>
    <h3>{{ $t('dungeon.sources.title') }}</h3>
    <p>{{ $t('dungeon.sources.client', { client: list.client }) }}</p>
    <p>{{ $t('dungeon.sources.guess') }}</p>
    <p>{{ $t('dungeon.sources.wiki') }} <WikiCredit :page="page" /></p>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import EntityLink from '@/shared/entity/EntityLink.vue';
import type { DungeonList, ItemPlace, Mission, Room, Site } from '../domain/data';
import type { WikiPage } from '../domain/spawns';
import GoodsLabel from './GoodsLabel.vue';
import WikiCredit from './WikiCredit.vue';
import { listCounts, useDungeonText } from './useDungeons';

/** 右边的“概要”：势力、难度、奖励、同名的其他版本和数据来源 */
const props = defineProps<{
  list: DungeonList;
  site?: Site;
  mission?: Mission;
  rooms: readonly Room[];
  place?: ItemPlace;
  /** 怪和波次用的 wiki 页面 */
  page?: WikiPage;
}>();
const emit = defineEmits<{ find: [room: number, ids: number[]] }>();
const { about, difficulty, roomName, siteKind } = useDungeonText(() => props.list);

const row = computed(() => props.mission ?? props.site);
/** 可能装着任务物品的箱子，按房间 */
const spots = computed(() =>
  props.rooms.flatMap(({ index, items }) => {
    const ids = items.map(({ id }) => id).filter((id) => props.place?.ids.includes(id));
    return ids.length ? [{ room: index, ids }] : [];
  }),
);
/** 游戏里叫同一个名字的：按势力、等级出了好几份，或者是不同年代的 */
const versions = computed<{ row: Site | Mission; to: RouteLocationRaw }[]>(() => {
  const { list, mission, site } = props;
  const same = <T extends Site | Mission>(rows: readonly T[], self: T) =>
    rows.filter(({ id, name }) => id !== self.id && name.en === self.name.en);
  if (mission) {
    return same(list.missions, mission).map((other) => ({
      row: other,
      to: { name: 'dungeon', params: { id: other.dungeonID }, query: { mission: other.id } },
    }));
  }
  if (!site) return [];
  return same(list.sites, site).map((other) => ({
    row: other,
    to: { name: 'dungeon', params: { id: other.id } },
  }));
});
</script>

<style scoped>
dl {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: var(--s2) var(--s4);
  margin: 0;
}
dt {
  color: var(--muted);
}
dd {
  margin: 0;
}
dd p {
  margin: var(--s1) 0;
}
h3 {
  margin: var(--s5) 0 var(--s2);
  font-size: var(--t-md);
}
section p {
  margin: 0 0 var(--s2);
  font-size: var(--t-sm);
  color: var(--muted);
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  padding: var(--s1) 0;
}
li small {
  display: block;
}
</style>
