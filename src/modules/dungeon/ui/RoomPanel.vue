<template>
  <ul v-if="!room" class="rooms">
    <li v-for="item in rooms" :key="item.index">
      <button type="button" :data-test="`room-${item.index}`" @click="emit('room', item.index)">
        <strong>{{ roomName(item.index) }}</strong>
        <span v-if="item.name" class="muted">{{ item.name }}</span>
        <small v-if="item.message" class="tag" data-test="has-message">{{
          $t('dungeon.message.title')
        }}</small>
        <small class="muted">{{ about(roomCounts(item)) || $t('dungeon.room.empty') }}</small>
      </button>
      <p v-for="[line, count] in exits(item)" :key="line" class="muted">
        → {{ line }}<template v-if="count > 1"> × {{ count }}</template>
      </p>
    </li>
  </ul>
  <template v-else>
    <RoomMessage v-if="room.message" :key="room.index" :message="room.message" />
    <ThingCard
      v-if="selected"
      :key="selected.id"
      :thing="selected"
      :room="room"
      :name="thingName(selected)"
      :away="selected.away === undefined ? undefined : away(selected.away)"
      :note="noteOf(selected)"
      :wave="waves.get(selected.id)"
      :mates="mates"
      @pick="(id) => emit('pick', id)"
      @close="emit('pick', undefined)"
      @room="(index) => emit('room', index)"
    />
    <RoomRats
      :room="room.index"
      :lit="lit"
      :failed="failed"
      @pick="(groups) => emit('groups', groups)"
      @table="emit('table')"
      @retry="emit('retry')"
    />
    <p class="muted" data-test="landing">
      {{ $t('dungeon.landing.name') }}
      <template v-if="landing === 'none'">· {{ $t('dungeon.unknown') }}</template>
      <template v-else-if="landing !== 'sure'">{{ $t('dungeon.gate.guess') }}</template>
      <HelpHint :label="$t('dungeon.help')">{{ $t(`dungeon.landing.${landing}`) }}</HelpHint>
    </p>
    <details v-for="{ kind, count, lines } in groups" :key="kind" :open="!FOLDED.has(kind)">
      <summary>
        <KindIcon :kind="kind" />{{ kindName(kind) }} <span class="muted">{{ count }}</span>
      </summary>
      <ul class="things">
        <li v-for="line in lines" :key="line.thing.id">
          <button
            type="button"
            :class="{ on: line.thing.id === selected?.id }"
            @click="emit('pick', line.thing.id)"
          >
            <span>{{ line.name }}</span>
            <span v-if="line.count > 1" class="muted">× {{ line.count }}</span>
            <span v-if="waves.get(line.thing.id)" class="muted">{{
              waves.get(line.thing.id)
            }}</span>
            <span class="far">{{ line.away }}</span>
          </button>
        </li>
      </ul>
    </details>
  </template>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { type ItemPlace, KINDS, type Room, samePlace, type Thing, thingsIn } from '../domain/data';
import type { Group } from '../domain/spawns';
import KindIcon from './KindIcon.vue';
import RoomMessage from './RoomMessage.vue';
import RoomRats from './RoomRats.vue';
import ThingCard from './ThingCard.vue';
import { roomCounts, useDungeonText } from './useDungeons';

/** 右边的“房间”：总览时列出各间，进了一间列出里面的东西 */
const props = defineProps<{
  rooms: readonly Room[];
  room?: Room;
  selected?: Thing;
  /** 任务物品在哪些箱子里 */
  place?: ItemPlace;
  /** 正在看的几群怪 */
  lit: readonly Group[];
  /** 怪的数据没有读到 */
  failed: boolean;
  /** 刷怪点 → 第几波刷 */
  waves: ReadonlyMap<number, string>;
  /** 列不列看不见的东西 */
  unseen: boolean;
  /** 列不列布景 */
  scenery: boolean;
}>();
const emit = defineEmits<{
  room: [index: number];
  pick: [id: number | undefined];
  groups: [groups: readonly Group[]];
  table: [];
  retry: [];
}>();
const { t } = useI18n();
const { about, away, kindName, roomName, thingName } = useDungeonText(() => undefined);
const landing = computed(() => {
  const spot = props.room?.landing;
  if (!spot) return 'none';
  return spot.beacon ? 'near' : spot.sure ? 'sure' : 'guess';
});

/** 这一间的门都通向哪里；去同一处的合成一行 */
const exits = ({ gates }: Room) => {
  const lines = new Map<string, number>();
  for (const { to, sure } of gates) {
    const line =
      to === undefined
        ? t('dungeon.gate.unknown')
        : `${roomName(to)}${sure ? '' : ` ${t('dungeon.gate.guess')}`}`;
    lines.set(line, (lines.get(line) ?? 0) + 1);
  }
  return lines;
};
const noteOf = ({ id }: Thing) =>
  props.place?.ids.includes(id) ? t(`dungeon.item.${props.place.kind}`) : undefined;
/** 炮台、箱子等逐个列出；普通建筑、云、矿石很多，同样的合成一行，写最近的 */
const MERGED: ReadonlySet<string> = new Set(['structure', 'scenery', 'cloud', 'ore', 'unseen']);
/** 先收起来的：上面几种，和只有距离可看的刷怪点 */
const FOLDED: ReadonlySet<string> = new Set([...MERGED, 'spawn']);
const things = computed(() =>
  (props.room ? thingsIn(props.room) : []).filter(
    ({ kind }) => (props.unseen || kind !== 'unseen') && (props.scenery || kind !== 'scenery'),
  ),
);
const mates = computed(() => {
  const { selected } = props;
  if (!selected) return [];
  return things.value.filter(({ id, at }) => id !== selected.id && samePlace(at, selected.at));
});
const groups = computed(() => {
  return KINDS.flatMap((kind) => {
    const mine = things.value.filter((thing) => thing.kind === kind);
    if (!mine.length) return [];
    const lines = new Map<string, { thing: Thing; name: string; count: number; away: string }>();
    for (const thing of mine) {
      const name = thingName(thing);
      const key = MERGED.has(kind) ? name : String(thing.id);
      const line = lines.get(key);
      if (line) line.count += 1;
      else {
        const far = thing.away === undefined ? '' : away(thing.away);
        lines.set(key, { thing, name, count: 1, away: far });
      }
    }
    return [{ kind, count: mine.length, lines: [...lines.values()] }];
  });
});
</script>

<style scoped>
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
button {
  width: 100%;
  font: inherit;
  text-align: left;
  color: var(--text);
  background: none;
  border: 0;
  cursor: pointer;
}
button:hover {
  background: var(--button-bg-hover);
}
.rooms li {
  padding-bottom: var(--s2);
  border-bottom: 1px solid var(--line);
}
.rooms button {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s2);
  padding: var(--s2);
}
.rooms small {
  flex-basis: 100%;
}
.rooms .tag {
  flex-basis: auto;
  align-self: center;
  padding: 0 var(--s1);
  font-size: var(--t-xs);
  color: var(--text-soft);
  border: 1px solid var(--line);
}
.rooms p {
  margin: 0;
  padding: 0 var(--s2);
  font-size: var(--t-sm);
}
summary {
  padding: var(--s2) 0;
  cursor: pointer;
}
summary > .kind-icon {
  margin-right: var(--s2);
  vertical-align: -3px;
}
.things button {
  display: flex;
  gap: var(--s2);
  padding: 2px var(--s2);
  font-size: var(--t-sm);
}
.things .on {
  background: var(--accent-soft);
}
.far {
  flex: none;
  margin-left: auto;
  color: var(--text-soft);
}
</style>
