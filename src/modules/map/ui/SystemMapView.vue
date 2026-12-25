<template>
  <section class="map-view" :class="full ? 'page-fill bleed' : 'panel'">
    <header :class="full ? 'sr-only' : 'panel-head'">
      <span class="panel-kicker">{{ $t('map.kicker') }}</span>
      <h1>
        {{ $t('map.local.title') }}<template v-if="systemName"> · {{ systemName }}</template>
      </h1>
    </header>
    <div :class="full ? 'fill' : 'panel-body'">
      <div class="toolbar">
        <SystemPicker
          class="picker"
          :value="systemID"
          :systems="systems"
          :placeholder="$t('map.search')"
          @update:value="(id: number | undefined) => id && open(id)"
        />
        <router-link v-if="onStarMap" :to="starMapLink">{{
          $t('map.local.showOnMap')
        }}</router-link>
        <n-button size="small" @click="map?.reset(false)">{{ $t('map.local.whole') }}</n-button>
        <n-button size="small" @click="map?.reset(true)">{{ $t('map.local.top') }}</n-button>
        <n-button size="small" aria-label="+" @click="map?.zoomBy(0.6)">+</n-button>
        <n-button size="small" aria-label="−" @click="map?.zoomBy(1 / 0.6)">−</n-button>
      </div>
      <div class="toolbar filters">
        <n-checkbox
          v-for="[kind, count] in kinds"
          :key="kind"
          :checked="!hidden.has(kind)"
          @update:checked="(on: boolean) => toggle(kind, on)"
          >{{ $t(`map.local.kind.${kind}`) }} {{ count }}</n-checkbox
        >
        <n-checkbox v-model:checked="labels">{{ $t('map.local.labels') }}</n-checkbox>
      </div>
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
      <div class="layout">
        <div class="stage">
          <div class="frame">
            <div
              ref="container"
              class="canvas"
              role="application"
              tabindex="0"
              :aria-label="$t('map.local.title')"
            />
            <div class="view-bar">
              <MapCompass :turn="turn" @north="map?.faceNorth()" />
              <FullButton v-model="full" />
            </div>
          </div>
          <p v-if="data?.loading || state === 'loading'" class="stage-note" role="status">
            {{ $t('map.local.loading') }}
          </p>
          <p class="hint muted">
            {{ $t('map.local.hint') }}
            <template v-if="full">
              <span :title="$t('app.disclaimer')">© CCP hf.</span>
              <router-link :to="{ name: 'about' }">{{ $t('about.title') }}</router-link>
            </template>
          </p>
        </div>
        <aside class="side">
          <n-tabs v-model:value="tab" type="line" size="small">
            <n-tab-pane name="body" :tab="$t('map.local.tabs.body')">
              <BodyPanel
                :body="selectedBody"
                :bodies="byID"
                :reference="referenceBody"
                :is-reference="!!selected && selected === reference"
                :system-id="systemID"
                :lang="lang"
                @select="(id) => select(id, true)"
                @focus="(id) => map?.focus(id)"
                @reference="(id) => (reference = id)"
              />
            </n-tab-pane>
            <n-tab-pane name="list" :tab="$t('map.local.tabs.list')">
              <BodyList
                :bodies="listed"
                :reference="referenceBody"
                :selected="selected"
                @select="(id) => select(id, true)"
              />
            </n-tab-pane>
            <n-tab-pane name="system" :tab="$t('map.local.tabs.system')">
              <template v-if="universe && graph">
                <p v-if="!systems.has(systemID)" class="muted">{{ $t('map.local.noInfo') }}</p>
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
            </n-tab-pane>
          </n-tabs>
        </aside>
      </div>
    </div>
    <MapMenu ref="menu" />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import type { GateGraph } from '@/core/sde/gateRoute';
import { loadGateGraph } from '@/core/sde/gates';
import { pickLocale } from '@/core/sde/locale';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { planetKeyOfTypeID, type PlanetKey } from '@/modules/pi';
import { loadKillHeat, type Heat } from '../domain/heat';
import { loadMarks, saveMarks, type SystemMark } from '../domain/marks';
import { distance, formatDistance } from '../domain/orbit';
import type { SourceKey } from '../domain/sources';
import {
  BODY_KINDS,
  loadSystemBodies,
  type BodyKind,
  type SystemBodies,
  type SystemBody,
} from '../domain/systemBodies';
import type { MapSystem } from '@/shared/route/types';
import { loadUniverse, type Universe } from '@/shared/route/universe';
import BodyList from './BodyList.vue';
import BodyPanel from './BodyPanel.vue';
import FullButton from './FullButton.vue';
import MapCompass from './MapCompass.vue';
import MapMenu, { type MapMenuItem } from './MapMenu.vue';
import { SystemMap } from './systemMap';
import SystemPanel from './SystemPanel.vue';
import SystemPicker from './SystemPicker.vue';
import { useFullView } from './useFullView';
import { useSources } from './useSources';

const LAST_KEY = 'map.lastSystem';
const JITA = 30000142;

const i18n = useI18n();
const route = useRoute();
const router = useRouter();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale());

/** 地址里没写星系时，打开上次看的那个 */
const systemID = computed(
  () => Number(route.params.id) || Number(localStorage.getItem(LAST_KEY)) || JITA,
);
const queryID = (key: string) => Number(route.query[key]) || undefined;

const universe = shallowRef<Universe>();
const graph = shallowRef<GateGraph>();
const systems = computed<ReadonlyMap<number, MapSystem>>(
  () => universe.value?.systems ?? new Map(),
);
const onStarMap = computed(() => systems.value.has(systemID.value));
/** 虫洞只在 3D 星图里有位置 */
const starMapLink = computed(() => ({
  name: 'map',
  query: {
    system: systemID.value,
    ...(systems.value.get(systemID.value)?.flat ? {} : { view: '3d' }),
  },
}));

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
const tab = ref('system');
const hidden = ref<ReadonlySet<BodyKind>>(new Set());
const labels = ref(true);
const listed = computed(() =>
  (data.value?.bodies ?? []).filter((body) => !hidden.value.has(body.kind)),
);
const toggle = (kind: BodyKind, on: boolean) => {
  const next = new Set(hidden.value);
  if (on) next.delete(kind);
  else next.add(kind);
  hidden.value = next;
};

const container = ref<HTMLElement>();
let map: SystemMap | undefined;
/** 视角转了多少度，罗盘用 */
const turn = ref(0);

const select = (id: number, focus = false) => {
  selected.value = id;
  tab.value = 'body';
  if (focus) map?.focus(id);
};
const open = (id: number) => router.push({ name: 'system-map', params: { id } });
const plan = (key: 'from' | 'via' | 'to' | 'avoid', id: number) =>
  router.push({ name: 'map', query: { system: id, tab: 'route', [key]: id } });

// ---------- 右键菜单 ----------
const menu = ref<InstanceType<typeof MapMenu>>();
const full = useFullView(() => !!menu.value?.close());
const openMenu = (id: number | undefined, page: { x: number; y: number }) => {
  const t = i18n.t;
  const body = byID.value.get(id ?? 0);
  const items: MapMenuItem[] = [];
  const add = (label: string, run: () => void) => items.push({ label, run });
  if (body) {
    const to = body.destination;
    if (to) {
      add(t('map.local.enter', { name: to.name }), () =>
        router.push({
          name: 'system-map',
          params: { id: to.systemID },
          query: { select: to.gateID },
        }),
      );
    }
    add(t('map.menu.center'), () => {
      select(body.id);
      map?.center(body.id);
    });
    add(t('map.local.focus'), () => select(body.id, true));
    add(t('map.menu.detail'), () => select(body.id));
    const measuring = body.id === reference.value;
    add(t(measuring ? 'map.local.clearReference' : 'map.local.setReference'), () => {
      reference.value = measuring ? undefined : body.id;
    });
    if (body.kind === 'planet' && planetKeyOfTypeID(body.typeID)) {
      add(t('map.planets.openPi'), () =>
        router.push({ name: 'pi', query: { tab: 'planet', system: systemID.value } }),
      );
    }
    if (to) {
      add(t('map.local.showOnMap'), () =>
        router.push({ name: 'map', query: { system: to.systemID } }),
      );
    }
  } else {
    add(t('map.local.whole'), () => map?.reset(false));
    add(t('map.local.top'), () => map?.reset(true));
    if (onStarMap.value) add(t('map.local.showOnMap'), () => router.push(starMapLink.value));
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
/** `fresh`：换了星系，要重新取景；否则（重试、换语言）保持当前视角 */
const load = async (fresh: boolean) => {
  const ticket = ++latest;
  const id = systemID.value;
  state.value = 'loading';
  if (fresh) {
    data.value = undefined;
    map?.setBodies([], false);
    if (map) map.touched = false;
  }
  let framed = !fresh;
  try {
    const result = await loadSystemBodies(id, lang.value, (next) => {
      if (ticket !== latest) return;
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
const EFFECT_COLOR = '#b79cff';
const colorOf = (body: SystemBody): string => {
  if (body.kind === 'effect') return EFFECT_COLOR;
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
    tab.value = selected.value ? 'body' : 'system';
    void load(true);
    void loadActivity();
  },
);
// 选择写进地址栏，链接打开后选中的是同一个实体
watch([selected, reference], () => {
  syncSelection();
  const query: Record<string, string> = {};
  if (selected.value) query.select = String(selected.value);
  if (reference.value) query.ref = String(reference.value);
  router
    .replace({ name: 'system-map', params: { id: systemID.value }, query })
    .catch(() => undefined);
});
watch([data, () => i18n.locale.value], syncSelection);
watch([hidden, labels], () => map?.setHidden(hidden.value, labels.value));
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
      onPress: () => menu.value?.close(),
      onTurn: (degrees) => (turn.value = degrees),
    },
    colorOf,
  );
  selected.value = queryID('select');
  reference.value = queryID('ref');
  if (selected.value) tab.value = 'body';
  void load(true);
  void loadWorld();
  void loadActivity();
});
onBeforeUnmount(() => {
  latest++;
  map?.dispose();
});
</script>

<style scoped>
.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
  align-items: center;
}
.filters {
  margin-top: var(--s3);
}
.picker {
  width: 240px;
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  gap: var(--s4);
  margin-top: var(--s3);
}
.stage {
  position: relative;
  min-width: 0;
}
.canvas {
  height: min(72vh, 820px);
  min-height: 360px;
  overflow: hidden;
  background: #05080d;
  border: 1px solid var(--border);
  border-radius: 6px;
}
.frame {
  position: relative;
}
/* 位置和星图右下角一样 */
.view-bar {
  position: absolute;
  right: var(--s2);
  bottom: 18px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--s1);
}
/* 全屏：图占满剩下的高度 */
.map-view.page-fill,
.fill,
.fill .stage {
  display: flex;
  flex-direction: column;
}
.fill {
  flex: 1;
  min-height: 0;
  padding: var(--s2);
}
.fill .layout {
  flex: 1;
  min-height: 0;
}
.fill .frame {
  flex: 1;
  min-height: 0;
}
.stage-note {
  position: absolute;
  top: var(--s3);
  left: var(--s4);
  margin: 0;
  color: #c9d3e3;
  pointer-events: none;
}
.hint {
  font-size: var(--t-sm);
  margin: var(--s2) 0 0;
}
.side {
  min-width: 0;
  max-height: min(78vh, 880px);
  overflow-y: auto;
  padding-right: var(--s3);
}
.muted {
  color: var(--muted);
}
.fill .canvas {
  height: 100%;
  min-height: 0;
}
.fill .side {
  max-height: none;
}
@media (max-width: 900px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .canvas {
    height: 58vh;
  }
  .side {
    max-height: none;
  }
  .fill .layout {
    grid-template-rows: minmax(0, 1fr) auto;
  }
  .fill .canvas {
    height: 100%;
  }
  .fill .side {
    max-height: 35dvh;
  }
}
</style>
