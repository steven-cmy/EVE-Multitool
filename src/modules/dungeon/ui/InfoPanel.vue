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
    <dd>{{ row ? difficulty(row) + scale : '—' }}</dd>
    <template v-if="site?.anomaly">
      <dt>{{ $t('dungeon.anomaly') }}</dt>
      <dd data-test="anomaly">{{ site.anomaly }} / 10</dd>
    </template>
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
              rooms.length > 1
                ? $t('dungeon.item.show', { room: roomName(spot.room), count: spot.ids.length })
                : $t('dungeon.item.showHere', { count: spot.ids.length })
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
  <EscalationList v-if="site" :list="list" :site="site" />
  <section v-if="others.length" data-test="versions">
    <h3>{{ $t('dungeon.versions') }}</h3>
    <ul>
      <li v-for="{ version, row: other, to } in others" :key="other.id">
        <router-link :to="to">{{
          [official(other.name), featureText(version)].filter(Boolean).join(' · ')
        }}</router-link>
        <!-- 和这一版一样的不写 -->
        <small v-if="other.factionID !== row?.factionID">
          <EntityLink v-if="other.factionID" kind="faction" :id="other.factionID" />
          <template v-else>{{ $t('dungeon.unknown') }}</template>
        </small>
        <small v-if="difficulty(other) !== (row && difficulty(row))">{{
          $t(mission ? 'dungeon.tier' : 'dungeon.level', { level: difficulty(other) })
        }}</small>
        <small v-if="version.feature?.kind !== 'counts'" class="muted">{{ size(other) }}</small>
      </li>
    </ul>
  </section>
  <section>
    <h3>
      {{ $t('dungeon.sources.title') }}
      <HelpHint :label="$t('dungeon.help')">
        <p>{{ $t('dungeon.sources.client', { client: list.client }) }}</p>
        <p>{{ $t('dungeon.sources.guess') }}</p>
      </HelpHint>
    </h3>
    <p>{{ $t('dungeon.sources.wiki') }} <WikiCredit :page="page" /></p>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import EntityLink from '@/shared/entity/EntityLink.vue';
import type { DungeonList, ItemPlace, Mission, Room, Site } from '../domain/data';
import type { WikiPage } from '../domain/spawns';
import EscalationList from './EscalationList.vue';
import GoodsLabel from './GoodsLabel.vue';
import HelpHint from '@/shared/ui/HelpHint.vue';
import WikiCredit from './WikiCredit.vue';
import { dungeonOf, type Version } from '../domain/versions';
import { useDungeonText } from './useDungeons';

/** 右边的“概要”：势力、难度、奖励、同名的其他版本和数据来源 */
const props = defineProps<{
  list: DungeonList;
  site?: Site;
  mission?: Mission;
  /** 同名的几个版本，包括正在看的 */
  versions: readonly Version[];
  rooms: readonly Room[];
  place?: ItemPlace;
  /** 怪和波次用的 wiki 页面 */
  page?: WikiPage;
}>();
const emit = defineEmits<{ find: [room: number, ids: number[]] }>();
const { difficulty, featureText, official, roomName, siteKind, size } = useDungeonText(
  () => props.list,
);

const row = computed(() => props.mission ?? props.site);
/** 站点的难度是 1 到 5；DED 评级自己带着刻度，入侵的 9 不在这个刻度里 */
const scale = computed(() => {
  const { site, mission } = props;
  return !mission && site && !site.ded && site.level >= 1 && site.level <= 5 ? ' / 5' : '';
});
/** 可能装着任务物品的箱子，按房间 */
const spots = computed(() =>
  props.rooms.flatMap(({ index, items }) => {
    const ids = items.map(({ id }) => id).filter((id) => props.place?.ids.includes(id));
    return ids.length ? [{ room: index, ids }] : [];
  }),
);
/** 按势力、等级出了好几份，或者是不同年代的 */
const others = computed(() =>
  props.versions
    .filter(({ row: other }) => row.value && dungeonOf(other) !== dungeonOf(row.value))
    .map((version) => ({
      version,
      row: version.row,
      to: {
        name: 'dungeon',
        params: { id: dungeonOf(version.row) },
        query: 'dungeonID' in version.row ? { mission: version.row.id } : {},
      },
    })),
);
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
  margin-inline-start: var(--s3);
}
li small.muted {
  display: block;
  margin: 0;
}
</style>
