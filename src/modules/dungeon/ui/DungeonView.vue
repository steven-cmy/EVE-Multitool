<template>
  <MapShell
    v-model:panel="panel"
    v-model:open="sideOpen"
    :title="title || $t('dungeon.title')"
    :kicker="$t('dungeon.title')"
    :fine="$t('dungeon.fine', { client: list?.client || '—' })"
    :name="shownRoom"
    :tabs="[
      { id: 'room', label: $t('dungeon.panel.room') },
      { id: 'rats', label: $t('dungeon.panel.rats') },
      ...(ores.length ? [{ id: 'mining' as const, label: $t('dungeon.panel.mining') }] : []),
      { id: 'check', label: $t('dungeon.panel.check') },
      { id: 'info', label: $t('dungeon.panel.info') },
    ]"
    :note="note"
    :full="full"
  >
    <template #fine>
      {{ $t('dungeon.fine', { client: list?.client || '—' }) }}
      <template v-if="page">{{ $t('dungeon.sources.wiki') }} <WikiCredit :page="page" /></template>
    </template>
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
      <LoadingNote :now="loadingNote" />
    </template>
    <template #top>
      <div class="map-header header">
        <router-link :to="{ name: mission ? 'dungeons-missions' : 'dungeons' }">{{
          $t(mission ? 'dungeon.tab.missions' : 'dungeon.tab.sites')
        }}</router-link>
        <strong>{{ title }}</strong>
        <span v-if="shownRoom">{{ shownRoom }}</span>
        <small v-if="feature" data-test="feature">{{ feature }}</small>
      </div>
    </template>
    <template #corner>
      <DungeonOptions
        v-if="optionsOpen"
        v-model:hidden="hidden"
        v-model:rings="rings"
        v-model:scenery="sceneryShown"
        v-model:unseen="unseenShown"
        v-model:models="modelsShown"
        v-model:quality="mapQuality"
        :kinds="kinds"
        :has-models="modelsAvailable()"
        :tunable="tunable"
        :still="still"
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
      <div class="view-bar bar">
        <MapCompass
          v-if="mode === '3d'"
          :turn="turn"
          @north="scene?.faceNorth()"
          @top="scene?.lookDown()"
        />
        <div class="row" role="toolbar" :aria-label="$t('dungeon.view.label')">
          <HudButton
            :icon="Focus2"
            :label="$t('dungeon.view.reset')"
            data-test="reset"
            @click="scene?.reset()"
          />
          <ModeButton v-model="mode" data-test="mode" />
          <FullButton v-model="full" />
        </div>
      </div>
    </template>
    <template v-if="list && rooms" #default>
      <RoomPanel
        v-if="panel === 'room'"
        :rooms="rooms"
        :room="room"
        :selected="selected"
        :place="place"
        :lit="lit"
        :failed="spawnsFailed"
        :waves="waves"
        :unseen="unseenShown"
        :scenery="sceneryShown"
        @room="openRoom"
        @pick="pickRow"
        @groups="showGroups"
        @table="panel = 'rats'"
        @retry="fetchSpawns"
      />
      <RatsPanel
        v-else-if="panel === 'rats'"
        :key="id"
        :lit="lit"
        :failed="spawnsFailed"
        :mission="!!mission"
        @pick="showGroups"
        @retry="fetchSpawns"
      />
      <MiningPanel
        v-else-if="panel === 'mining' && ores.length"
        :key="id"
        :rooms="ores"
        :single="rooms.length === 1"
        :picked="picked"
        @show="mark"
      />
      <CheckPanel
        v-else-if="panel === 'check'"
        :key="id"
        :site="(mission ?? site)?.name"
        :index="index"
        :spawns-failed="spawnsFailed"
        @retry="fetchSpawns"
      />
      <InfoPanel
        v-else
        :list="list"
        :site="mission ? undefined : site"
        :mission="mission"
        :versions="versions"
        :rooms="rooms"
        :place="place"
        :page="page"
        @find="find"
      />
    </template>
  </MapShell>
</template>

<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  watch,
} from 'vue';
import { AdjustmentsHorizontal, Focus2 } from '@vicons/tabler';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import CrossHint from '@/shared/hud/CrossHint.vue';
import FullButton from '@/shared/hud/FullButton.vue';
import HudButton from '@/shared/hud/HudButton.vue';
import { modelsAvailable } from '@/core/backend/models';
import { loadDungeonModels } from '@/modules/items';
import MapCompass from '@/shared/hud/MapCompass.vue';
import { useMapMode } from '@/shared/hud/mapMode';
import ModeButton from '@/shared/hud/ModeButton.vue';
import LoadingNote from '@/shared/hud/LoadingNote.vue';
import MapShell from '@/shared/hud/MapShell.vue';
import { useFullView } from '@/shared/hud/useFullView';
import { itemPlace, type Kind, KINDS, type Room, thingsIn } from '../domain/data';
import { loadRooms, loadSpawns, type SpawnData } from '../domain/load';
import { buildPlan, type Group, marksOf } from '../domain/spawns';
import { oreRooms } from '../domain/mining';
import { whenOf } from '../domain/waves';
import { dungeonOf, type Version, versionsOf } from '../domain/versions';
import DungeonOptions from './DungeonOptions.vue';
import InfoPanel from './InfoPanel.vue';
import MiningPanel from './MiningPanel.vue';
import RatsPanel from './RatsPanel.vue';
import RoomBar from './RoomBar.vue';
import RoomPanel from './RoomPanel.vue';
import WikiCredit from './WikiCredit.vue';
import { type Band, DungeonScene, type SceneTexts } from './dungeonScene';
import { FIT_MIX, type FitMix } from './fitMix';
import { RATS, type RatData, useRatText } from './useRatText';
import { SceneModels } from './sceneModels';
import { modelsShown, sceneryShown, unseenShown } from './switches';
import { roomCounts, useDungeons, useDungeonText } from './useDungeons';
import { keepOnBack } from '@/shared/back/pageMemory';
import { mapQuality } from '@/shared/quality/mapQuality';
import { mayLower, slowQuality } from '@/shared/quality/quality';

/** 连着装配引擎，点开这一栏才加载 */
const CheckPanel = defineAsyncComponent(() => import('./CheckPanel.vue'));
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
/** 同名的几个版本；标题下面写清楚正在看哪一个 */
const versions = computed((): Version[] => {
  if (!list.value) return [];
  if (mission.value) return versionsOf(list.value, list.value.missions, mission.value);
  return site.value ? versionsOf(list.value, list.value.sites, site.value) : [];
});
const feature = computed(() => {
  const mine = versions.value.find(({ row }) => dungeonOf(row) === id.value);
  return mine && mine.feature?.kind !== 'same' ? text.featureText(mine) : undefined;
});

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

// ---------- 会刷的怪 ----------
const spawns = shallowRef<SpawnData>();
const spawnsFailed = ref(false);
const fetchSpawns = async () => {
  spawnsFailed.value = false;
  try {
    spawns.value = await loadSpawns();
  } catch {
    spawnsFailed.value = true;
  }
};
void fetchSpawns();
const rats = computed((): RatData | undefined => {
  const { value: data } = spawns;
  return data && rooms.value
    ? {
        plan: buildPlan(data.file, data.npcs, rooms.value, id.value),
        names: data.npcs.names,
        sections: data.npcs.sections,
        rooms: rooms.value,
      }
    : undefined;
});
provide(RATS, rats);
provide(FIT_MIX, shallowRef<FitMix>());
const page = computed(() => rats.value?.plan.page);
const ratText = useRatText(() => rats.value);
/** 正在看的几群怪：点了哪一行，或者点了图上的哪座炮台 */
const lit = shallowRef<readonly Group[]>([]);
const marks = computed(() => {
  const found = new Map<number, Group[]>();
  for (const group of rats.value?.plan.groups ?? [])
    for (const thing of group.things) found.set(thing, [...(found.get(thing) ?? []), group]);
  const all = new Map(rooms.value?.flatMap(({ items }) => items).map((thing) => [thing.id, thing]));
  return new Map(
    [...found].map(([thing, groups]) => {
      const one = all.get(thing);
      // 一间的炮台是一群，各是各的种类
      const list = groups.flatMap(({ rats: all }) =>
        all.filter(({ kinds }) => kinds[0]?.id === one?.typeID),
      );
      return [thing, marksOf(list).map(({ code }) => code)] as const;
    }),
  );
});
/** 刷怪点 → “初始”“第 1 到 6 波”；怪的数据没有读到时，客户端里有的照样写 */
const waves = computed(() => {
  const groups = rats.value?.plan.groups ?? [];
  return new Map(
    (rooms.value ?? []).flatMap((one) =>
      one.spawns.map((spawn) => [spawn.id, ratText.whens(whenOf(spawn, one, groups))] as const),
    ),
  );
});
/** 正在看的那几群，把 wiki 写的距离画成圈 */
const bands = computed((): Band[] => {
  const found = new Map<string, Band>();
  for (const group of lit.value) {
    const { room: nth, away } = group;
    if (nth === undefined || !away) continue;
    const text = `${ratText.wave(group)} · ${ratText.range(away, ratText.away)}`;
    found.set(`${nth} ${text}`, { room: nth, range: away, text });
  }
  return [...found.values()];
});

/** 第几间（从 0 数）；只有一间的没有总览 */
const index = computed(() => {
  const count = rooms.value?.length ?? 0;
  if (count === 1) return 0;
  const number = Number(route.query.room);
  return Number.isInteger(number) && number >= 1 && number <= count ? number - 1 : undefined;
});
/** 只有一间的不写第几间 */
const shownRoom = computed(() =>
  index.value === undefined || rooms.value?.length === 1 ? undefined : text.roomName(index.value),
);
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
const pickThing = (next: number | undefined) => {
  picked.value = next === undefined ? [] : [next];
  lit.value = rats.value?.plan.groups.filter(({ things }) => things.includes(next!)) ?? [];
};
const pickRow = (next: number | undefined) => {
  pickThing(next);
  if (next !== undefined) scene.value?.focus(next);
};
/** 点了一行怪：图上画出离落点多远，炮台标出来；在别的房间时过去 */
const showGroups = (groups: readonly Group[]) => {
  lit.value = groups;
  const target = groups.find(({ room: nth }) => nth !== undefined)?.room;
  if (target === undefined) return void (picked.value = []);
  const here = groups.some(({ room: nth }) => nth === index.value) ? index.value! : target;
  const ids = groups.filter(({ room: nth }) => nth === here).flatMap(({ things }) => things);
  if (here === index.value) picked.value = ids;
  else {
    marking = ids;
    openRoom(here);
  }
};
/** 去那一间，把这几样都标出来 */
let marking: number[] | undefined;
const mark = (target: number, ids: number[]) => {
  if (target === index.value) picked.value = ids;
  else {
    marking = ids;
    openRoom(target);
  }
};
/** 可能装着任务物品的箱子 */
const find = async (target: number, ids: number[]) => {
  mark(target, ids);
  await nextTick();
  if (ids.length === 1) panel.value = 'room';
};

// ---------- 界面 ----------
const panel = ref<'room' | 'rats' | 'mining' | 'check' | 'info'>('room');
/** 能采集的；没有的副本不显示这一栏 */
const ores = computed(() => oreRooms(rooms.value ?? []));
watch([rooms, ores], ([loaded, { length }]) => {
  if (loaded && !length && panel.value === 'mining') panel.value = 'room';
});
const sideOpen = ref(true);
const optionsOpen = ref(false);
const hidden = ref<ReadonlySet<Kind>>(new Set());
const rings = ref(true);
/** 和星图记的是同一个 */
const { chosen: mode } = useMapMode();
/** 罗盘转了多少度 */
const turn = ref(0);
keepOnBack('dungeon.panel', panel);
keepOnBack('dungeon.sideOpen', sideOpen);
keepOnBack('dungeon.hidden', hidden);
keepOnBack('dungeon.rings', rings);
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
  ).filter(([kind, count]) => count && kind !== 'unseen' && kind !== 'scenery');
});
/** 不画的种类：在菜单里关掉的，加上默认不显示的两种 */
const hiddenKinds = computed(
  (): ReadonlySet<Kind> =>
    new Set([
      ...hidden.value,
      ...(sceneryShown.value ? [] : (['scenery'] as const)),
      ...(unseenShown.value ? [] : (['unseen'] as const)),
    ]),
);
// 关掉布景时，正选着的布景也取消
watch(sceneryShown, (on) => {
  if (!on && selected.value?.kind === 'scenery') pickThing(undefined);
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
  landingNear: t('dungeon.landing.nearName'),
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
// ---------- 模型 ----------
const still = ref(!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const progress = shallowRef<{ done: number; total: number }>();
const loadingNote = computed(
  () =>
    progress.value && {
      text: t('dungeon.loadingModels'),
      count: `${progress.value.done} / ${progress.value.total}`,
    },
);
/** 有打包好的数据才有画质可选 */
const tunable = ref(false);
const quality = () => {
  const { items } = mapQuality.value;
  return { ...items, motion: items.motion && !still.value };
};
const mayMeasure = () => mayLower(mapQuality.value, 'medium');
let models: SceneModels | undefined;
let modelsTicket = 0;
const dropModels = () => {
  modelsTicket++;
  scene.value?.setModels(undefined);
  models?.dispose();
  models = undefined;
};
const putModels = async () => {
  dropModels();
  if (!modelsShown.value) return;
  const mine = modelsTicket;
  try {
    const found = await loadDungeonModels();
    if (!found || mine !== modelsTicket) return;
    tunable.value = found.tunable;
    models = new SceneModels(found.create, quality(), mayMeasure(), {
      onChange: () => scene.value?.refresh(),
      onLoading: (next) => (progress.value = next),
      onSlow: () => (mapQuality.value = slowQuality('medium')),
    });
    scene.value?.setModels(models);
  } catch (error) {
    // 显卡不支持，或者没有下载成：只画图标
    console.warn('[dungeon] no models:', error);
  }
};
watch(mapQuality, () => models?.setQuality(quality(), mayMeasure()));
onMounted(() => {
  scene.value = new DungeonScene(
    box.value!,
    {
      onPick: (next) => {
        pickThing(next);
        // 正在看总表、又点了炮台：留在总表，里面对应的行会亮
        if (next !== undefined && (panel.value !== 'rats' || !lit.value.length))
          panel.value = 'room';
      },
      onRoom: openRoom,
      onEdge,
      onTurn: (degrees) => (turn.value = degrees),
    },
    texts.value,
  );
  watch(id, () => void fetchRooms(), { immediate: true });
  // 房间到了以后 index 才算得出来，两样放在一起看
  watch([rooms, index], ([next = [], nth], [before]) => {
    edge.value = undefined;
    if (!marking) lit.value = [];
    picked.value = marking ?? [];
    marking = undefined;
    if (next === before) scene.value?.show(nth);
    else scene.value?.setRooms(next, nth);
  });
  watch(
    [marks, bands, waves],
    () => scene.value?.setRats({ marks: marks.value, bands: bands.value, waves: waves.value }),
    { immediate: true },
  );
  watch([modelsShown, modelsAvailable], () => void putModels(), { immediate: true });
  watch(texts, (next) => scene.value?.setTexts(next));
  watch(picked, (next) => scene.value?.setPicked(next));
  watch(
    [hiddenKinds, rings, mode],
    () =>
      scene.value?.setOptions({
        hidden: hiddenKinds.value,
        rings: rings.value,
        mode: mode.value,
      }),
    { immediate: true },
  );
});
onBeforeUnmount(() => {
  ticket++;
  clearTimeout(fading);
  dropModels();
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
.header small {
  flex-basis: 100%;
  color: #8d97a8;
}
.bar {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--s1);
}
.row {
  display: flex;
  gap: var(--s1);
}
</style>
