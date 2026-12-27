<template>
  <MapShell
    v-model:panel="tab"
    v-model:open="sideOpen"
    :title="$t('map.local.title')"
    :name="systemName"
    :tabs="tabs"
    :note="data?.loading || state === 'loading' ? $t('map.local.loading') : undefined"
    :full="full"
  >
    <template #canvas>
      <div
        ref="container"
        class="canvas"
        role="application"
        tabindex="0"
        :aria-label="$t('map.local.title')"
      />
      <BodyStack
        v-if="stack"
        :stack="stack"
        :reference="referenceBody"
        :selected="selected"
        @select="(id) => pickRow(id)"
        @menu="openMenu"
        @pointerenter="keepStack"
        @pointerleave="leaveStack"
      />
      <MapMenu ref="menu" />
    </template>
    <template #notices>
      <p v-if="state === 'failed'" role="alert">
        {{ $t('map.local.failed') }}
        <n-button size="tiny" @click="load(false)">{{ $t('map.retry') }}</n-button>
      </p>
      <p v-else-if="state === 'missing'" role="alert">{{ $t('map.local.missing') }}</p>
      <p v-else-if="data?.failed && !data.loading" role="alert">
        {{ $t('map.local.incomplete', { count: data.failed }) }}
        <n-button size="tiny" @click="load(false)">{{ $t('map.retry') }}</n-button>
      </p>
      <p v-if="failedSources.length" role="alert">
        {{ $t('map.sourceFailed', { names: failedSourceNames }) }}
        <n-button size="tiny" @click="ensureSources(failedSources)">{{ $t('map.retry') }}</n-button>
      </p>
      <ModelDownloads />
    </template>
    <template v-if="universe" #top>
      <MapHeader
        v-if="here"
        in-system-map
        :universe="universe"
        :system="here"
        :chosen="[here.regionID, here.constellationID]"
        :sovereignty="sourceValues.sovereignty"
        @destination="(id) => plan('to', id)"
      />
      <MapSearch v-model:open="searchOpen" :systems="systems" @system="open" />
    </template>
    <template #corner>
      <BodyOptions
        v-if="optionsOpen"
        v-model:hidden="hidden"
        v-model:labels="labels"
        :kinds="kinds"
      />
      <HudButton
        game="more"
        :size="16"
        :label="$t('map.local.options')"
        :expanded="optionsOpen"
        data-test="map-more"
        @click="optionsOpen = !optionsOpen"
      />
    </template>
    <template #bottom>
      <MapViewBar
        v-model:mode="mode"
        v-model:full="full"
        :turn="turn"
        :here-label="$t('map.local.here')"
        :selected-label="$t('map.local.zoomSelected')"
        @go="goHere"
        @recenter="recenter"
        @north="map?.faceNorth()"
      />
    </template>
    <template v-if="tab === 'selected'">
      <BodyPanel
        v-if="selectedBody"
        :body="selectedBody"
        :bodies="byID"
        :reference="referenceBody"
        :is-reference="selected === reference"
        :system-id="systemID"
        :lang="lang"
        @select="(id) => select(id, true)"
        @reference="(id) => (reference = id)"
      />
      <div v-else class="muted" data-test="nothing-selected">
        <p>{{ $t('map.local.pick') }}</p>
        <p>{{ $t(mode === '2d' ? 'map.local.hint2d' : 'map.local.hint3d') }}</p>
      </div>
    </template>
    <template v-else-if="tab === 'list'">
      <BodyList
        :bodies="listed"
        :reference="referenceBody"
        :selected="selected"
        @select="(id) => select(id, true)"
      />
      <p class="muted">{{ $t('map.local.notShown') }}</p>
    </template>
    <template v-else-if="universe && graph">
      <p v-if="!here" class="muted">{{ $t('map.local.noInfo') }}</p>
      <SystemPanel
        v-else
        in-system-map
        :universe="universe"
        :graph="graph"
        :system-id="systemID"
        :lang="lang"
        :sovereignty="sourceValues.sovereignty"
        :kills="sourceValues.kills"
        :jumps="sourceValues.jumps"
        :period="24"
        :heat="heat"
        :sources="sourceValues"
        :mark="marks[systemID]"
        @select="open"
        @from="(id) => plan('from', id)"
        @via="(id) => plan('via', id)"
        @to="(id) => plan('to', id)"
        @avoid="(id) => plan('avoid', id)"
        @mark="setMark"
      />
    </template>
  </MapShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import type { GateGraph } from '@/core/sde/gateRoute';
import { loadGateGraph } from '@/core/sde/gates';
import { pickLocale } from '@/core/sde/locale';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { ModelDownloads } from '@/modules/items';
import { planetKeyOfTypeID, type PlanetKey } from '@/modules/pi';
import { loadKillHeat, type Heat } from '../domain/heat';
import { loadAvoid, saveAvoid } from '../domain/avoid';
import { loadMarks, saveMarks, type SystemMark } from '../domain/marks';
import { distance, formatDistance } from '../domain/orbit';
import type { SourceKey } from '../domain/sources';
import { starMapOf } from './starMapLink';
import {
  BODY_KINDS,
  loadSystemBodies,
  type BodyKind,
  type SystemBodies,
  type SystemBody,
} from '../domain/systemBodies';
import type { MapMode, MapSystem } from '@/shared/route/types';
import { loadUniverse, type Universe } from '@/shared/route/universe';
import BodyList from './BodyList.vue';
import BodyOptions from './BodyOptions.vue';
import BodyPanel from './BodyPanel.vue';
import BodyStack from './BodyStack.vue';
import HudButton from './HudButton.vue';
import { mapMemory, useMapMemory } from './mapMemory';
import MapHeader from './MapHeader.vue';
import MapMenu, { type MapMenuItem } from './MapMenu.vue';
import MapSearch from './MapSearch.vue';
import MapShell from './MapShell.vue';
import MapViewBar from './MapViewBar.vue';
import { SystemMap, type Stack } from './systemMap';
import SystemPanel from './SystemPanel.vue';
import { useFullView } from './useFullView';
import { useSources } from './useSources';

const LAST_KEY = 'map.lastSystem';
const JITA = 30000142;

const i18n = useI18n();
const route = useRoute();
const router = useRouter();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getNameLang());

/** 地址里没写星系时，打开上次看的那个 */
const systemID = computed(
  () => Number(route.params.id) || Number(localStorage.getItem(LAST_KEY)) || JITA,
);
const queryID = (key: string) => Number(route.query[key]) || undefined;
/** 从星图回到离开时的那个星系：视角和选中的都恢复。链接里另外选了别的就照链接 */
const last = mapMemory.local;
const back =
  last?.system === systemID.value &&
  (queryID('select') === last.selected || (mapMemory.crossed && !queryID('select')))
    ? last
    : undefined;

const universe = shallowRef<Universe>();
const graph = shallowRef<GateGraph>();
const systems = computed<ReadonlyMap<number, MapSystem>>(
  () => universe.value?.systems ?? new Map(),
);
/** 星图里的这个星系；深渊等不在星图里的没有 */
const here = computed(() => systems.value.get(systemID.value));

const data = shallowRef<SystemBodies>();
const state = ref<'loading' | 'ready' | 'missing' | 'failed'>('loading');
const systemName = computed(() => pickLocale(data.value?.system.name, lang.value));
const byID = computed<ReadonlyMap<number, SystemBody>>(
  () => new Map((data.value?.bodies ?? []).map((body) => [body.id, body])),
);
const kinds = computed(() =>
  BODY_KINDS.flatMap((kind) => {
    const count = data.value?.bodies.filter((body) => body.kind === kind).length ?? 0;
    return count ? [[kind, count] as const] : [];
  }),
);

const selected = ref<number>();
const reference = ref<number>();
const selectedBody = computed(() => byID.value.get(selected.value ?? 0));
/** 没有设置测距起点时，距离从恒星算 */
const referenceBody = computed(() =>
  byID.value.get(reference.value ?? data.value?.system.starID ?? 0),
);
const PANELS = ['system', 'selected', 'list'] as const;
type PanelID = (typeof PANELS)[number];
const tab = ref<PanelID>(
  PANELS.find((id) => id === back?.tab) ?? (queryID('select') ? 'selected' : 'system'),
);
const tabs = computed(() =>
  PANELS.map((id) => ({
    id,
    label: i18n.t(id === 'system' ? 'map.tabs.system' : `map.local.tabs.${id}`),
  })),
);
/** 手机上面板在图下面，平时只留标签 */
const sideOpen = ref(mapMemory.side ?? !window.matchMedia?.('(max-width: 900px)').matches);
const hidden = ref<ReadonlySet<BodyKind>>(last?.hidden ?? new Set());
const labels = ref(last?.labels ?? true);
const listed = computed(() =>
  (data.value?.bodies ?? []).filter((body) => !hidden.value.has(body.kind)),
);
const optionsOpen = ref(false);
const searchOpen = ref(false);

const container = ref<HTMLElement>();
let map: SystemMap | undefined;
/** 视角转了多少度，罗盘用 */
const turn = ref(0);
const mode = ref<MapMode>(
  route.query.view === '2d' || (mapMemory.crossed && last?.mode === '2d') ? '2d' : '3d',
);

const select = (id: number, focus = false) => {
  selected.value = id;
  tab.value = 'selected';
  if (focus) map?.focus(id);
};
/** 选中的实体、测距起点和 2D 写进地址栏，链接打开后看到的是同一个 */
const queryNow = () => ({
  ...(selected.value ? { select: String(selected.value) } : {}),
  ...(reference.value ? { ref: String(reference.value) } : {}),
  ...viewQuery(),
});
const viewQuery = () => (mode.value === '2d' ? { view: '2d' } : {});
const open = (id: number, body?: number) =>
  router.push({
    name: 'system-map',
    params: { id },
    query: { ...(body ? { select: String(body) } : {}), ...viewQuery() },
  });
/** 角色所在的星系；停靠在空间站时选中它 */
const goHere = (id: number, station?: number) => {
  if (id !== systemID.value) return open(id, station);
  if (station) select(station, true);
  else map?.reset();
};
/** 把选中的置中，放大到看得出模型，视角恢复成刚打开时的角度；没有选中时回到整个星系 */
const recenter = () => {
  if (selectedBody.value) map?.focus(selectedBody.value.id, { level: true, model: true });
  else map?.reset();
};
/** 路线在星图里规划 */
const plan = (key: 'from' | 'via' | 'to' | 'avoid', id: number) => {
  // 避开的星系由星图从本机读取，写进地址会盖掉已有的
  if (key === 'avoid') saveAvoid([...new Set([...loadAvoid(), id])]);
  router.push({
    name: 'map',
    query: { system: id, tab: 'route', ...(key === 'avoid' ? {} : { [key]: id }) },
  });
};

// ---------- 叠在一起的实体 ----------
const stack = shallowRef<Stack>();
let closing: ReturnType<typeof setTimeout> | undefined;
const keepStack = () => clearTimeout(closing);
/** 移开后留一会儿，好移到列表上 */
const showStack = (next: Stack | undefined, now = false) => {
  keepStack();
  if (next || now) stack.value = next;
  else closing = setTimeout(() => (stack.value = undefined), 250);
};
/** 手指滚动列表后抬起也算离开，不收 */
const leaveStack = (event: PointerEvent) => {
  if (event.pointerType !== 'touch') showStack(undefined);
};
const pickRow = (id: number) => {
  select(id);
  showStack(undefined, true);
};

// ---------- 右键菜单 ----------
const menu = ref<InstanceType<typeof MapMenu>>();
/** Esc 一次关一个 */
const full = useFullView(() => {
  if (menu.value?.close()) return true;
  if (stack.value) {
    showStack(undefined, true);
    return true;
  }
  const shown = [searchOpen, optionsOpen].find((state) => state.value);
  if (shown) shown.value = false;
  return !!shown;
});
const openMenu = (id: number | undefined, page: { x: number; y: number }) => {
  const t = i18n.t;
  const body = byID.value.get(id ?? 0);
  const items: (MapMenuItem | 'line')[] = [];
  const add = (label: string, run: () => void) => items.push({ label, run });
  if (body) {
    add(t('map.menu.detail'), () => {
      select(body.id);
      sideOpen.value = true;
    });
    add(t('map.menu.center'), () => {
      select(body.id);
      map?.center(body.id);
    });
    add(t('map.local.focus'), () => {
      select(body.id);
      map?.focus(body.id, { close: true });
    });
    items.push('line');
    const measuring = body.id === reference.value;
    add(t(measuring ? 'map.local.clearReference' : 'map.local.setReference'), () => {
      reference.value = measuring ? undefined : body.id;
    });
    if (body.kind === 'planet' && planetKeyOfTypeID(body.typeID)) {
      add(t('map.planets.openPi'), () =>
        router.push({ name: 'pi', query: { tab: 'planet', system: systemID.value } }),
      );
    }
    const to = body.destination;
    if (to) {
      items.push('line');
      add(t('map.local.enter', { name: to.name }), () => open(to.systemID, to.gateID));
      add(t('map.local.showOnMap'), () =>
        router.push(starMapOf(to.systemID, systems.value.get(to.systemID)?.flat)),
      );
    }
  } else {
    add(t('map.menu.reset'), () => map?.reset());
    if (here.value) {
      const system = here.value;
      add(t('map.local.showOnMap'), () => router.push(starMapOf(system.id, system.flat)));
    }
  }
  void menu.value?.open(page, body?.name ?? '', items);
};

// ---------- 数据 ----------
const { values: sourceValues, status: sourceStatus, ensure: ensureSources } = useSources();
const SOURCE_KEYS: SourceKey[] = [
  'kills',
  'jumps',
  'sovereignty',
  'incursions',
  'factionWarfare',
  'sovCampaigns',
  'industry',
];
const failedSources = computed(() =>
  SOURCE_KEYS.filter((key) => sourceStatus[key] === 'failed' && !sourceValues.value[key]),
);
const failedSourceNames = computed(() =>
  failedSources.value.map((key) => i18n.t(`map.source.${key}`)).join(' · '),
);
/** 没有后端时取不到，详情里显示成没有数据 */
const heat = shallowRef<Heat>();
const loadActivity = async () => {
  void ensureSources(SOURCE_KEYS);
  heat.value = await loadKillHeat(24).catch(() => undefined);
};

const marks = ref(loadMarks());
const setMark = (id: number, mark: SystemMark | undefined) => {
  const next = { ...marks.value };
  if (mark) next[id] = mark;
  else delete next[id];
  marks.value = next;
  saveMarks(next);
};

let latest = 0;
/** `fresh`：换了星系，要重新取景；否则（重试、换语言）保持当前视角。`framed`：视角已经恢复好了 */
const load = async (fresh: boolean, framed = !fresh) => {
  const ticket = ++latest;
  const id = systemID.value;
  state.value = 'loading';
  if (fresh) {
    data.value = undefined;
    map?.setBodies([], false);
    if (map) map.touched = framed;
  }
  try {
    const result = await loadSystemBodies(id, lang.value, (next) => {
      if (ticket !== latest) return;
      // 图上已经有了：到齐再换，免得卫星等先消失又出现
      if (!fresh && data.value && next.loading) return;
      data.value = next;
      map?.setBodies(next.bodies, !framed);
      framed = true;
      // 卫星到齐之后行星周围的范围才知道，所以每批都重新对准，直到用户自己动过视角
      // 星门周围没有别的东西，从相邻星系跳过来时看整个星系更有用
      const target = byID.value.get(selected.value ?? 0);
      if (fresh && target && target.kind !== 'gate' && !map?.touched) map?.focus(target.id);
    });
    if (ticket !== latest) return;
    state.value = result ? 'ready' : 'missing';
    if (result) {
      try {
        localStorage.setItem(LAST_KEY, String(id));
      } catch {
        // 存不下时下次从默认星系开始
      }
    }
  } catch {
    if (ticket === latest) state.value = 'failed';
  }
};

const loadWorld = async () => {
  try {
    [universe.value, graph.value] = await Promise.all([loadUniverse(lang.value), loadGateGraph()]);
  } catch {
    // 星图索引取不到时，星系内的实体照样能看
  }
};

const PLANET_COLORS: Record<PlanetKey, string> = {
  temperate: '#6fae7f',
  ice: '#bfe3f2',
  gas: '#d8b48a',
  oceanic: '#4f8fd0',
  lava: '#e0663a',
  barren: '#a8927a',
  storm: '#8d9ad6',
  plasma: '#c77be0',
};
const colorOf = (body: SystemBody): string => {
  if (body.kind === 'moon') return '#9aa3b2';
  const key = planetKeyOfTypeID(body.typeID);
  return key ? PLANET_COLORS[key] : '#8b8f98';
};

const syncSelection = () => {
  const [a, b] = [referenceBody.value, selectedBody.value];
  map?.setSelected(
    selected.value,
    reference.value,
    a && b ? formatDistance(distance(a.position, b.position), i18n.locale.value) : '',
  );
};

watch(
  () => route.params.id,
  () => {
    if (route.name !== 'system-map') return;
    selected.value = queryID('select');
    reference.value = queryID('ref');
    tab.value = selected.value ? 'selected' : 'system';
    void load(true);
    void loadActivity();
  },
);
watch([selected, reference], syncSelection);
const writeQuery = () =>
  router
    .replace({ name: 'system-map', params: { id: systemID.value }, query: queryNow() })
    .catch(() => undefined);
watch([selected, reference, mode], writeQuery);
watch(mode, (next) => map?.setMode(next));
watch([data, () => i18n.locale.value], syncSelection);
watch([hidden, labels], () => {
  showStack(undefined, true);
  map?.setHidden(hidden.value, labels.value);
});
watch(lang, () => {
  void load(false);
  void loadWorld();
});

onMounted(() => {
  map = new SystemMap(
    container.value!,
    {
      onPick: (id) => select(id),
      onMenu: openMenu,
      onStack: showStack,
      onPress: () => void menu.value?.close(),
      onTurn: (degrees) => (turn.value = degrees),
    },
    colorOf,
  );
  map.setMode(mode.value);
  selected.value = back?.selected ?? queryID('select');
  reference.value = back?.reference ?? queryID('ref');
  const same = back?.mode === mode.value;
  if (same) map.restore(back.view);
  if (mode.value === '2d') void writeQuery();
  void load(true, same);
  void loadWorld();
  void loadActivity();
});
useMapMemory(() => {
  mapMemory.side = sideOpen.value;
  if (!map) return;
  mapMemory.local = {
    system: systemID.value,
    mode: mode.value,
    view: map.saved,
    tab: tab.value,
    selected: selected.value,
    reference: reference.value,
    hidden: hidden.value,
    labels: labels.value,
  };
});
onBeforeUnmount(() => {
  latest++;
  keepStack();
  map?.dispose();
});
</script>

<style scoped>
.muted {
  color: var(--muted);
}
</style>
