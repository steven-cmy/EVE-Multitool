<template>
  <section class="map-view" :class="full ? 'page-fill bleed' : 'panel'">
    <header :class="full ? 'sr-only' : 'panel-head'">
      <span class="panel-kicker">{{ $t('map.kicker') }}</span>
      <h1>{{ $t('map.title') }}</h1>
    </header>
    <div :class="full ? 'fill' : 'panel-body'">
      <div class="map-page" :class="{ closed: !sideOpen, full }">
        <div class="stage">
          <div ref="container" class="canvas" role="application" :aria-label="$t('map.title')">
            <div ref="overlay" class="overlay" />
          </div>
          <div class="hud top">
            <div class="notices">
              <p v-if="failed" role="alert">{{ $t('map.failed') }}</p>
              <p v-if="sharedError" role="alert" data-test="shared-error">
                {{ $t(`map.share.error.${sharedError}`) }}
              </p>
              <p v-if="heatFailed && coloringID === 'kills' && period !== 1" role="alert">
                {{ $t('map.heat.unavailable') }}
              </p>
              <p v-else-if="heat?.partialSince && coloringID === 'kills' && period !== 1">
                {{
                  $t('map.heat.partial', {
                    since: new Date(heat.partialSince * 1000).toLocaleString(),
                  })
                }}
              </p>
              <p v-if="coloringID === 'kills' && period === 1">{{ $t('map.heat.oneHour') }}</p>
              <p v-if="extraHeatFailed && extraHours.length" role="alert">
                {{ $t('map.heat.unavailable') }}
              </p>
              <p v-else-if="extraPartialSince">
                {{
                  $t('map.heat.partial', {
                    since: new Date(extraPartialSince * 1000).toLocaleString(),
                  })
                }}
              </p>
              <p v-if="failedSources.length" role="alert" data-test="source-failed">
                {{ $t('map.sourceFailed', { names: failedSourceNames }) }}
                <n-button size="tiny" @click="ensureSources(failedSources)">{{
                  $t('map.retry')
                }}</n-button>
              </p>
              <p
                v-if="modeGroup === 'insurgency' && insurgency.missing.value"
                role="alert"
                data-test="insurgency-missing"
              >
                {{ $t('map.sourceFailed', { names: $t('map.modes.insurgency') }) }}
                <n-button size="tiny" @click="insurgency.refresh">{{ $t('map.retry') }}</n-button>
              </p>
              <p v-if="landmarksFailed" role="alert">
                {{ $t('map.sourceFailed', { names: $t('map.landmark.title') }) }}
                <n-button size="tiny" @click="fetchLandmarks">{{ $t('map.retry') }}</n-button>
              </p>
              <template v-if="coloringID === 'entity'">
                <p v-if="entityState === 'idle'">{{ $t('map.entity.hint') }}</p>
                <p v-else-if="entityState === 'notFound'" role="alert">
                  {{ $t('map.entity.notFound') }}
                </p>
                <p v-else-if="entityState === 'failed'" role="alert">
                  {{ $t('map.entity.failed') }}
                </p>
                <p v-else-if="entityState === 'ready' && entity" role="status">
                  {{ $t('map.entity.shown', { name: entityName, count: entity.systems.size }) }}
                  <template v-if="entity.incomplete">{{ $t('map.entity.incomplete') }}</template>
                </p>
              </template>
            </div>
            <template v-if="universe">
              <MapHeader
                :universe="universe"
                :system="systems.get(selected ?? 0)"
                :chosen="chosen"
                :sovereignty="sourceValues.sovereignty"
                @area="openArea"
                @destination="setDestination"
                @waypoint="appendStop"
              />
              <div class="search">
                <SystemPicker
                  v-if="searchOpen"
                  ref="searchBox"
                  :systems="systems"
                  :placeholder="$t('map.search')"
                  :landmarks="landmarks"
                  @update:value="(id: number | undefined) => found(id && (() => select(id, true)))"
                  @landmark="(id) => found(() => openLandmark(id, true))"
                  @blur="searchOpen = false"
                />
                <HudButton
                  v-else
                  game="search"
                  :size="16"
                  :label="$t('map.search')"
                  :expanded="false"
                  data-test="map-search"
                  @click="openSearch"
                />
              </div>
            </template>
          </div>
          <div v-if="universe" class="hud bottom">
            <div class="corner">
              <MapLegend
                :entries="legend ?? []"
                :scale="typeof coloring.legend === 'function' && !coloring.list"
                :camps="campLegend"
                :notes="mergeNotes"
              />
              <LayoutPanel
                v-if="moreOpen"
                v-model:level="groupLevel"
                v-model:bridges="bridges.settings.show"
                :names="labelSettings"
                v-model:split-null="splitNull"
                :chosen="chosen.length > 0"
                :security="coloring.id === 'security'"
                @close="moreOpen = false"
              />
              <MapLayoutBar
                v-model:level="groupLevel"
                v-model:open="layoutOpen"
                v-model:more="moreOpen"
              />
            </div>
            <MapModeBar
              v-model:open="modeOpen"
              :coloring="coloring.id"
              :variant="variant"
              @pick="chooseColoring"
            >
              <template v-if="tunable" #default>
                <template v-if="coloringID === 'camps'">
                  <n-radio-group
                    v-model:value="gateCamps.settings.range"
                    size="small"
                    name="map-camp-range"
                    :aria-label="$t('map.camp.range')"
                  >
                    <n-radio-button v-for="hours in CAMP_RANGES" :key="hours" :value="hours">{{
                      $t('map.camp.hours', { hours })
                    }}</n-radio-button>
                  </n-radio-group>
                  <label class="field">
                    <span>{{ $t('map.camp.leastHeat') }}</span>
                    <n-select
                      v-model:value="gateCamps.settings.heat"
                      size="small"
                      :options="heatOptions"
                      data-test="camp-heat"
                    />
                  </label>
                </template>
                <template v-else-if="coloringID === 'entity'">
                  <n-input
                    v-model:value="entityText"
                    size="small"
                    class="entity-input"
                    :placeholder="$t('map.entity.placeholder')"
                    :aria-label="$t('map.entity.placeholder')"
                    @keyup.enter="searchEntity"
                  />
                  <n-button
                    size="small"
                    :loading="entityState === 'loading'"
                    @click="searchEntity"
                    >{{ $t('map.entity.search') }}</n-button
                  >
                  <n-radio-group v-model:value="entityDays" size="small" name="map-entity-days">
                    <n-radio-button v-for="days in ENTITY_WINDOWS" :key="days" :value="days">{{
                      $t('map.entity.days', { days })
                    }}</n-radio-button>
                  </n-radio-group>
                </template>
                <template v-else>
                  <n-radio-group v-model:value="period" size="small" name="map-period">
                    <n-radio-button v-for="hours in KILL_PERIODS" :key="hours" :value="hours">{{
                      $t(`map.heat.period${hours}`)
                    }}</n-radio-button>
                  </n-radio-group>
                  <n-checkbox v-model:checked="playersOnly" :disabled="period === 1">{{
                    $t('map.heat.playersOnly')
                  }}</n-checkbox>
                </template>
              </template>
            </MapModeBar>
            <MapViewBar
              v-model:mode="mode"
              v-model:full="full"
              :turn="turn"
              @go="(id) => select(id, true)"
              @recenter="recenter"
              @north="map?.faceNorth()"
            />
            <p class="fine">
              {{ $t('map.finePrint') }}
              <template v-if="full">
                <span :title="$t('app.disclaimer')">© CCP hf.</span>
                <router-link :to="{ name: 'about' }">{{ $t('about.title') }}</router-link>
              </template>
            </p>
          </div>
          <p v-if="!universe && !failed" class="stage-note" role="status">
            {{ $t('map.loading') }}
          </p>
        </div>
        <aside class="side" :aria-label="$t('map.panels.label')">
          <div class="tabs">
            <div role="tablist" :aria-label="$t('map.panels.label')">
              <button
                v-for="id in PANELS"
                :id="`map-tab-${id}`"
                :key="id"
                type="button"
                role="tab"
                :aria-selected="panel === id"
                aria-controls="map-side"
                :class="{ on: panel === id }"
                :data-test="`panel-${id}`"
                @click="show(id)"
              >
                {{ panelLabel(id) }}
              </button>
            </div>
            <HudButton
              class="fold"
              :icon="sideOpen ? LayoutSidebarRightCollapse : LayoutSidebarRightExpand"
              :label="$t(sideOpen ? 'map.panels.hide' : 'map.panels.show')"
              :expanded="sideOpen"
              data-test="side-toggle"
              @click="sideOpen = !sideOpen"
            />
          </div>
          <div
            v-if="sideOpen && universe && graph"
            id="map-side"
            class="side-body"
            role="tabpanel"
            :aria-labelledby="`map-tab-${panel}`"
          >
            <template v-if="panel === 'info'">
              <LandmarkPanel
                v-if="landmark"
                :landmark="landmark"
                :flat="mode === '2d'"
                @focus="(id) => map?.focusLandmark(id)"
              />
              <AreaPanel
                v-else-if="area"
                :area="area"
                :universe="universe"
                :lang="lang"
                @area="openArea"
                @select="(id) => select(id, true)"
              />
              <SystemPanel
                v-else-if="selected"
                ref="detail"
                :universe="universe"
                :graph="graph"
                :system-id="selected"
                :lang="lang"
                :mode="detailMode"
                :sovereignty="sourceValues.sovereignty"
                :kills="sourceValues.kills"
                :period="extraHours[0] ?? period"
                :heat="extraHours[0] ? extraHeat[extraHours[0]] : heat"
                :jumps="sourceValues.jumps"
                :sources="sourceValues"
                :insurgency="insurgency.systems.value"
                :insurgency-age="insurgency.age.value"
                :entity="coloringID === 'entity' ? entity?.systems : undefined"
                :mine="mineTotals"
                :mark="marks[selected]"
                @select="(id) => select(id, true)"
                @from="planFrom"
                @via="planVia"
                @to="planTo"
                @avoid="planAvoid"
                @mark="setMark"
                @area="openArea"
              />
              <div v-else class="muted" data-test="nothing-selected">
                <p>{{ $t('map.detail.empty') }}</p>
                <p>{{ $t(mode === '2d' ? 'map.hint2d' : 'map.hint3d') }}</p>
              </div>
              <section v-if="coloringID === 'camps'" class="mode-part">
                <h3>{{ $t('map.color.camps') }}</h3>
                <p v-if="selected && bubbleSystems.has(selected)" data-test="bubbles">
                  {{ $t('map.insurgency.bubbles') }}
                </p>
                <CampPanel
                  :state="gateCamps"
                  :bubbles="selected ? undefined : bubbleSystems"
                  :universe="universe"
                  :within="chosenSystems"
                  @select="(id) => select(id, true)"
                />
              </section>
            </template>
            <SharedPreview
              v-else-if="panel === 'route' && preview && shared"
              :plan="plan"
              :universe="universe"
              :draft="shared.draft"
              :avoid="avoid"
              :camped="sharedCamped"
              :bridges="sharedBridges"
              @accept="importShared"
              @dismiss="dismissShared"
              @select="(id) => select(id, true)"
            />
            <NavPanel
              v-else-if="panel === 'route' && nav.active.value"
              :nav="nav"
              :universe="universe"
              :camps="gateCamps"
              :bubbles="bubbleSystems"
              :lang="lang"
              @select="(id) => select(id, true)"
            />
            <RoutePanel
              v-else-if="panel === 'route'"
              :plan="plan"
              :nav="nav"
              :universe="universe"
              :mode="routeMode"
              :can-hand-back="canHandBack"
              v-model:share-bridges="shareBridges"
              :share-link="shareLink"
              :kills="sourceValues.kills"
              @mode="(value) => (routeMode = value)"
              @select="(id) => select(id, true)"
              @hand-back="handBack"
            >
              <template #stops>
                <RouteStops v-bind="stopProps" v-on="stopEvents" />
                <CampRoute
                  :state="gateCamps"
                  :bubbles="bubbleSystems"
                  :plan="plan"
                  :universe="universe"
                  :graph="plan.graph.value ?? graph"
                  :mode="routeMode"
                  :avoid="avoid"
                  @select="(id) => select(id, true)"
                />
              </template>
            </RoutePanel>
            <BridgePanel
              v-else-if="panel === 'bridges'"
              :state="bridges"
              :universe="universe"
              @select="(id) => select(id, true)"
            />
            <MinePanel
              v-else-if="panel === 'mine'"
              :holdings="holdings"
              :variant="mineKind"
              :universe="universe"
              @select="(id) => select(id, true)"
              @variant="chooseMine"
            />
            <template v-else>
              <p v-if="!markList.length" class="muted">{{ $t('map.marks.empty') }}</p>
              <ul v-else class="marks">
                <li v-for="row in markList" :key="row.system.id">
                  <button type="button" @click="select(row.system.id, true)">
                    {{ row.system.name }}
                  </button>
                  <span class="muted">{{ row.note }}</span>
                  <n-button size="tiny" @click="setMark(row.system.id, undefined)">{{
                    $t('map.marks.remove')
                  }}</n-button>
                </li>
              </ul>
            </template>
          </div>
        </aside>
      </div>
    </div>
    <MapMenu ref="menu" />
  </section>
</template>

<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  nextTick,
  reactive,
  ref,
  shallowRef,
  watch,
} from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { LayoutSidebarRightCollapse, LayoutSidebarRightExpand } from '@vicons/tabler';
import type { GateGraph } from '@/core/sde/gateRoute';
import { loadGateDistance, type GateDistance } from '@/core/sde/gatePositions';
import { loadGateGraph } from '@/core/sde/gates';
import { getCachedEntityName, resolveEntityNames } from '@/core/esi/entityNames';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { IntelError, resolveEntity, type EntityRef } from '@/modules/intel';
import {
  COLORINGS,
  groupColor,
  NO_VALUE_COLOR,
  npcOwner,
  type Coloring,
  type ColoringData,
} from '../domain/coloring';
import { discDetail, discText } from '../domain/discText';
import type { SourceKey } from '../domain/sources';
import { KILL_PERIODS, loadKillHeat, type Heat, type KillPeriod } from '../domain/heat';
import { killScale, scaleStep } from '../domain/scale';
import {
  centres,
  GROUP_LEVELS,
  groupOf,
  groupPoints,
  openedBy,
  groupSystem,
  isGroup,
  withGroups,
  type Grouping,
  type GroupLevel,
} from '../domain/grouping';
import { copyText } from '@/shared/copyText';
import { FIRST_UNKNOWN_SPACE_ID, lightYears } from '@/shared/route/jump';
import {
  ENTITY_WINDOWS,
  loadEntityHeat,
  type EntityHeat,
  type EntityWindow,
} from '../domain/entityHeat';
import { HOLDING_KINDS, type HoldingKind } from '../domain/holdings';
import {
  loadLabelSettings,
  regionNeighbours,
  saveLabelSettings,
  shownRegions,
} from '../domain/mapLabels';
import { loadLandmarks, type Landmark } from '../domain/landmarks';
import { allowsBubbles } from '../domain/insurgency';
import { loadAvoid, saveAvoid } from '../domain/avoid';
import { PLACE_FILTERS } from '../domain/docking';
import { holdsText, parseHolds } from '../domain/editRoute';
import {
  keepThrough,
  parseShared,
  sharedHops,
  sharedSystems,
  shareText,
  type SharedFailure,
} from '../domain/shareRoute';
import { nodeAt, nodesOf } from '../domain/navigation';
import { BRIDGE_COLOR, BRIDGE_RANGE, type Link } from '../domain/bridges';
import { loadMarks, saveMarks, type SystemMark } from '../domain/marks';
import { modeOf, type ModeGroupID } from '../domain/modes';
import type { RouteMode } from '@/shared/route/routing';
import { gateKey, NOTHING_TO_AVOID } from '@/shared/route/routeAvoid';
import { kindsText, parseKinds, type LegKind } from '@/shared/route/legKinds';
import { parsePicks, picksText, type RouteLeg } from '@/shared/route/mixedRoute';
import { routeQuery } from '@/shared/route/routePlan';
import type { MapMode, MapSystem } from '@/shared/route/types';
import { loadUniverse, type Universe } from '@/shared/route/universe';
import { CAMP_COLOR, CAMP_HEATS, CAMP_KINDS, CAMP_RANGES, campsOnPath } from '../domain/camps';
import type { MapArea } from './AreaLink.vue';
import AreaPanel from './AreaPanel.vue';
import BridgePanel from './BridgePanel.vue';
import CampPanel from './CampPanel.vue';
import CampRoute from './CampRoute.vue';
import HudButton from './HudButton.vue';
import LandmarkPanel from './LandmarkPanel.vue';
import LayoutPanel from './LayoutPanel.vue';
import NavPanel from './NavPanel.vue';
import RoutePanel from './RoutePanel.vue';
import RouteStops from './RouteStops.vue';
import type { ClickKeys } from './mapPointer';
import { StarMap, type LabelLevels, type LinkKind, type MapPoint } from './starMap';
import MapHeader from './MapHeader.vue';
import MapLayoutBar from './MapLayoutBar.vue';
import MapLegend from './MapLegend.vue';
import MapModeBar from './MapModeBar.vue';
import MapViewBar from './MapViewBar.vue';
import MapMenu, { type MapMenuItem } from './MapMenu.vue';
import SharedPreview from './SharedPreview.vue';
import SystemPanel from './SystemPanel.vue';
import MinePanel from './MinePanel.vue';
import SystemPicker from './SystemPicker.vue';
import { useBridges } from './useBridges';
import { useFullView } from './useFullView';
import { useGateCamps } from './useGateCamps';
import { splitNull } from './splitNull';
import { useInsurgency } from './useInsurgency';
import { useHeatOptions } from './useHeatOptions';
import { useHoldings } from './useHoldings';
import { useNavigation } from './useNavigation';
import { useRoutePlan } from './useRoutePlan';
import { useSources } from './useSources';

const i18n = useI18n();
const router = useRouter();
const current = useRoute();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale());

const universe = shallowRef<Universe>();
const graph = shallowRef<GateGraph>();
const gateDistance = shallowRef<GateDistance>();
const failed = ref(false);
const { values: sourceValues, status: sourceStatus, ensure: ensureSources } = useSources();
/** 取失败、手上也没有旧数据的源：要提示，不然图上没标出来像是“没有” */
const failedSources = computed(() =>
  (Object.keys(sourceStatus) as SourceKey[]).filter(
    (key) => sourceStatus[key] === 'failed' && !sourceValues.value[key],
  ),
);
const failedSourceNames = computed(() =>
  failedSources.value.map((key) => i18n.t(`map.source.${key}`)).join(' · '),
);
const heat = shallowRef<Heat>();
const heatFailed = ref(false);
const marks = ref(loadMarks());

const parseEntity = (value: string): EntityRef | undefined => {
  const [kind, id] = value.split(':');
  return (kind === 'character' || kind === 'corporation' || kind === 'alliance') && Number(id) > 0
    ? { kind, id: Number(id) }
    : undefined;
};

const query = (key: string) => {
  const value = current.query[key];
  return typeof value === 'string' ? value : '';
};
const numbers = (value: string) =>
  value
    .split(',')
    .map(Number)
    .filter((n) => n > 0);

// 选择写进地址栏：授权跳转回来、分享链接时都还在
const mode = ref<MapMode>(query('view') === '3d' ? '3d' : '2d');
/** 图上每个点是一个星系，还是整个星座、星域 */
const groupLevel = ref<GroupLevel>(GROUP_LEVELS.find((id) => id === query('group')) ?? 'system');
const coloringID = ref(
  COLORINGS.some((c) => c.id === query('color'))
    ? query('color')
    : // 旧链接里堵门是单独的面板
      query('tab') === 'camps'
      ? 'camps'
      : 'security',
);
const selected = ref<number | undefined>(Number(query('system')) || undefined);
/** 选中的地标；星系、地标、星域或星座只留一个 */
const landmarkID = ref<number | undefined>(
  selected.value ? undefined : Number(query('landmark')) || undefined,
);
watch(selected, (id) => id && (landmarkID.value = undefined));
/** 选中的星域或星座 */
const area = shallowRef<MapArea | undefined>(
  (['constellation', 'region'] as const)
    .map((kind) => ({ kind, id: Number(query(kind)) }))
    .find(({ id }) => id > 0 && !selected.value && !landmarkID.value),
);
/** 右侧的标签；别的工具用 tab=route 打开路线 */
const PANELS = ['info', 'route', 'bridges', 'mine', 'marks'] as const;
type PanelID = (typeof PANELS)[number];
/** 旧链接里跳跃是单独一页：没写每段走法的，全程都跳 */
const oldJump = query('tab') === 'jump' || query('path') === 'jump';
// 别人分享的路线：先预览，点导入才成为自己的
const opened = query('r') ? parseShared(query('r')) : undefined;
const shared = typeof opened === 'object' ? opened : undefined;
const sharedError = ref<SharedFailure | undefined>(typeof opened === 'string' ? opened : undefined);
const preview = ref(!!shared);
const panel = ref<PanelID>(
  shared || query('tab') === 'jump'
    ? 'route'
    : (PANELS.find((id) => id === query('tab')) ?? 'info'),
);
/** 手机上面板在图下面，平时只留标签 */
const narrow = window.matchMedia?.('(max-width: 900px)').matches;
const sideOpen = ref(!narrow || panel.value !== 'info');
const show = (id: PanelID) => {
  panel.value = id;
  sideOpen.value = true;
};
const sharedStops = shared?.draft.stops ?? [];
const from = ref<number | undefined>(sharedStops[0] ?? (Number(query('from')) || undefined));
const to = ref<number | undefined>(
  sharedStops[sharedStops.length - 1] ?? (Number(query('to')) || undefined),
);
const via = ref<number[]>(shared ? sharedStops.slice(1, -1) : numbers(query('via')));
/** 从别的工具带着路线打开时，只用那条路线自己的，不动本机记住的 */
const avoid = ref<number[]>(query('avoid') || query('key') ? numbers(query('avoid')) : loadAvoid());
watch(avoid, (ids) => query('key') || saveAvoid(ids));
/** 堵门：图层、列表，和路线要避开的星门。从别的工具带着路线打开时，默认不避开 */
const gateCamps = useGateCamps(!query('key'));
const insurgency = useInsurgency();
/** 因海盗入侵可以放拦截泡泡的低安 */
const bubbleSystems = computed(
  () =>
    new Set(
      [...(insurgency.systems.value ?? [])].flatMap(([id, row]) =>
        allowsBubbles(systems.value.get(id)?.security ?? 1, row) ? [id] : [],
      ),
    ),
);
/** 预览时照原样显示，不受自己要避开的影响 */
const planAvoided = computed(() => (preview.value ? [] : avoid.value));
const alsoAvoid = computed(() => (preview.value ? NOTHING_TO_AVOID : gateCamps.avoid.value));
const heatOptions = useHeatOptions();
const routeMode = ref<RouteMode>(shared?.mode ?? ((query('mode') as RouteMode) || 'shortest'));
const firstStops = [from.value, ...via.value, to.value].filter((id): id is number => !!id);
const period = ref<KillPeriod>(KILL_PERIODS.find((h) => String(h) === query('period')) ?? 1);
const playersOnly = ref(query('players') === '1');
const variantQuery = ref(query('variant'));

// 角色、军团或联盟的击杀热度：只有选中着色“实体”时才取
const entityRef = shallowRef<EntityRef | undefined>(parseEntity(query('entity')));
const entityDays = ref<EntityWindow>(
  ENTITY_WINDOWS.find((d) => String(d) === query('edays')) ?? 30,
);
const entityText = ref('');
const entityName = ref('');
const entity = shallowRef<EntityHeat>();
const entityState = ref<'idle' | 'loading' | 'ready' | 'notFound' | 'failed'>('idle');
const level = (key: string) => {
  const value = Number(query(key) || 5);
  return Number.isInteger(value) && value >= 0 && value <= 5 ? value : 5;
};
// ---- 跳桥 ----
const bridges = useBridges();
/** 两头都在图上，也没有超过跳桥的距离上限 */
const inBridgeRange = ([a, b]: Link) => {
  const ends = [universe.value?.systems.get(a), universe.value?.systems.get(b)];
  return !!ends[0] && !!ends[1] && lightYears(ends[0], ends[1]) <= BRIDGE_RANGE;
};
/** 分享的路线里走的跳桥 */
const sharedBridges = computed<Link[]>(() => {
  const gates = graph.value;
  if (!gates || !shared?.bridges) return [];
  return sharedHops(shared.draft).filter(
    (hop) => !gates.get(hop[0])?.includes(hop[1]) && inBridgeRange(hop),
  );
});
const routeBridges = computed(() =>
  preview.value ? sharedBridges.value : bridges.usable.value.filter(inBridgeRange),
);

const plan = useRoutePlan(
  {
    universe,
    graph,
    distance: gateDistance,
    bridges: routeBridges,
    lang,
    from,
    to,
    via,
    avoid: planAvoided,
    mode: routeMode,
    alsoAvoid,
  },
  {
    ...(shared
      ? {
          shipID: shared.ship ?? null,
          calibration: shared.calibration,
          conservation: shared.conservation,
          freighters: shared.freighters,
          align: shared.align ?? null,
          speed: shared.speed ?? null,
          auto: shared.auto,
          ...shared.draft,
        }
      : {
          shipID: Number(query('ship')) || null,
          calibration: level('jdc'),
          conservation: level('jfc'),
          freighters: level('jf'),
          align: Number(query('align')) > 0 ? Number(query('align')) : null,
          speed: Number(query('speed')) > 0 ? Number(query('speed')) : null,
          auto: numbers(query('auto')),
          holds: parseHolds(query('holds'), firstStops),
          // 还没选好起点和终点时，也要记住打开的是跳跃
          kinds: parseKinds(
            query('legs'),
            Math.max(1, firstStops.length - 1),
            oldJump ? 'jump' : 'gate',
          ),
          picks: parsePicks(numbers(query('mids')), firstStops),
        }),
    filter: PLACE_FILTERS.find((id) => id === query('stop')) ?? 'any',
  },
);
const stops = plan.stops;

// ---- 导航 ----
const nav = useNavigation({
  plan,
  universe,
  graph: plan.graph,
  distance: gateDistance,
  mode: routeMode,
  resume: !shared && !query('key'),
});
if (nav.active.value) show('route');
const panelLabel = (id: PanelID) =>
  i18n.t(id === 'route' && nav.active.value ? 'map.nav.active' : `map.tabs.${id}`);
/** 导航时图上画的路线：走过的变暗，下一段变亮 */
const navPath = computed(() => {
  const now = nav.state.value;
  if (!now) return undefined;
  return {
    steps: now.steps,
    at: now.at,
    away: now.away,
    here: now.away ?? nodeAt(now.steps, now.at),
  };
});
const navLine = computed((before?: string) => {
  const path = navPath.value;
  const text = path ? [path.at, path.here, ...nodesOf(path.steps)].join() : '';
  return before === text ? before : text;
});

// ---- 分享 ----
/** 跳桥是联盟内部信息，每次都要用户自己勾上才写进链接 */
const shareBridges = ref(false);
watch(
  () => plan.legBridges.value.join('|'),
  () => (shareBridges.value = false),
);
/** 走跳桥的段只留起点和终点，中间怎么走不写出去 */
const hideBridges = (legs: readonly RouteLeg[]): RouteLeg[] =>
  legs.map((leg, index) =>
    plan.legBridges.value[index]?.length
      ? { ...leg, systems: [leg.from, leg.to], picked: false }
      : leg,
  );
const shareLink = computed(() => {
  const open = shareBridges.value && plan.bridgeCount.value > 0;
  const text = shareText({
    legs: open ? plan.legs.value : hideBridges(plan.legs.value),
    bridges: open,
    holds: plan.holds.value,
    auto: [...plan.auto.value],
    mode: routeMode.value,
    ship: plan.shipID.value ?? undefined,
    calibration: plan.calibration.value ?? 0,
    conservation: plan.conservation.value ?? 0,
    freighters: plan.freighters.value ?? 0,
    align: plan.align.value ?? undefined,
    speed: plan.speed.value ?? undefined,
  });
  return (
    text && new URL(router.resolve({ name: 'map', query: { r: text } }).href, location.href).href
  );
});
const sharedCamped = computed(() => {
  const gates = gateCamps.avoid.value.gates;
  const camps = gateCamps.routeCamps.value.filter((camp) =>
    gates.has(gateKey(camp.systemId, camp.destinationId)),
  );
  return plan.legs.value.some(
    (leg) => leg.kind === 'gate' && campsOnPath(camps, leg.systems).length > 0,
  );
});
const importShared = () => {
  const draft = keepThrough(shared!.draft, new Set(avoid.value));
  const known = new Set(shared!.draft.stops);
  if (sharedBridges.value.length) {
    bridges.add(sharedBridges.value.map(([a, b]) => ({ a, b, access: true })));
    bridges.settings.use = true;
  }
  preview.value = false;
  plan.load(draft, [...shared!.auto, ...draft.stops.filter((id) => !known.has(id))]);
};
const dismissShared = () => {
  preview.value = false;
  via.value = [];
  from.value = to.value = undefined;
  plan.shipID.value = null;
};

const urlState = [mode, coloringID, selected, panel, from, to, via, avoid, routeMode];
const planState = [
  plan.shipID,
  plan.calibration,
  plan.conservation,
  plan.freighters,
  plan.align,
  plan.speed,
  plan.holds,
  plan.filter,
  plan.kinds,
  plan.legs,
];
watch(
  [
    ...urlState,
    ...planState,
    landmarkID,
    area,
    groupLevel,
    preview,
    period,
    playersOnly,
    variantQuery,
    entityRef,
    entityDays,
  ],
  () => {
    // 还没导入时，地址栏留着分享链接
    if (preview.value) return;
    const next: Record<string, string> = {};
    const put = (key: string, value: unknown) => {
      if (value !== undefined && value !== null && value !== '') next[key] = String(value);
    };
    put('view', mode.value === '3d' ? '3d' : undefined);
    put('group', groupLevel.value === 'system' ? undefined : groupLevel.value);
    put('color', coloringID.value === 'security' ? undefined : coloringID.value);
    put('system', selected.value);
    put('landmark', landmarkID.value);
    if (area.value) put(area.value.kind, area.value.id);
    put('tab', panel.value === 'info' ? undefined : panel.value);
    put('legs', kindsText(plan.kinds.value));
    put('from', from.value);
    put('to', to.value);
    put('via', via.value.join(','));
    put('avoid', avoid.value.join(','));
    put('mode', routeMode.value === 'shortest' ? undefined : routeMode.value);
    const ship = plan.shipID.value;
    put('ship', ship);
    put('align', ship ? plan.align.value : undefined);
    put('speed', ship ? plan.speed.value : undefined);
    put('auto', via.value.filter((id) => plan.auto.value.has(id)).join(','));
    put('holds', holdsText(stops.value, plan.holds.value));
    if (ship && plan.hasJump.value) {
      put('jdc', plan.calibration.value);
      put('jfc', plan.conservation.value !== 5 ? plan.conservation.value : undefined);
      put('jf', plan.freighters.value !== 5 ? plan.freighters.value : undefined);
    }
    put('stop', plan.filter.value === 'any' ? undefined : plan.filter.value);
    put('mids', picksText(hideBridges(plan.legs.value)));
    put('period', period.value === 1 ? undefined : period.value);
    put('players', playersOnly.value ? 1 : undefined);
    put('variant', coloring.value.variants ? variant.value : undefined);
    if (coloringID.value === 'entity' && entityRef.value) {
      put('entity', `${entityRef.value.kind}:${entityRef.value.id}`);
      put('edays', entityDays.value === 30 ? undefined : entityDays.value);
    }
    put('use', user.use);
    put('key', user.key);
    router.replace({ query: next }).catch(() => undefined);
  },
);

const systems = computed<ReadonlyMap<number, MapSystem>>(
  () => universe.value?.systems ?? new Map(),
);
const nameOf = (id: number) => systems.value.get(id)?.name ?? String(id);

/** 星系并到哪个星座或星域里；不合并时没有 */
const keyOf = computed(() => {
  const level = groupLevel.value;
  const all = systems.value;
  return (id: number) => groupOf(level, all.get(id));
});
const merged = (values: ReadonlyMap<number, number>, how: 'sum' | 'average' = 'sum') =>
  groupLevel.value === 'system' ? values : withGroups(values, keyOf.value, how);

const coloring = computed(() => COLORINGS.find((c) => c.id === coloringID.value) ?? COLORINGS[0]!);

const counts = computed<ReadonlyMap<number, number> | undefined>(() => {
  if (period.value === 1) {
    const kills = sourceValues.value.kills;
    if (!kills) return undefined;
    return new Map([...kills].map(([id, k]) => [id, k.ships + k.pods]));
  }
  if (!heat.value) return undefined;
  return new Map(
    [...heat.value.systems].map(([id, s]) => [
      id,
      playersOnly.value ? s.kills - s.npcKills : s.kills,
    ]),
  );
});
const variant = computed({
  get: () => {
    const list = coloring.value.variants;
    return list?.includes(variantQuery.value) ? variantQuery.value : (list?.[0] ?? '');
  },
  set: (value: string) => (variantQuery.value = value),
});
const holdings = useHoldings();
const mineKind = computed(() =>
  coloring.value.id === 'mine'
    ? (variant.value as HoldingKind)
    : (variantQuery.value as HoldingKind),
);
const chooseMine = (kind: HoldingKind) => {
  coloringID.value = 'mine';
  variantQuery.value = kind;
};
/** 每种已读到的财产在各星系的合计，详情面板用 */
const mineTotals = computed(() =>
  Object.fromEntries(
    HOLDING_KINDS.map((kind) => [kind, holdings.totals(kind)] as const).filter(([, m]) => m.size),
  ),
);
// immediate：用链接直接打开“我的财产”着色时也要读取
watch(
  [() => coloring.value.id, variant, holdings.selected],
  () => {
    if (coloring.value.id === 'mine') void holdings.refresh(variant.value as HoldingKind);
  },
  { immediate: true },
);

const layerValues = computed<ReadonlyMap<number, number> | undefined>(() => {
  if (coloring.value.id === 'stations') {
    const stations = universe.value?.stations;
    return stations && merged(new Map([...stations].map(([id, ids]) => [id, ids.length])));
  }
  if (coloring.value.id === 'avoid') return merged(new Map(avoid.value.map((id) => [id, 1])));
  if (coloring.value.id === 'activity' && variant.value.endsWith('24')) {
    const systems = extraHeat.value[24]?.systems;
    const pods = variant.value === 'pods24';
    return (
      systems &&
      merged(new Map([...systems].map(([id, s]) => [id, pods ? s.podKills : s.kills - s.podKills])))
    );
  }
  if (coloring.value.id === 'killValue') {
    const systems = extraHeat.value[variant.value === '168' ? 168 : 24]?.systems;
    return systems && merged(new Map([...systems].map(([id, s]) => [id, s.value])));
  }
  if (coloring.value.id === 'killTrend') {
    const kills = (hours: KillPeriod) => {
      const systems = extraHeat.value[hours]?.systems;
      return systems && merged(new Map([...systems].map(([id, s]) => [id, s.kills])));
    };
    const day = kills(24);
    const week = kills(168);
    if (!day || !week) return undefined;
    // 24 小时击杀太少时倍数没有意义，不上色
    return new Map(
      [...day].flatMap(([id, count]) => {
        const average = (week.get(id) ?? 0) / 7;
        return count >= TREND_MIN_KILLS && average > 0 ? [[id, count / average] as const] : [];
      }),
    );
  }
  if (coloring.value.id === 'mine') {
    const totals = holdings.totals(variant.value as HoldingKind);
    return merged(new Map([...totals].map(([id, row]) => [id, row.total])));
  }
  if (coloring.value.id === 'entity') {
    const systems = entity.value?.systems;
    return systems && merged(new Map([...systems].map(([id, s]) => [id, s.kills + s.losses])));
  }
  const values = coloring.value.values?.(sourceValues.value, variant.value);
  return values && merged(values, coloring.value.merge === 'average' ? 'average' : 'sum');
});
const coloringData = computed<ColoringData>(() => {
  const values = layerValues.value;
  const kills = counts.value && merged(counts.value);
  const positive = values ? [...values.values()].filter((v) => v > 0) : [];
  // 合并时按星座、星域之间的高低分档，展开的星系用同一套刻度
  const ranked = (all: ReadonlyMap<number, number>) =>
    groupLevel.value === 'system'
      ? all.values()
      : [...all].flatMap(([id, value]) => (isGroup(id) ? [value] : []));
  return {
    sources: sourceValues.value,
    counts: kills,
    variant: variant.value,
    factions:
      coloring.value.id === 'factions'
        ? factionNames.value
        : coloring.value.id === 'insurgencies'
          ? pirateNames.value
          : undefined,
    insurgency: insurgency.systems.value,
    splitNull: splitNull.value,
    camps: coloring.value.id === 'camps' ? campColors.value : undefined,
    values,
    scale: values
      ? killScale(ranked(values), positive.length ? Math.min(...positive) : 1)
      : killScale(kills && coloring.value.id === 'kills' ? ranked(kills) : []),
  };
});
/** 正在入侵的海盗势力 */
const pirateNames = computed<ReadonlyMap<number, string>>(() => {
  const ids = [...(insurgency.systems.value?.values() ?? [])].map((row) => row.factionID);
  return new Map(ids.map((id) => [id, universe.value?.factions?.get(id) ?? String(id)]));
});
/** 占有星系的 NPC 势力和名字，多的在前 */
const factionNames = computed<ReadonlyMap<number, string>>(() => {
  const tally = new Map<number, number>();
  for (const system of systems.value.values()) {
    const id = npcOwner(system, sourceValues.value);
    if (id) tally.set(id, (tally.get(id) ?? 0) + 1);
  }
  const names = universe.value?.factions;
  return new Map(
    [...tally]
      .sort((a, b) => b[1] - a[1])
      .flatMap(([id]) => (names?.has(id) ? [[id, names.get(id)!] as const] : [])),
  );
});
const legend = computed(() => {
  const value = coloring.value.legend;
  return typeof value === 'function' ? value(coloringData.value) : value;
});

/** 从别的工具打开时，把路线带回那个页面 */
const user = { use: query('use'), key: query('key') };
const canHandBack = computed(
  () => !!user.key && router.hasRoute(user.use) && !!from.value && !!to.value,
);
const handBack = () => {
  const offer = plan.offer.value;
  if (!offer) return;
  const query = routeQuery({
    ...offer,
    avoid: avoid.value,
    mode: routeMode.value,
    ship: plan.shipID.value ?? undefined,
  });
  router.push({ name: user.use, query: { ...query, key: user.key } });
};
const stopProps = computed(() => ({
  systems: systems.value,
  from: from.value,
  to: to.value,
  via: via.value,
  avoid: avoid.value,
}));
const stopEvents = {
  from: (id: number | undefined) => (from.value = id),
  to: (id: number | undefined) => (to.value = id),
  via: (ids: number[]) => (via.value = ids),
  avoid: (ids: number[]) => (avoid.value = ids),
};

// ---- 图上的按钮 ----
const modeOpen = ref(false);
const layoutOpen = ref(false);
const moreOpen = ref(false);
/** 视角转了多少度，罗盘用 */
const turn = ref(0);
const tunable = computed(() => ['camps', 'entity', 'kills'].includes(coloring.value.id));
const modeGroup = computed(() => modeOf(coloring.value.id, variant.value).group);
/** 星系信息里跟着写哪一组的数据；安全等级和星域本来就有，堵门另外列 */
const detailMode = computed<ModeGroupID | 'none'>(() =>
  ['security', 'region', 'camps'].includes(coloring.value.id) ? 'none' : modeGroup.value,
);
const chooseColoring = (id: string, kind = '') => {
  coloringID.value = id;
  variantQuery.value = kind;
  // 没有可画的内容时，打开能登录授权或填写的面板
  if (id === 'mine' && !holdings.authorized(kind as HoldingKind).length) show('mine');
  if (id === 'avoid' && !avoid.value.length) show('route');
};
watch(layoutOpen, (open) => open || (moreOpen.value = false));
const searchOpen = ref(false);
const searchBox = ref<InstanceType<typeof SystemPicker>>();
const openSearch = async () => {
  searchOpen.value = true;
  await nextTick();
  searchBox.value?.focus();
};
/** 选了一项：收起搜索框，移过去 */
const found = (go: (() => unknown) | 0 | undefined) => {
  if (!go) return;
  searchOpen.value = false;
  go();
};

const markList = computed(() =>
  Object.entries(marks.value).flatMap(([id, mark]) => {
    const system = systems.value.get(Number(id));
    return system ? [{ system, note: mark.note }] : [];
  }),
);
const setMark = (id: number, mark: SystemMark | undefined) => {
  const next = { ...marks.value };
  if (mark) next[id] = mark;
  else delete next[id];
  marks.value = next;
  saveMarks(next);
};

// ---------- 画布 ----------
const container = ref<HTMLElement>();
const overlay = ref<HTMLElement>();
let map: StarMap | undefined;

/** 3D 用真实坐标（游戏里的 y 朝上），2D 用星图布局 */
const pointOf = (system: MapSystem): MapPoint | undefined => {
  if (mode.value === '3d') {
    const [x, y, z] = system.position;
    return { id: system.id, x, y, z: -z };
  }
  return system.flat ? { id: system.id, x: system.flat[0], y: system.flat[1], z: 0 } : undefined;
};

/** 二维布局里没有虫洞 */
const places = computed(() => [...systems.value.values()].flatMap((s) => pointOf(s) ?? []));
const gateLinks = computed(() => {
  const links: [number, number][] = [];
  for (const [a, next] of graph.value ?? []) {
    for (const b of next) if (a < b) links.push([a, b]);
  }
  return links;
});
/** 选中的东西里的星系；选中一个星系时只有它自己，没有选中时为空 */
const chosenSystems = computed<ReadonlySet<number> | undefined>(() => {
  if (selected.value) return new Set([selected.value]);
  const shown = area.value;
  if (!shown) return undefined;
  return new Set(
    [...systems.value.values()]
      .filter((system) => system[`${shown.kind}ID`] === shown.id)
      .map((system) => system.id),
  );
});
/** 展开的星座或星域：选中的星系所在的，或者选中的星座、星域碰到的每一个 */
const openGroups = computed(() => openedBy(chosenSystems.value ?? [], keyOf.value));
/** 合并时仍单独画出来的星系：路线经过的、跳跃范围内的、能换的 */
const singles = computed((before?: string) => {
  const going = navPath.value;
  const text = [
    ...stops.value,
    ...plan.landings.value,
    ...(going ? [going.here, ...nodesOf(going.steps)] : plan.path.value.systems),
    ...plan.inRange.value.map((row) => row.system.id),
    ...(panel.value === 'route' ? plan.matching.value.map((row) => row.system.id) : []),
  ].join();
  return before === text ? before : text;
});
const drawn = computed<Grouping<MapPoint>>(() => {
  const level = groupLevel.value;
  if (level === 'system')
    return { nodes: places.value, edges: gateLinks.value, nodeOf: (id) => id };
  const result = groupPoints(
    places.value,
    gateLinks.value,
    keyOf.value,
    openGroups.value,
    new Set(singles.value.split(',').map(Number)),
  );
  return {
    ...result,
    nodes: result.nodes.map((node) =>
      isGroup(node.id) ? { ...node, group: { level, name: groupName(level, node.id) } } : node,
    ),
  };
});
const groupName = (level: GroupLevel, id: number) =>
  (level === 'region'
    ? universe.value?.regions.get(id)
    : universe.value?.constellations.get(id)?.name) ?? String(id);

const centroidLabels = (
  keyOf: (s: MapSystem) => number,
  nameOfKey: (key: number) => string | undefined,
) => {
  const known = places.value.filter(({ id }) => id < FIRST_UNKNOWN_SPACE_ID);
  return [...centres(known, (id) => keyOf(systems.value.get(id)!)).values()].flatMap((spot) => {
    const text = nameOfKey(spot.id);
    return text ? [{ ...spot, text }] : [];
  });
};

/** 过门段和跳跃段的颜色，和路线面板里一致 */
const LEG_COLOR = { gate: '#35e0ff', jump: '#ff9f43' };
/** 导航：下一段用原来的颜色，之后的调暗；走过的，和现在的位置 */
const LATER_COLOR = { gate: '#1c7f92', jump: '#96602c' };
/** 过门段里走跳桥的那一跳用跳桥的颜色 */
const hopColor = (kind: LegKind, a: number, b: number) =>
  kind === 'gate' && !graph.value?.get(a)?.includes(b) ? BRIDGE_COLOR.open : LEG_COLOR[kind];
const PASSED_COLOR = '#3d4a5c';
const HERE_COLOR = '#5dff8f';

const paintBridges = () =>
  map?.setBridges(
    bridges.settings.rows
      .filter(({ access }) => {
        const layer = bridges.settings.show;
        return layer === 'all' || (layer === 'access' && access);
      })
      .map(({ a, b, access }) => ({
        from: drawn.value.nodeOf(a),
        to: drawn.value.nodeOf(b),
        color: access ? BRIDGE_COLOR.open : BRIDGE_COLOR.closed,
      })),
  );
/** 画在图上的堵门：越热越亮，热的盖在上面 */
const CAMP_GLOW = { high: 1, medium: 0.7, low: 0.45, faint: 0.28 };
const campMarks = computed(() =>
  coloring.value.id === 'camps'
    ? [...gateCamps.camps.value]
        .sort((a, b) => CAMP_HEATS.indexOf(b.heat) - CAMP_HEATS.indexOf(a.heat))
        .map((camp) => ({
          from: camp.systemId,
          to: camp.destinationId,
          kinds: camp.kinds,
          glow: CAMP_GLOW[camp.heat],
        }))
    : [],
);
/** 有堵门的星系按种类上色，合并后的点按里面最热的 */
const campColors = computed<ReadonlyMap<number, string>>(
  () =>
    new Map(
      campMarks.value.flatMap(({ from, kinds }) => {
        const color = CAMP_COLOR[kinds[0]!];
        return [[from, color] as const, [keyOf.value(from) ?? from, color] as const];
      }),
    ),
);
const campLegend = computed(() =>
  CAMP_KINDS.filter((kind) => campMarks.value.some((mark) => mark.kinds.includes(kind))),
);
const paintCamps = () => {
  // 合并后落在同一处的只画一个；热的排在后面，留下的是最热的
  const spots = new Map(
    campMarks.value.map((mark) => {
      const from = drawn.value.nodeOf(mark.from);
      const to = drawn.value.nodeOf(mark.to);
      return [`${from}-${to}`, { ...mark, from, to }];
    }),
  );
  map?.setGateMarks(
    [...spots.values()].map(({ from, to, kinds, glow }) => ({
      from,
      to,
      color: CAMP_COLOR[kinds[0]!],
      glow,
      diamond: kinds[0] === 'fleet',
    })),
  );
};
/** 合并后的点怎么算，写在图例里 */
const mergeNotes = computed(() => {
  if (groupLevel.value === 'system') return [];
  const { merge } = coloring.value;
  return [
    ...(merge ? [`map.group.merge.${merge}`] : []),
    ...(campMarks.value.length ? ['map.group.merge.camp'] : []),
  ];
});

const groupMembers = computed(() => {
  const members = new Map<number, MapSystem[]>();
  for (const system of systems.value.values()) {
    const key = keyOf.value(system.id);
    if (key) members.set(key, [...(members.get(key) ?? []), system]);
  }
  return members;
});
const paint = () => {
  const current = coloringData.value;
  const amounts = current.values ?? (coloring.value.id === 'kills' ? current.counts : undefined);
  map?.setColors({
    color: (id) => {
      const members = groupMembers.value.get(id);
      return members
        ? groupColor(coloring.value, groupSystem(id, members), members, current)
        : coloring.value.color(systems.value.get(id)!, current);
    },
    // 合并后的点大一些；数值型的，数值越高越大
    size: (id) => {
      if (!isGroup(id)) return 1;
      const [base, more] = groupLevel.value === 'region' ? [1.6, 0.4] : [1.2, 0.25];
      return base + more * (amounts ? scaleStep(current.scale ?? [], amounts.get(id) ?? 0) : 1);
    },
    text: (id) => {
      const members = groupMembers.value.get(id);
      const system = members ? groupSystem(id, members) : systems.value.get(id);
      return system ? discText(system, coloring.value, current) : '';
    },
    none: NO_VALUE_COLOR,
  });
  highlight();
};
/** 放大后写在选中的星系旁边：当前着色的名称和它的内容 */
const chosenNote = computed(() => {
  const system = systems.value.get(selected.value ?? 0);
  // 星域名已经写在图上
  if (!system || coloring.value.id === 'region') return '';
  if (coloring.value.id === 'camps') {
    const kinds = campMarks.value.flatMap(({ from, kinds }) => (from === system.id ? kinds : []));
    return CAMP_KINDS.filter((kind) => kinds.includes(kind))
      .map((kind) => i18n.t(`map.camp.kinds.${kind}`))
      .join(' · ');
  }
  const detail = discDetail(system, coloring.value, coloringData.value, lang.value);
  return i18n.t('map.discNote', {
    name: i18n.t(modeOf(coloring.value.id, variant.value).item.label),
    value: typeof detail === 'object' ? i18n.t(detail.key, detail.params ?? {}) : (detail ?? '—'),
  });
});
watch(chosenNote, (text) => map?.setNote(text));

const highlight = () => {
  if (!map) return;
  const entries: { id: number; color: string; chosen?: boolean }[] = [];
  entries.push(...plan.inRange.value.map((r) => ({ id: r.system.id, color: '#2f9fb5' })));
  entries.push(...Object.keys(marks.value).map((id) => ({ id: Number(id), color: '#ffd54a' })));
  entries.push(...avoid.value.map((id) => ({ id, color: '#ff4d4f' })));
  // 换一站时标出能换的星系
  entries.push(
    ...(panel.value === 'route' ? plan.matching.value : []).map((r) => ({
      id: r.system.id,
      color: '#7ae582',
    })),
  );
  entries.push(...stops.value.map((id) => ({ id, color: '#35e0ff' })));
  if (selected.value) entries.push({ id: selected.value, color: '#ffffff', chosen: true });
  const going = navPath.value;
  if (going) entries.push({ id: going.here, color: HERE_COLOR });
  map.setRings(entries.map((entry) => ({ ...entry, id: drawn.value.nodeOf(entry.id) })));
  if (going) {
    map.setRoute(
      nodesOf(going.steps),
      going.steps.map((step, index) => {
        if (index < going.at) return PASSED_COLOR;
        if (index > going.at) return LATER_COLOR[step.kind];
        const nodes = nodesOf(going.steps);
        return hopColor(step.kind, nodes[index]!, nodes[index + 1]!);
      }),
      going.at,
    );
  } else {
    const { systems: ids, kinds } = plan.path.value;
    map.setRoute(
      ids,
      kinds.map((kind, index) => hopColor(kind, ids[index]!, ids[index + 1]!)),
    );
  }
  map.setSphere(plan.range.value ? plan.jumpFrom.value : undefined, plan.range.value ?? 0);
  // 跳跃落地的每一站都要停，都写名称
  map.setPinned([
    ...(selected.value ? [selected.value] : []),
    ...stops.value,
    ...plan.landings.value,
    ...(going ? [going.here, nodeAt(going.steps, going.at + 1)] : []),
  ]);
};

// ---------- 名称 ----------
const labelSettings = reactive(loadLabelSettings());

// ---------- 地标 ----------
/** 和游戏里的星图一样，只写名称，不画点 */
const landmarks = shallowRef<Landmark[]>([]);
const landmarksFailed = ref(false);
const landmark = computed(() => landmarks.value.find(({ id }) => id === landmarkID.value));
const fetchLandmarks = async () => {
  const asked = lang.value;
  try {
    const all = await loadLandmarks(asked);
    if (asked === lang.value) landmarks.value = all;
    landmarksFailed.value = false;
  } catch {
    landmarksFailed.value = true;
  }
};
const drawLandmarks = () => {
  if (!universe.value) return;
  map?.setLandmarks(
    landmarks.value
      .filter(({ id }) => labelSettings.landmark || id === landmarkID.value)
      .map(({ id, name, position: [x, y, z], flat }) =>
        mode.value === '3d'
          ? { id, text: name, x, y, z: -z }
          : { id, text: name, x: flat[0], y: flat[1], z: 0 },
      ),
  );
  map?.setPinnedLandmark(landmarkID.value);
};
const openLandmark = async (id: number, focus = false) => {
  selected.value = area.value = undefined;
  landmarkID.value = id;
  if (!focus) return;
  // 名称开关关着时，选中后才画出来
  await nextTick();
  map?.focusLandmark(id);
};
watch([landmarks, landmarkID, () => labelSettings.landmark], drawLandmarks, { flush: 'post' });
const frameArea = () => {
  const shown = area.value;
  if (!shown) return;
  map?.frameArea(
    new Set(
      [...systems.value.values()]
        .filter((system) => system[`${shown.kind}ID`] === shown.id)
        .map((system) => system.id),
    ),
  );
};
const selectArea = (next: MapArea) => {
  selected.value = landmarkID.value = undefined;
  area.value = next;
};
/** 从链接打开：选中，移过去，看它的信息 */
const openArea = (next: MapArea) => {
  selectArea(next);
  show('info');
  frameArea();
};
const neighbourRegions = computed(() =>
  graph.value ? regionNeighbours(systems.value, graph.value) : new Map<number, Set<number>>(),
);
const gatesOf = (id: number) => graph.value?.get(id)?.length ?? 0;
const labelSource = shallowRef<LabelLevels>();
/** 选中的星系、星座或星域：[星域, 星座] */
const chosen = computed<number[]>(() => {
  const system = systems.value.get(selected.value ?? 0);
  if (system) return [system.regionID, system.constellationID];
  const shown = area.value;
  if (!shown) return [];
  if (shown.kind === 'region') return [shown.id];
  return [universe.value?.constellations.get(shown.id)?.regionID ?? 0, shown.id];
});
/** 选中的星座（或星域）里的连线变亮，通往外面的稍暗 */
const drawLit = () => {
  const [region, constellation] = chosen.value;
  const lit = [...systems.value.values()].filter((system) =>
    constellation ? system.constellationID === constellation : system.regionID === region,
  );
  map?.setLit(new Set(lit.map((system) => system.id)));
};
/** 只画选中的星域或选中的东西的连线 */
const drawLinks = () => {
  const scope = labelSettings.links;
  if (scope === 'all') return map?.setLinkScope(undefined);
  const [region] = chosen.value;
  const ids =
    scope === 'selection'
      ? [...(chosenSystems.value ?? [])]
      : [...systems.value.values()].filter((s) => s.regionID === region).map((s) => s.id);
  map?.setLinkScope(new Set(ids.map(drawn.value.nodeOf)));
};
/** 连线两头是不是同一个星座、星域；合并后的点本身就是一个星座或星域 */
const linkKind = (a: number, b: number): LinkKind => {
  const all = systems.value;
  const regionOf = (id: number) =>
    all.get(id)?.regionID ?? universe.value?.constellations.get(id)?.regionID ?? id;
  if (regionOf(a) !== regionOf(b)) return 'region';
  return (all.get(a)?.constellationID ?? a) === (all.get(b)?.constellationID ?? b)
    ? 'inside'
    : 'constellation';
};
/** 星座里各星系安全等级的平均 */
const constellationSecurity = computed(() => {
  const sums = new Map<number, [sum: number, count: number]>();
  for (const { constellationID, security } of systems.value.values()) {
    const [sum, count] = sums.get(constellationID) ?? [0, 0];
    sums.set(constellationID, [sum + security, count + 1]);
  }
  return new Map([...sums].map(([id, [sum, count]]) => [id, sum / count]));
});
const drawLabels = () => {
  if (!map || !labelSource.value) return;
  const { region, constellation, system } = labelSource.value;
  const [home, homeConstellation] = chosen.value;
  const shown = shownRegions(labelSettings.region, home, neighbourRegions.value);
  const { nodeOf } = drawn.value;
  // 按星域合并时，只有展开的星域里才写星座名
  const inOpen = (id: number) =>
    groupLevel.value !== 'region' ||
    openGroups.value.has(universe.value?.constellations.get(id)?.regionID ?? 0);
  map.setLabels(
    {
      region: shown ? region.filter((label) => shown.has(label.id)) : region,
      constellation: labelSettings.constellation
        ? constellation
            .filter(({ id }) => inOpen(id))
            .map((label) =>
              universe.value?.constellations.get(label.id)?.regionID === home
                ? { ...label, framed: true, security: constellationSecurity.value.get(label.id) }
                : label,
            )
        : [],
      system: system
        .filter(({ id }) => nodeOf(id) === id)
        .map((label) =>
          homeConstellation && systems.value.get(label.id)?.constellationID === homeConstellation
            ? { ...label, member: true }
            : label,
        ),
    },
    labelSettings.system,
    new Set(chosen.value),
  );
};
watch(labelSettings, (value) => {
  saveLabelSettings(value);
  drawLabels();
  drawLinks();
});
watch(splitNull, () => drawLabels());
watch([chosen, selected], () => {
  drawLabels();
  drawLit();
  if (labelSettings.links !== 'all') drawLinks();
});

const rebuild = () => {
  const world = universe.value;
  if (!map || !world || !graph.value) return;
  const points = places.value;
  map.setData(
    mode.value,
    points,
    points.filter((p) => p.id < FIRST_UNKNOWN_SPACE_ID),
  );
  labelSource.value = {
    region: centroidLabels(
      (s) => s.regionID,
      (id) => world.regions.get(id),
    ),
    constellation: centroidLabels(
      (s) => s.constellationID,
      (id) => world.constellations.get(id)?.name,
    ),
    // 星门多的星系优先显示
    system: points
      .map((p) => ({ ...p, text: nameOf(p.id), security: systems.value.get(p.id)?.security }))
      .sort((a, b) => gatesOf(b.id) - gatesOf(a.id) || a.id - b.id),
  };
  drawLandmarks();
  map.setNote(chosenNote.value);
  redraw();
};
/** 合并方式或展开的部分变了：换图上的点，视角不变 */
let onMap: unknown;
const redraw = () => {
  onMap = drawn.value;
  map?.setNodes(drawn.value.nodes, drawn.value.edges, linkKind, drawn.value.nodeOf);
  drawLabels();
  drawLit();
  drawLinks();
  paint();
  paintCamps();
  paintBridges();
};

const select = (id: number, focus = false) => {
  selected.value = id;
  area.value = undefined;
  if (focus) map?.focus(id);
};
/** 点了合并后的点：选中整个星座或星域，展开它 */
const selectGroup = (id: number) => {
  if (groupLevel.value === 'system') return;
  selectArea({ kind: groupLevel.value, id });
};
/** 按住 Ctrl 点是设置目的地，再按住 Shift 是添加路点，和游戏里一样 */
const pick = (id: number, keys: ClickKeys) => {
  if (isGroup(id)) selectGroup(id);
  else if (!keys.ctrl) select(id);
  else if (keys.shift) appendStop(id);
  else setDestination(id);
};
/** 把选中的置中，视角恢复成刚打开时的角度；没有选中时回到全图 */
const recenter = () => {
  if (area.value) return frameArea();
  if (selected.value) map?.focus(selected.value, { level: true });
  else if (landmarkID.value) map?.focusLandmark(landmarkID.value, { level: true });
  else map?.reset();
};

const openPlanner = () => show('route');
const planFrom = (id: number) => {
  from.value = id;
  openPlanner();
};
const planTo = (id: number) => {
  to.value = id;
  openPlanner();
};
/** 设为路线的终点，原来的途经点去掉 */
const setDestination = (id: number) => {
  via.value = [];
  planTo(id);
};
/** 接在路线最后面，原来的终点变成途经点 */
const appendStop = (id: number) => {
  if (to.value && to.value !== id) via.value = [...via.value, to.value];
  planTo(id);
};
const planVia = (id: number) => {
  if (!via.value.includes(id)) via.value = [...via.value, id];
  openPlanner();
};
const planAvoid = (id: number) => (avoid.value = [...new Set([...avoid.value, id])]);

/** 右键菜单（触屏长按） */
const menu = ref<InstanceType<typeof MapMenu>>();
/** Esc 一次关一个 */
const full = useFullView(() => {
  if (menu.value?.close()) return true;
  const open = [searchOpen, modeOpen, moreOpen].find((state) => state.value);
  if (open) open.value = false;
  return !!open;
});
const detail = ref<InstanceType<typeof SystemPanel>>();
const sendWaypoint = async (id: number, append: boolean) => {
  // 结果和授权提示显示在右侧这个星系的详情里
  select(id);
  show('info');
  await nextTick();
  detail.value?.sendWaypoint(append);
};
const openMenu = (id: number | undefined, page: { x: number; y: number }) => {
  const t = i18n.t;
  const items: (MapMenuItem | 'line')[] = [];
  const add = (label: string, run: () => void) => items.push({ label, run });
  if (id && isGroup(id)) {
    add(t('map.menu.detail'), () => {
      selectGroup(id);
      show('info');
    });
    add(t('map.menu.center'), () => map?.center(id));
    add(t('map.local.focus'), () => {
      selectGroup(id);
      frameArea();
    });
  } else if (id) {
    const known = id < FIRST_UNKNOWN_SPACE_ID;
    add(t('map.menu.detail'), () => {
      select(id);
      show('info');
    });
    add(t('map.menu.center'), () => {
      select(id);
      map?.center(id);
    });
    add(t('map.local.focus'), () => select(id, true));
    items.push('line');
    add(t('map.actions.from'), () => planFrom(id));
    add(t('map.actions.via'), () => planVia(id));
    add(t('map.actions.to'), () => planTo(id));
    if (avoid.value.includes(id)) {
      add(t('map.actions.unavoid'), () => (avoid.value = avoid.value.filter((x) => x !== id)));
    } else {
      add(t('map.actions.avoid'), () => planAvoid(id));
    }
    items.push('line');
    if (known) {
      add(t('map.waypoint.setDestination'), () => void sendWaypoint(id, false));
      add(t('map.waypoint.appendOne'), () => void sendWaypoint(id, true));
    }
    add(t(marks.value[id] ? 'map.marks.remove' : 'map.marks.add'), () =>
      setMark(id, marks.value[id] ? undefined : { note: '' }),
    );
    add(t('map.menu.copyName'), () => void copyText(nameOf(id)));
    items.push('line');
    add(t('map.detail.openSystemMap'), () => router.push({ name: 'system-map', params: { id } }));
    if (!known) {
      add(t('map.detail.openWormhole'), () =>
        router.push({ name: 'wormhole-system', params: { system: id } }),
      );
    }
  } else {
    add(t('map.menu.reset'), () => map?.reset());
  }
  const title = id && isGroup(id) ? groupName(groupLevel.value, id) : id && nameOf(id);
  void menu.value?.open(page, title || '', items);
};

const loadNeeded = async (needs: Coloring['needs'] = []) => {
  const keys = needs.filter((key): key is SourceKey => key !== 'counts');
  await Promise.all([
    ensureSources(needs.includes('counts') && period.value === 1 ? [...keys, 'kills'] : keys),
    needs.includes('counts') && period.value !== 1 ? loadHeat() : undefined,
  ]);
};

// 时间段切换得快时，只留最后一次的结果
let heatTicket = 0;
const loadHeat = async () => {
  const hours = period.value;
  if (hours === 1) return;
  const ticket = ++heatTicket;
  try {
    const value = await loadKillHeat(hours);
    if (ticket !== heatTicket) return;
    heat.value = value;
    heatFailed.value = false;
  } catch {
    if (ticket !== heatTicket) return;
    heat.value = undefined;
    heatFailed.value = true;
  }
};

// 击杀价值、趋势两种着色固定看 24 小时和 7 天，和上面“击杀”着色的时间段选择无关
const TREND_MIN_KILLS = 5;
const extraHeat = shallowRef<Partial<Record<KillPeriod, Heat>>>({});
const extraHeatFailed = ref(false);
/** 这种着色要的后端时间段 */
const extraHours = computed<KillPeriod[]>(() => {
  const id = coloring.value.id;
  if (id === 'killTrend') return [24, 168];
  if (id === 'killValue') return [variant.value === '168' ? 168 : 24];
  return id === 'activity' && variant.value.endsWith('24') ? [24] : [];
});
const extraPartialSince = computed(() =>
  Math.max(0, ...extraHours.value.map((h) => extraHeat.value[h]?.partialSince ?? 0)),
);
const ensureExtraHeat = async () => {
  extraHeatFailed.value = false;
  await Promise.all(
    extraHours.value.map(async (h) => {
      try {
        const value = await loadKillHeat(h);
        extraHeat.value = { ...extraHeat.value, [h]: value };
      } catch {
        extraHeatFailed.value = true;
      }
    }),
  );
};
watch([() => coloring.value.id, variant], () => void ensureExtraHeat());

let entityTicket = 0;
const loadEntity = async () => {
  const ref = entityRef.value;
  if (!ref) return;
  const ticket = ++entityTicket;
  entityState.value = 'loading';
  try {
    const [heat] = await Promise.all([
      loadEntityHeat(ref, entityDays.value),
      resolveEntityNames([ref.id]),
    ]);
    if (ticket !== entityTicket) return;
    entity.value = heat;
    entityName.value = getCachedEntityName(ref.id) ?? String(ref.id);
    entityState.value = 'ready';
  } catch {
    if (ticket !== entityTicket) return;
    entity.value = undefined;
    entityState.value = 'failed';
  }
};
const searchEntity = async () => {
  const text = entityText.value.trim();
  if (!text) return;
  entityState.value = 'loading';
  try {
    const found = await resolveEntity(text);
    // 同名时取第一个：联盟 > 军团 > 角色
    const order = ['alliance', 'corporation', 'character'];
    entityRef.value = [...found].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))[0]!;
    await loadEntity();
  } catch (error) {
    entityState.value =
      error instanceof IntelError && error.kind === 'notFound' ? 'notFound' : 'failed';
  }
};
watch(entityDays, () => coloringID.value === 'entity' && void loadEntity());

/** 信息里各组功能要的数据；主权一直要 */
const DETAIL_SOURCES: Partial<Record<ModeGroupID, SourceKey[]>> = {
  statistics: ['kills', 'jumps'],
  militia: ['factionWarfare'],
  conflict: ['incursions'],
  sovereignty: ['sovCampaigns'],
};
const loadDetail = () => {
  if (!selected.value) return;
  void ensureSources(['sovereignty', ...(DETAIL_SOURCES[modeGroup.value] ?? [])]);
  if (modeGroup.value === 'statistics') void loadHeat();
};

watch([universe, graph], rebuild);
// 链接里有不存在的星系
watch(universe, (world) => {
  if (!world || !preview.value) return;
  if (sharedSystems(shared!.draft).every((id) => world.systems.has(id))) return;
  sharedError.value = 'broken';
  dismissShared();
});
watch(mode, () => {
  // 换 2D / 3D 时选中的星系或地标留在画面中间，远近不变
  const zoom = map?.zoom;
  map?.keepPlaces();
  rebuild();
  if (selected.value) map?.focus(selected.value, { zoom });
  else if (landmarkID.value) map?.focusLandmark(landmarkID.value, { zoom });
  else frameArea();
  map?.moveFromKept();
});
watch(drawn, () => drawn.value !== onMap && redraw());
watch(plan.hasJump, (on) => on && void ensureSources(['kills']), { immediate: true });
// 只有算过门时间才用得上真实距离
watch(
  [plan.shipID, plan.hasGate],
  async ([ship, gate]) => {
    if (ship && gate && !gateDistance.value) gateDistance.value = await loadGateDistance();
  },
  { immediate: true },
);
watch(coloring, async (next) => {
  if (next.id === 'entity' && entityRef.value && entityState.value === 'idle') void loadEntity();
  await loadNeeded(next.needs);
  paint();
});
watch(
  [
    panel,
    selected,
    stops,
    avoid,
    marks,
    plan.path,
    plan.inRange,
    plan.matching,
    plan.range,
    navLine,
  ],
  highlight,
);
watch(campMarks, paintCamps);
watch(bridges.settings, paintBridges);
watch([selected, modeGroup], loadDetail);
watch(period, async () => {
  heat.value = undefined;
  heatFailed.value = false;
  if (coloring.value.needs?.includes('counts')) await loadNeeded(['counts']);
});
watch(coloringData, paint);

const load = async () => {
  failed.value = false;
  try {
    [universe.value, graph.value] = await Promise.all([loadUniverse(lang.value), loadGateGraph()]);
  } catch {
    failed.value = true;
  }
};
watch(lang, load);
watch(lang, fetchLandmarks);

onMounted(async () => {
  try {
    map = new StarMap(container.value!, overlay.value!, {
      onPick: pick,
      onArea: (kind, id) => selectArea({ kind, id }),
      onLandmark: (id) => void openLandmark(id),
      onMenu: openMenu,
      onPress: () => {
        menu.value?.close();
        modeOpen.value = false;
      },
      onTurn: (degrees) => (turn.value = degrees),
    });
  } catch {
    failed.value = true;
    return;
  }
  await load();
  rebuild();
  void ensureExtraHeat();
  if (coloring.value.id === 'entity' && entityRef.value) void loadEntity();
  if (area.value) frameArea();
  else if (selected.value) map?.focus(selected.value);
  void fetchLandmarks().then(() => {
    if (landmarkID.value && !area.value) map?.focusLandmark(landmarkID.value);
  });
  await loadNeeded(coloring.value.needs);
  paint();
  loadDetail();
});
onBeforeUnmount(() => map?.dispose());
</script>

<style scoped>
.map-view.page-fill,
.fill {
  display: flex;
  flex-direction: column;
}
.fill {
  flex: 1;
  min-height: 0;
}
.map-page {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 370px;
  height: min(72vh, 820px);
  min-height: 360px;
  overflow: hidden;
  background: #0b0f16;
  border: 1px solid var(--border);
  border-radius: 6px;
}
.map-page.full {
  flex: 1;
  height: auto;
  min-height: 0;
  border: 0;
  border-radius: 0;
}
.map-page.closed {
  grid-template-columns: minmax(0, 1fr) auto;
}
.stage {
  position: relative;
  min-width: 0;
  min-height: 0;
  container-type: size;
}
.canvas {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
.hud {
  position: absolute;
  left: var(--s2);
  right: var(--s2);
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: var(--s1) var(--s2);
  pointer-events: none;
}
.hud > * {
  pointer-events: auto;
}
.top {
  top: var(--s2);
  align-items: start;
}
.bottom {
  bottom: 2px;
  align-items: end;
}
.corner,
.notices {
  justify-self: start;
}
.top :deep(.map-header) {
  grid-column: 2;
}
.bottom .view-bar,
.search {
  justify-self: end;
}
.search {
  grid-column: 3;
}
.search .n-select {
  width: 220px;
  max-width: 45vw;
}
.notices {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  max-width: 320px;
}
.notices p {
  margin: 0;
  padding: var(--s1) var(--s2);
  font-size: var(--t-sm);
  background: rgb(11 15 22 / 0.9);
}
.fine {
  grid-column: 1 / -1;
  margin: 0;
  font-size: var(--t-xs);
  justify-self: start;
  padding: 0 var(--s1);
  line-height: 1.3;
  color: #8d97a8;
  background: rgb(11 15 22 / 0.8);
  pointer-events: none;
}
.fine a {
  pointer-events: auto;
}
.field {
  display: flex;
  gap: var(--s2);
  align-items: center;
}
.field .n-select {
  width: 130px;
}
.entity-input {
  width: 200px;
}
.side {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--panel);
  border-left: 1px solid var(--border);
}
.tabs {
  display: flex;
  align-items: flex-start;
  border-bottom: 1px solid var(--border);
}
[role='tablist'] {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
}
[role='tab'] {
  padding: var(--s2) var(--s3);
  font: inherit;
  color: var(--muted);
  background: none;
  border: 0;
  border-bottom: 2px solid transparent;
  cursor: pointer;
}
[role='tab']:hover {
  color: #fff;
}
[role='tab'].on {
  color: #fff;
  border-bottom-color: var(--accent);
}
.fold {
  background: none;
}
.closed [role='tablist'] {
  display: none;
}
.side-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: var(--s4);
}
.mode-part {
  margin-top: var(--s4);
  padding-top: var(--s3);
  border-top: 1px solid var(--border);
}
.overlay {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}
.overlay :deep(.map-label) {
  position: absolute;
  left: 0;
  top: 0;
  white-space: nowrap;
  color: #c9d3e3;
  font:
    11px system-ui,
    sans-serif;
  line-height: 14px;
  text-shadow:
    0 0 3px #000,
    0 0 3px #000;
}
.overlay :deep(button.map-label) {
  background: none;
  border: 0;
  padding: 0 4px;
  cursor: pointer;
  pointer-events: auto;
}
.overlay :deep(.map-label-region) {
  font:
    600 13px system-ui,
    sans-serif;
  line-height: 18px;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #f0d9a0;
}
.overlay :deep(.map-label-landmark) {
  font:
    italic 12px system-ui,
    sans-serif;
  line-height: 16px;
  letter-spacing: 1px;
  color: #b9c2d0;
}
.overlay :deep(.map-label-constellation) {
  font:
    12px system-ui,
    sans-serif;
  line-height: 16px;
  color: #8fb4d9;
}
.overlay :deep(.map-label-note) {
  font:
    600 12px system-ui,
    sans-serif;
  line-height: 16px;
}
.overlay :deep(.map-label-strong) {
  color: #fff;
}
.overlay :deep(.map-label-framed) {
  outline: 1px solid rgb(143 180 217 / 0.45);
  outline-offset: -1px;
  background: rgb(11 15 22 / 0.5);
}
.stage-note {
  position: absolute;
  top: 45%;
  width: 100%;
  text-align: center;
  color: #c9d3e3;
}
.marks {
  list-style: none;
  padding: 0;
}
.marks li {
  display: flex;
  gap: var(--s2);
  align-items: center;
  padding: var(--s1) 0;
}
.marks li > span {
  flex: 1;
}
.marks li > button {
  background: none;
  border: 0;
  color: inherit;
  cursor: pointer;
}
.muted {
  color: var(--muted);
}
/* 图窄时上下各分两行 */
@container (max-width: 760px) {
  .hud {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .top :deep(.map-header) {
    grid-column: 1;
    grid-row: 1;
  }
  .search {
    grid-column: 2;
  }
  .notices {
    grid-column: 1 / -1;
    grid-row: 2;
  }
  .bottom :deep(.modes) {
    grid-column: 1 / -1;
    min-width: 0;
    order: 1;
  }
  .fine {
    order: 2;
  }
  .corner:has(.layout-panel) :deep(.legend) {
    display: none;
  }
}
/* 布局面板打开时，上面放不下长的图例 */
.corner:has(.layout-panel) :deep(.legend:has(.long)) {
  display: none;
}
/* 图太矮时放不下图例 */
@container (max-height: 400px) {
  .corner :deep(.legend) {
    display: none;
  }
}
/* 手机上面板在图下面，收起时留着标签 */
@media (max-width: 900px) {
  .map-page,
  .map-page.closed {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 62vh auto;
    height: auto;
  }
  .map-page.full {
    grid-template-rows: minmax(0, 1fr) auto;
  }
  .side {
    border-top: 1px solid var(--border);
    border-left: 0;
  }
  .closed [role='tablist'] {
    display: flex;
  }
  .full .side-body {
    max-height: 45dvh;
  }
  .fold {
    transform: rotate(90deg);
  }
}
</style>
