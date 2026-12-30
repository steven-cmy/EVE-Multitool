<template>
  <MapShell
    v-model:panel="panel"
    v-model:open="sideOpen"
    :title="title || $t('dungeon.title')"
    :kicker="$t('dungeon.title')"
    :fine="$t('dungeon.fine', { client: list?.client || '—' })"
    :name="index === undefined ? undefined : text.roomName(index)"
    :tabs="[
      { id: 'room', label: $t('dungeon.panel.room') },
      { id: 'info', label: $t('dungeon.panel.info') },
    ]"
    :note="note"
    :full="full"
  >
    <template #canvas>
      <div
        ref="box"
        class="canvas"
        role="application"
        tabindex="0"
        :aria-label="title || $t('dungeon.title')"
        data-test="dungeon-canvas"
      />
      <CrossHint
        :text="edge === undefined ? undefined : $t('dungeon.back')"
        :share="edge ?? 0"
        @go="openRoom(undefined)"
      />
    </template>
    <template #notices>
      <p v-if="failure" role="alert">
        {{ $t('dungeon.failed') }}
        <n-button size="tiny" @click="retry">{{ $t('dungeon.retry') }}</n-button>
      </p>
    </template>
    <template #top>
      <div class="map-header header">
        <router-link :to="{ name: mission ? 'dungeons-missions' : 'dungeons' }">{{
          $t(mission ? 'dungeon.tab.missions' : 'dungeon.tab.sites')
        }}</router-link>
        <strong>{{ title }}</strong>
        <span v-if="index !== undefined && rooms && rooms.length > 1">{{
          text.roomName(index)
        }}</span>
      </div>
    </template>
    <template #corner>
      <DungeonOptions
        v-if="optionsOpen"
        v-model:hidden="hidden"
        v-model:rings="rings"
        :kinds="kinds"
      />
      <HudButton
        :icon="AdjustmentsHorizontal"
        :label="$t('dungeon.options.title')"
        :expanded="optionsOpen"
        data-test="options"
        @click="optionsOpen = !optionsOpen"
      />
    </template>
    <template #bottom>
      <RoomBar
        v-if="rooms && rooms.length > 1"
        :count="rooms.length"
        :index="index"
        @update:index="openRoom"
      />
      <div class="view-bar bar" role="toolbar" :aria-label="$t('dungeon.view.label')">
        <HudButton
          class="flat"
          :label="$t('dungeon.view.top')"
          toggle
          :on="top"
          data-test="top"
          @click="top = !top"
          >{{ top ? '2D' : '3D' }}</HudButton
        >
        <HudButton
          :icon="Focus2"
          :label="$t('dungeon.view.reset')"
          data-test="reset"
          @click="scene?.reset()"
        />
        <FullButton v-model="full" />
      </div>
    </template>
    <template v-if="list && rooms" #default>
      <RoomPanel
        v-if="panel === 'room'"
        :rooms="rooms"
        :room="room"
        :selected="selected"
        :place="place"
        @room="openRoom"
        @pick="pickRow"
      />
      <InfoPanel
        v-else
        :list="list"
        :site="mission ? undefined : site"
        :mission="mission"
        :rooms="rooms"
        :place="place"
        @find="find"
      />
    </template>
  </MapShell>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { AdjustmentsHorizontal, Focus2 } from '@vicons/tabler';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import CrossHint from '@/shared/hud/CrossHint.vue';
import FullButton from '@/shared/hud/FullButton.vue';
import HudButton from '@/shared/hud/HudButton.vue';
import MapShell from '@/shared/hud/MapShell.vue';
import { useFullView } from '@/shared/hud/useFullView';
import { itemPlace, type Kind, KINDS, type Room, thingsIn } from '../domain/data';
import { loadRooms } from '../domain/load';
import DungeonOptions from './DungeonOptions.vue';
import InfoPanel from './InfoPanel.vue';
import RoomBar from './RoomBar.vue';
import RoomPanel from './RoomPanel.vue';
import { DungeonScene, type SceneTexts } from './dungeonScene';
import { roomCounts, useDungeons, useDungeonText } from './useDungeons';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const { list, error, load } = useDungeons();
const text = useDungeonText(() => list.value);

const id = computed(() => Number(route.params.id));
const wanted = computed(() => Number(route.query.mission) || undefined);
const site = computed(() => list.value?.siteByID.get(id.value));
/** 从任务点进来的；直接打开网址、又不是站点时，用第一个用到它的任务 */
const mission = computed(() => {
  const mine = list.value?.missions.filter(({ dungeonID }) => dungeonID === id.value) ?? [];
  return mine.find((one) => one.id === wanted.value) ?? (site.value ? undefined : mine[0]);
});
const title = computed(() => text.official((mission.value ?? site.value)?.name));

// ---------- 房间 ----------
const rooms = shallowRef<Room[]>();
const roomsFailed = ref(false);
const missing = ref(false);
let ticket = 0;
const fetchRooms = async () => {
  const mine = ++ticket;
  roomsFailed.value = missing.value = false;
  rooms.value = undefined;
  try {
    const found = await loadRooms(id.value);
    if (mine !== ticket) return;
    rooms.value = found?.length ? found : undefined;
    missing.value = !rooms.value;
  } catch {
    if (mine === ticket) roomsFailed.value = true;
  }
};
const failure = computed(() => !!error.value || roomsFailed.value);
const note = computed(() => {
  if (missing.value) return t('dungeon.noRooms');
  return rooms.value || failure.value ? undefined : t('dungeon.loading');
});
const retry = () => {
  if (error.value) void load();
  if (roomsFailed.value) void fetchRooms();
};

/** 第几间（从 0 数）；只有一间的没有总览 */
const index = computed(() => {
  const count = rooms.value?.length ?? 0;
  if (count === 1) return 0;
  const number = Number(route.query.room);
  return Number.isInteger(number) && number >= 1 && number <= count ? number - 1 : undefined;
});
const room = computed(() => (index.value === undefined ? undefined : rooms.value?.[index.value]));
const openRoom = (next: number | undefined) => {
  if (next === index.value) return;
  // 没有值的不会写进网址
  void router.push({ query: { ...route.query, room: next === undefined ? next : next + 1 } });
};

// ---------- 选中 ----------
const picked = shallowRef<number[]>([]);
const selected = computed(() =>
  picked.value.length === 1 && room.value
    ? thingsIn(room.value).find((thing) => thing.id === picked.value[0])
    : undefined,
);
const place = computed(() =>
  mission.value?.item && rooms.value ? itemPlace(rooms.value) : undefined,
);
const pickRow = (next: number | undefined) => {
  picked.value = next === undefined ? [] : [next];
  if (next !== undefined) scene.value?.focus(next);
};
/** 去那一间，把可能装着任务物品的箱子都标出来 */
let marking: number[] | undefined;
const find = async (target: number, ids: number[]) => {
  if (target === index.value) picked.value = ids;
  else {
    marking = ids;
    openRoom(target);
  }
  await nextTick();
  if (ids.length === 1) panel.value = 'room';
};

// ---------- 界面 ----------
const panel = ref<'room' | 'info'>('room');
const sideOpen = ref(true);
const optionsOpen = ref(false);
const hidden = ref<ReadonlySet<Kind>>(new Set());
const rings = ref(true);
const top = ref(false);
const full = useFullView(() => {
  const { value: open } = optionsOpen;
  optionsOpen.value = false;
  return open;
});
/** 这一间（总览时是全部）有的种类和数量 */
const kinds = computed(() => {
  const shown = room.value ? [room.value] : (rooms.value ?? []);
  const counts = shown.map(roomCounts);
  return KINDS.map(
    (kind) => [kind, counts.reduce((sum, count) => sum + (count[kind] ?? 0), 0)] as const,
  ).filter(([, count]) => count);
});

// ---------- 画面 ----------
const box = ref<HTMLElement>();
const scene = shallowRef<DungeonScene>();
const texts = computed<SceneTexts>(() => ({
  room: text.roomName,
  about: (one) => text.about(roomCounts(one)),
  gate: ({ to, sure }) =>
    to === undefined
      ? t('dungeon.gate.unknown')
      : `→ ${text.roomName(to)}${sure ? '' : ` ${t('dungeon.gate.guess')}`}`,
  thing: text.thingName,
  landing: t('dungeon.landing.name'),
  away: text.away,
}));
/** 单间缩小到头后还要继续多少才回总览 */
const edge = ref<number>();
let fading: ReturnType<typeof setTimeout> | undefined;
const HINT_MS = 3000;
const onEdge = (share: number | undefined) => {
  clearTimeout(fading);
  if (share !== undefined && share >= 1) {
    edge.value = undefined;
    return openRoom(undefined);
  }
  edge.value = share;
  if (share !== undefined) fading = setTimeout(() => (edge.value = undefined), HINT_MS);
};
onMounted(() => {
  scene.value = new DungeonScene(
    box.value!,
    {
      onPick: (next) => {
        picked.value = next === undefined ? [] : [next];
        if (next !== undefined) panel.value = 'room';
      },
      onRoom: openRoom,
      onEdge,
    },
    texts.value,
  );
  watch(id, () => void fetchRooms(), { immediate: true });
  // 房间到了以后 index 才算得出来，两样放在一起看
  watch([rooms, index], ([next = [], nth], [before]) => {
    edge.value = undefined;
    picked.value = marking ?? [];
    marking = undefined;
    if (next === before) scene.value?.show(nth);
    else scene.value?.setRooms(next, nth);
  });
  watch(texts, (next) => scene.value?.setTexts(next));
  watch(picked, (next) => scene.value?.setPicked(next));
  watch([hidden, rings, top], () =>
    scene.value?.setOptions({ hidden: hidden.value, rings: rings.value, top: top.value }),
  );
});
onBeforeUnmount(() => {
  ticket++;
  clearTimeout(fading);
  scene.value?.dispose();
});
</script>

<style scoped>
.header {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s3);
  padding: var(--s2) var(--s3);
  color: #e6ebf3;
  background: rgb(11 15 22 / 0.9);
}
.header a {
  color: #8d97a8;
}
.bar {
  display: flex;
  gap: var(--s1);
}
.flat {
  font-weight: 700;
}
</style>
