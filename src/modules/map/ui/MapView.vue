<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('map.kicker') }}</span>
      <h1>{{ $t('map.title') }}</h1>
    </header>
    <div class="panel-body">
      <p v-if="failed" role="alert">{{ $t('map.failed') }}</p>
      <p v-if="sharedError" role="alert" data-test="shared-error">
        {{ $t(`map.share.error.${sharedError}`) }}
      </p>
      <div class="layout">
        <div class="stage">
          <div class="frame">
            <div ref="container" class="canvas" role="application" :aria-label="$t('map.title')">
              <div ref="overlay" class="overlay" />
            </div>
            <div class="tools" role="toolbar" :aria-label="$t('map.panels.label')">
              <n-button
                v-for="id in PANELS"
                :key="id"
                size="small"
                :type="panel === id ? 'primary' : 'default'"
                :aria-expanded="panel === id"
                :data-test="`panel-${id}`"
                @click="panel = panel === id ? '' : id"
                >{{ panelLabel(id) }}</n-button
              >
            </div>
            <ul v-if="legend || campLegend.length" class="legend">
              <li v-for="kind in campLegend" :key="kind">
                <span class="swatch camp" :class="kind" :style="{ background: CAMP_COLOR[kind] }" />
                {{ $t(`map.camp.kinds.${kind}`) }}
              </li>
              <li v-for="[color, text] in legend ?? []" :key="text">
                <span class="swatch" :style="{ background: color }" />
                {{ text.startsWith('map.') ? $t(text) : text }}
              </li>
            </ul>
            <p v-if="!universe && !failed" class="stage-note" role="status">
              {{ $t('map.loading') }}
            </p>
          </div>
          <div v-if="panel && universe && graph" ref="toolPanel" class="tool-panel">
            <div v-if="panel === 'display'" class="plan" data-test="display-panel">
              <n-radio-group v-model:value="mode" size="small" name="map-mode">
                <n-radio-button value="2d">2D</n-radio-button>
                <n-radio-button value="3d">3D</n-radio-button>
              </n-radio-group>
              <label class="field">
                <span class="muted">{{ $t('map.color.label') }}</span>
                <n-select v-model:value="coloringID" size="small" :options="coloringOptions" />
              </label>
              <label v-if="coloring.variants" class="field">
                <span class="muted">{{ $t('map.color.variant') }}</span>
                <n-select v-model:value="variant" size="small" :options="variantOptions" />
              </label>
              <template v-if="coloringID === 'entity'">
                <n-input
                  v-model:value="entityText"
                  size="small"
                  class="entity-input"
                  :placeholder="$t('map.entity.placeholder')"
                  :aria-label="$t('map.entity.placeholder')"
                  @keyup.enter="searchEntity"
                />
                <n-button size="small" :loading="entityState === 'loading'" @click="searchEntity">{{
                  $t('map.entity.search')
                }}</n-button>
                <n-radio-group v-model:value="entityDays" size="small" name="map-entity-days">
                  <n-radio-button v-for="days in ENTITY_WINDOWS" :key="days" :value="days">{{
                    $t('map.entity.days', { days })
                  }}</n-radio-button>
                </n-radio-group>
              </template>
              <template v-if="coloringID === 'kills'">
                <n-radio-group v-model:value="period" size="small" name="map-period">
                  <n-radio-button v-for="hours in KILL_PERIODS" :key="hours" :value="hours">{{
                    $t(`map.heat.period${hours}`)
                  }}</n-radio-button>
                </n-radio-group>
                <n-checkbox v-model:checked="playersOnly" :disabled="period === 1">{{
                  $t('map.heat.playersOnly')
                }}</n-checkbox>
              </template>
              <h3>{{ $t('map.labels.title') }}</h3>
              <label class="field">
                <span class="muted">{{ $t('map.labels.region') }}</span>
                <n-select
                  v-model:value="labelSettings.region"
                  size="small"
                  :options="regionLabelOptions"
                  data-test="region-labels"
                />
              </label>
              <n-checkbox v-model:checked="labelSettings.constellation">{{
                $t('map.labels.constellation')
              }}</n-checkbox>
              <n-checkbox v-model:checked="labelSettings.system">{{
                $t('map.labels.system')
              }}</n-checkbox>
              <n-checkbox v-model:checked="labelSettings.landmark" data-test="landmark-toggle">{{
                $t('map.labels.landmark')
              }}</n-checkbox>
              <p class="muted small">{{ $t('map.labels.note') }}</p>
            </div>
            <SharedPreview
              v-else-if="panel === 'route' && preview && shared"
              :plan="plan"
              :universe="universe"
              :systems="sharedSystems(shared.draft)"
              :avoid="avoid"
              :camped="sharedCamped"
              @accept="importShared"
              @dismiss="dismissShared"
              @select="(id) => select(id, true)"
            />
            <NavPanel
              v-else-if="panel === 'route' && nav.active.value"
              :nav="nav"
              :universe="universe"
              :camps="gateCamps"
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
                  :plan="plan"
                  :universe="universe"
                  :graph="graph"
                  :mode="routeMode"
                  :avoid="avoid"
                  @select="(id) => select(id, true)"
                />
              </template>
            </RoutePanel>
            <CampPanel
              v-else-if="panel === 'camps'"
              :state="gateCamps"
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
            <template v-else-if="panel === 'marks'">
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
          <p class="stage-hint muted">{{ $t(mode === '2d' ? 'map.hint2d' : 'map.hint3d') }}</p>
        </div>
        <aside v-if="universe && graph" class="side">
          <SystemPicker
            :value="selected"
            :systems="systems"
            :placeholder="$t('map.search')"
            :landmarks="landmarks"
            @update:value="(id: number | undefined) => id && select(id, true)"
            @landmark="(id) => openLandmark(id, true)"
          />
          <dl v-if="stops.length" class="summary" data-test="route-summary">
            <dt>{{ $t('map.tabs.route') }}</dt>
            <dd>
              {{ from ? nameOf(from) : '—' }} → {{ to ? nameOf(to) : '—' }}
              <span v-if="pathLength" class="muted">{{ pathLength }}</span>
            </dd>
          </dl>
          <p v-if="heatFailed && period !== 1" role="alert">{{ $t('map.heat.unavailable') }}</p>
          <p v-else-if="heat?.partialSince && period !== 1" class="muted">
            {{
              $t('map.heat.partial', { since: new Date(heat.partialSince * 1000).toLocaleString() })
            }}
          </p>
          <p v-if="coloringID === 'kills' && period === 1" class="muted">
            {{ $t('map.heat.oneHour') }}
          </p>
          <p v-if="extraHeatFailed && ['killValue', 'killTrend'].includes(coloringID)" role="alert">
            {{ $t('map.heat.unavailable') }}
          </p>
          <p v-if="failedSources.length" role="alert" data-test="source-failed">
            {{ $t('map.sourceFailed', { names: failedSourceNames }) }}
            <n-button size="tiny" @click="ensureSources(failedSources)">{{
              $t('map.retry')
            }}</n-button>
          </p>
          <p v-if="landmarksFailed" role="alert">
            {{ $t('map.sourceFailed', { names: $t('map.landmark.title') }) }}
            <n-button size="tiny" @click="fetchLandmarks">{{ $t('map.retry') }}</n-button>
          </p>
          <p v-if="coloringID === 'entity'" :role="entityState === 'ready' ? 'status' : 'alert'">
            <template v-if="entityState === 'idle'">{{ $t('map.entity.hint') }}</template>
            <template v-else-if="entityState === 'notFound'">{{
              $t('map.entity.notFound')
            }}</template>
            <template v-else-if="entityState === 'failed'">{{ $t('map.entity.failed') }}</template>
            <template v-else-if="entityState === 'ready' && entity">
              {{ $t('map.entity.shown', { name: entityName, count: entity.systems.size }) }}
              <span v-if="entity.incomplete" class="muted">{{ $t('map.entity.incomplete') }}</span>
            </template>
          </p>
          <template v-if="selectedCamps.length">
            <h3>{{ $t('map.tabs.camps') }}</h3>
            <CampList
              :camps="selectedCamps"
              :universe="universe"
              :now="campsNow"
              @select="(id) => select(id, true)"
            />
          </template>
          <LandmarkPanel
            v-if="landmark"
            :landmark="landmark"
            :flat="mode === '2d'"
            @focus="(id) => map?.focusLandmark(id)"
          />
          <SystemPanel
            v-else
            ref="detail"
            :universe="universe"
            :graph="graph"
            :system-id="selected"
            :lang="lang"
            :sovereignty="sourceValues.sovereignty"
            :kills="sourceValues.kills"
            :period="period"
            :heat="heat"
            :jumps="sourceValues.jumps"
            :sources="sourceValues"
            :entity="entity?.systems"
            :mine="mineTotals"
            :mark="selected ? marks[selected] : undefined"
            @select="(id) => select(id, true)"
            @from="planFrom"
            @via="planVia"
            @to="planTo"
            @avoid="planAvoid"
            @mark="setMark"
            @area="openArea"
          />
        </aside>
      </div>
      <FinePrint>{{ $t('map.finePrint') }}</FinePrint>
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
import type { GateGraph } from '@/core/sde/gateRoute';
import { loadGateDistance, type GateDistance } from '@/core/sde/gatePositions';
import { loadGateGraph } from '@/core/sde/gates';
import { getCachedEntityName, resolveEntityNames } from '@/core/esi/entityNames';
import FinePrint from '@/shared/ui/FinePrint.vue';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { IntelError, resolveEntity, type EntityRef } from '@/modules/intel';
import { COLORINGS, type Coloring, type ColoringData } from '../domain/coloring';
import type { SourceKey } from '../domain/sources';
import { KILL_PERIODS, loadKillHeat, type Heat, type KillPeriod } from '../domain/heat';
import { killScale } from '../domain/scale';
import { copyText } from '@/shared/copyText';
import { FIRST_UNKNOWN_SPACE_ID } from '@/shared/route/jump';
import {
  ENTITY_WINDOWS,
  loadEntityHeat,
  type EntityHeat,
  type EntityWindow,
} from '../domain/entityHeat';
import { HOLDING_KINDS, type HoldingKind } from '../domain/holdings';
import {
  loadLabelSettings,
  REGION_LABELS,
  regionNeighbours,
  saveLabelSettings,
  shownRegions,
} from '../domain/mapLabels';
import { loadLandmarks, type Landmark } from '../domain/landmarks';
import { loadAvoid, saveAvoid } from '../domain/avoid';
import { PLACE_FILTERS } from '../domain/docking';
import { holdsText, parseHolds } from '../domain/editRoute';
import {
  keepThrough,
  parseShared,
  sharedSystems,
  shareText,
  type SharedFailure,
} from '../domain/shareRoute';
import { nodeAt, nodesOf } from '../domain/navigation';
import { loadMarks, saveMarks, type SystemMark } from '../domain/marks';
import type { RouteMode } from '@/shared/route/routing';
import { gateKey, NOTHING_TO_AVOID } from '@/shared/route/routeAvoid';
import { kindsText, parseKinds } from '@/shared/route/legKinds';
import { parsePicks, picksText } from '@/shared/route/mixedRoute';
import { routeQuery } from '@/shared/route/routePlan';
import type { MapMode, MapSystem } from '@/shared/route/types';
import { loadUniverse, type Universe } from '@/shared/route/universe';
import { CAMP_COLOR, CAMP_HEATS, CAMP_KINDS, campsOnPath } from '../domain/camps';
import type { MapArea } from './AreaLink.vue';
import CampList from './CampList.vue';
import CampPanel from './CampPanel.vue';
import CampRoute from './CampRoute.vue';
import LandmarkPanel from './LandmarkPanel.vue';
import NavPanel from './NavPanel.vue';
import RoutePanel from './RoutePanel.vue';
import RouteStops from './RouteStops.vue';
import { StarMap, type LabelLevels, type MapPoint } from './starMap';
import MapMenu, { type MapMenuItem } from './MapMenu.vue';
import SharedPreview from './SharedPreview.vue';
import SystemPanel from './SystemPanel.vue';
import MinePanel from './MinePanel.vue';
import SystemPicker from './SystemPicker.vue';
import { useGateCamps } from './useGateCamps';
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
const coloringID = ref(
  COLORINGS.some((c) => c.id === query('color')) ? query('color') : 'security',
);
const selected = ref<number | undefined>(Number(query('system')) || undefined);
/** 选中的地标；和选中的星系只留一个 */
const landmarkID = ref<number | undefined>(
  selected.value ? undefined : Number(query('landmark')) || undefined,
);
watch(selected, (id) => id && (landmarkID.value = undefined));
/** 从信息框里打开的星域或星座 */
const area = shallowRef<MapArea | undefined>(
  (['constellation', 'region'] as const)
    .map((kind) => ({ kind, id: Number(query(kind)) }))
    .find(({ id }) => id > 0),
);
/** 图内左上角打开的面板；空 = 都收起。地址里仍叫 tab，别的工具用 tab=route 打开路线 */
const PANELS = ['display', 'route', 'camps', 'mine', 'marks'] as const;
type PanelID = (typeof PANELS)[number] | '';
/** 旧链接里跳跃是单独一页：没写每段走法的，全程都跳 */
const oldJump = query('tab') === 'jump' || query('path') === 'jump';
// 别人分享的路线：先预览，点导入才成为自己的
const opened = query('r') ? parseShared(query('r')) : undefined;
const shared = typeof opened === 'object' ? opened : undefined;
const sharedError = ref<SharedFailure | undefined>(typeof opened === 'string' ? opened : undefined);
const preview = ref(!!shared);
const panel = ref<PanelID>(
  shared || query('tab') === 'jump' ? 'route' : (PANELS.find((id) => id === query('tab')) ?? ''),
);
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
/** 预览时照原样显示，不受自己要避开的影响 */
const planAvoided = computed(() => (preview.value ? [] : avoid.value));
const alsoAvoid = computed(() => (preview.value ? NOTHING_TO_AVOID : gateCamps.avoid.value));
const campsNow = gateCamps.now;
const selectedCamps = computed(() =>
  gateCamps.camps.value.filter(
    (camp) => camp.systemId === selected.value || camp.destinationId === selected.value,
  ),
);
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
const plan = useRoutePlan(
  {
    universe,
    graph,
    distance: gateDistance,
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
  graph,
  distance: gateDistance,
  mode: routeMode,
  resume: !shared && !query('key'),
});
if (nav.active.value) panel.value ||= 'route';
const panelLabel = (id: (typeof PANELS)[number]) => {
  if (id === 'display') return displaySummary.value;
  return i18n.t(id === 'route' && nav.active.value ? 'map.nav.active' : `map.tabs.${id}`);
};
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
const shareLink = computed(() => {
  const text = shareText({
    legs: plan.legs.value,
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
    put('color', coloringID.value === 'security' ? undefined : coloringID.value);
    put('system', selected.value);
    put('landmark', landmarkID.value);
    if (area.value) put(area.value.kind, area.value.id);
    put('tab', panel.value);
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
    put('mids', picksText(plan.legs.value));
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

const coloring = computed(() => COLORINGS.find((c) => c.id === coloringID.value) ?? COLORINGS[0]!);
const coloringOptions = computed(() =>
  COLORINGS.map((c) => ({ value: c.id, label: i18n.t(`map.color.${c.id}`) })),
);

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
const variantOptions = computed(() =>
  (coloring.value.variants ?? []).map((v) => ({
    value: v,
    label: i18n.t(`map.variant.${coloring.value.id}.${v}`),
  })),
);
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

const layerValues = computed(() => {
  if (coloring.value.id === 'killValue') {
    const systems = extraHeat.value[variant.value === '168' ? 168 : 24]?.systems;
    return systems && new Map([...systems].map(([id, s]) => [id, s.value]));
  }
  if (coloring.value.id === 'killTrend') {
    const day = extraHeat.value[24]?.systems;
    const week = extraHeat.value[168]?.systems;
    if (!day || !week) return undefined;
    // 24 小时击杀太少时倍数没有意义，不上色
    return new Map(
      [...day].flatMap(([id, s]) => {
        const average = (week.get(id)?.kills ?? 0) / 7;
        return s.kills >= TREND_MIN_KILLS && average > 0 ? [[id, s.kills / average] as const] : [];
      }),
    );
  }
  if (coloring.value.id === 'mine') {
    const totals = holdings.totals(variant.value as HoldingKind);
    return new Map([...totals].map(([id, row]) => [id, row.total]));
  }
  if (coloring.value.id === 'entity') {
    const systems = entity.value?.systems;
    return systems && new Map([...systems].map(([id, s]) => [id, s.kills + s.losses]));
  }
  return coloring.value.values?.(sourceValues.value, variant.value);
});
const coloringData = computed<ColoringData>(() => {
  const values = layerValues.value;
  const positive = values ? [...values.values()].filter((v) => v > 0) : [];
  return {
    sources: sourceValues.value,
    counts: counts.value,
    variant: variant.value,
    values,
    scale: values
      ? killScale(positive, positive.length ? Math.min(...positive) : 1)
      : killScale(counts.value?.values() ?? []),
  };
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
/** 右侧栏里那一行：几道门、几次跳跃 */
const pathLength = computed(() => {
  const { gates, hops } = plan.totals.value;
  return [
    ...(gates
      ? [`${i18n.t('map.route.gate')} ${i18n.t('map.route.jumps', { count: gates })}`]
      : []),
    ...(hops ? [i18n.t('map.route.jumpCount', { count: hops })] : []),
  ].join(' · ');
});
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

/** 收起时按钮上写着现在的显示方式 */
const displaySummary = computed(() => {
  const shown = coloring.value.variants
    ? ` · ${i18n.t(`map.variant.${coloring.value.id}.${variant.value}`)}`
    : '';
  return `${mode.value.toUpperCase()} · ${i18n.t(`map.color.${coloring.value.id}`)}${shown}`;
});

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
const toolPanel = ref<HTMLElement>();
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

const centroidLabels = (
  points: MapPoint[],
  keyOf: (s: MapSystem) => number,
  nameOfKey: (key: number) => string | undefined,
) => {
  const sums = new Map<number, [number, number, number, number]>();
  for (const point of points) {
    if (point.id >= FIRST_UNKNOWN_SPACE_ID) continue;
    const key = keyOf(systems.value.get(point.id)!);
    const sum = sums.get(key) ?? [0, 0, 0, 0];
    sums.set(key, [sum[0] + point.x, sum[1] + point.y, sum[2] + point.z, sum[3] + 1]);
  }
  return [...sums].flatMap(([id, [x, y, z, n]]) => {
    const text = nameOfKey(id);
    return text ? [{ id, text, x: x / n, y: y / n, z: z / n }] : [];
  });
};

/** 过门段和跳跃段的颜色，和路线面板里一致 */
const LEG_COLOR = { gate: '#35e0ff', jump: '#ff9f43' };
/** 导航：下一段用原来的颜色，之后的调暗；走过的，和现在的位置 */
const LATER_COLOR = { gate: '#1c7f92', jump: '#96602c' };
const PASSED_COLOR = '#3d4a5c';
const HERE_COLOR = '#5dff8f';

/** 画在图上的堵门：越热越亮，热的盖在上面 */
const CAMP_GLOW = { high: 1, medium: 0.7, low: 0.45, faint: 0.28 };
const campMarks = computed(() =>
  gateCamps.settings.layer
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
const campLegend = computed(() =>
  CAMP_KINDS.filter((kind) => campMarks.value.some((mark) => mark.kinds.includes(kind))),
);
const paintCamps = () =>
  map?.setGateMarks(
    campMarks.value.map(({ from, to, kinds, glow }) => ({
      from,
      to,
      color: CAMP_COLOR[kinds[0]!],
      glow,
      diamond: kinds[0] === 'fleet',
    })),
  );

const paint = () => {
  const current = coloringData.value;
  map?.setColors((id) => coloring.value.color(systems.value.get(id)!, current));
  highlight();
};

const highlight = () => {
  if (!map) return;
  const entries: { id: number; color: string }[] = [];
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
  if (selected.value) entries.push({ id: selected.value, color: '#ffffff' });
  const going = navPath.value;
  if (going) entries.push({ id: going.here, color: HERE_COLOR });
  map.setRings(entries);
  if (going) {
    map.setRoute(
      nodesOf(going.steps),
      going.steps.map((step, index) => {
        if (index < going.at) return PASSED_COLOR;
        return index === going.at ? LEG_COLOR[step.kind] : LATER_COLOR[step.kind];
      }),
      going.at,
    );
  } else {
    const { systems: ids, kinds } = plan.path.value;
    map.setRoute(
      ids,
      kinds.map((kind) => LEG_COLOR[kind]),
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
  selected.value = undefined;
  landmarkID.value = id;
  if (!focus) return;
  area.value = undefined;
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
const openArea = (next: MapArea) => {
  area.value = next;
  frameArea();
};
const regionLabelOptions = computed(() =>
  REGION_LABELS.map((value) => ({ value, label: i18n.t(`map.labels.regions.${value}`) })),
);
const neighbourRegions = computed(() =>
  graph.value ? regionNeighbours(systems.value, graph.value) : new Map<number, Set<number>>(),
);
const gatesOf = (id: number) => graph.value?.get(id)?.length ?? 0;
const labelSource = shallowRef<LabelLevels>();
const drawLabels = () => {
  if (!map || !labelSource.value) return;
  const { region, constellation, system } = labelSource.value;
  const home = systems.value.get(selected.value ?? 0)?.regionID;
  const shown = shownRegions(labelSettings.region, home, neighbourRegions.value);
  map.setLabels(
    {
      region: shown ? region.filter((label) => shown.has(label.id)) : region,
      constellation: labelSettings.constellation ? constellation : [],
      system,
    },
    labelSettings.system,
  );
};
watch(labelSettings, (value) => {
  saveLabelSettings(value);
  drawLabels();
});
watch(selected, () => labelSettings.region !== 'all' && drawLabels());

const rebuild = () => {
  const world = universe.value;
  if (!map || !world || !graph.value) return;
  const points = [...world.systems.values()].flatMap((s) => pointOf(s) ?? []);
  const edges: [number, number][] = [];
  for (const [a, next] of graph.value) {
    for (const b of next) if (a < b) edges.push([a, b]);
  }
  map.setData(
    mode.value,
    points,
    edges,
    points.filter((p) => p.id < FIRST_UNKNOWN_SPACE_ID),
  );
  labelSource.value = {
    region: centroidLabels(
      points,
      (s) => s.regionID,
      (id) => world.regions.get(id),
    ),
    constellation: centroidLabels(
      points,
      (s) => s.constellationID,
      (id) => world.constellations.get(id)?.name,
    ),
    // 星门多的星系优先显示
    system: points
      .map((p) => ({ ...p, text: nameOf(p.id) }))
      .sort((a, b) => gatesOf(b.id) - gatesOf(a.id) || a.id - b.id),
  };
  drawLabels();
  drawLandmarks();
  paint();
  paintCamps();
};

const select = (id: number, focus = false) => {
  selected.value = id;
  if (focus) {
    area.value = undefined;
    map?.focus(id);
  }
};

const openPlanner = () => (panel.value = 'route');
const planFrom = (id: number) => {
  from.value = id;
  openPlanner();
};
const planTo = (id: number) => {
  to.value = id;
  openPlanner();
};
const planVia = (id: number) => {
  if (!via.value.includes(id)) via.value = [...via.value, id];
  openPlanner();
};
const planAvoid = (id: number) => (avoid.value = [...new Set([...avoid.value, id])]);

/** 右键菜单（触屏长按） */
const menu = ref<InstanceType<typeof MapMenu>>();
const detail = ref<InstanceType<typeof SystemPanel>>();
const sendWaypoint = async (id: number, append: boolean) => {
  // 结果和授权提示显示在右侧这个星系的详情里
  select(id);
  await nextTick();
  detail.value?.sendWaypoint(append);
};
const openMenu = (id: number | undefined, page: { x: number; y: number }) => {
  const t = i18n.t;
  const items: (MapMenuItem | 'line')[] = [];
  const add = (label: string, run: () => void) => items.push({ label, run });
  if (id) {
    const known = id < FIRST_UNKNOWN_SPACE_ID;
    add(t('map.menu.detail'), () => select(id));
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
  void menu.value?.open(page, id ? nameOf(id) : '', items);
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
const ensureExtraHeat = async () => {
  const id = coloring.value.id;
  const hours: KillPeriod[] =
    id === 'killTrend' ? [24, 168] : id === 'killValue' ? [variant.value === '168' ? 168 : 24] : [];
  extraHeatFailed.value = false;
  await Promise.all(
    hours.map(async (h) => {
      try {
        extraHeat.value = { ...extraHeat.value, [h]: await loadKillHeat(h) };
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

const loadDetail = () => {
  if (!selected.value) return;
  void ensureSources([
    'kills',
    'sovereignty',
    'jumps',
    'incursions',
    'factionWarfare',
    'sovCampaigns',
  ]);
  void loadHeat();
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
  rebuild();
  if (selected.value) map?.focus(selected.value, zoom);
  else if (landmarkID.value) map?.focusLandmark(landmarkID.value, zoom);
  else frameArea();
});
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
watch(selected, loadDetail);
watch(period, async () => {
  heat.value = undefined;
  heatFailed.value = false;
  if (coloring.value.needs?.includes('counts')) await loadNeeded(['counts']);
  else if (selected.value) await loadHeat();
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
      onPick: (id) => select(id),
      onLandmark: (id) => void openLandmark(id),
      onMenu: openMenu,
      onPress: () => menu.value?.close(),
      // 窄屏上面板在图的下面，不挡图
      covered: () => {
        const el = toolPanel.value;
        return el && getComputedStyle(el).position === 'absolute'
          ? el.offsetLeft + el.offsetWidth
          : 0;
      },
    });
  } catch {
    failed.value = true;
    return;
  }
  await load();
  // 面板先画出来，取景才知道要让开多少
  await nextTick();
  map?.resize();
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
watch(
  () => !!toolPanel.value,
  () => map?.resize(),
  { flush: 'post' },
);
onBeforeUnmount(() => map?.dispose());
</script>

<style scoped>
.field {
  display: flex;
  gap: var(--s2);
  align-items: center;
  justify-content: space-between;
}
.field .n-select {
  width: 180px;
  flex: none;
}
.tools {
  position: absolute;
  top: var(--s2);
  left: var(--s2);
  right: var(--s2);
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1);
  pointer-events: none;
}
.tools > * {
  pointer-events: auto;
}
.tools :deep(.n-button:not(.n-button--primary-type)) {
  background: var(--panel);
}
.tool-panel {
  position: absolute;
  top: 44px;
  left: var(--s2);
  width: 350px;
  max-width: calc(100% - 2 * var(--s2));
  max-height: calc(min(72vh, 820px) - 56px);
  overflow-y: auto;
  padding: var(--s3);
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 6px;
}
.legend {
  position: absolute;
  right: var(--s2);
  bottom: var(--s2);
  margin: 0;
  padding: var(--s1) var(--s2);
  list-style: none;
  font-size: var(--t-sm);
  color: #c9d3e3;
  background: rgb(11 15 22 / 0.75);
  border-radius: 4px;
  pointer-events: none;
}
.summary {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--s1) var(--s3);
  margin: var(--s3) 0;
}
.summary dt {
  color: var(--muted);
}
.summary dd {
  margin: 0;
}
.small {
  font-size: var(--t-sm);
}
.swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
}
.swatch.camp {
  border-radius: 0;
  clip-path: polygon(50% 0, 100% 100%, 0 100%);
}
.swatch.camp.fleet {
  clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: var(--s4);
}
.stage {
  position: relative;
  min-width: 0;
}
.frame {
  position: relative;
}
.canvas {
  position: relative;
  height: min(72vh, 820px);
  min-height: 360px;
  overflow: hidden;
  background: #0b0f16;
  border: 1px solid var(--border);
  border-radius: 6px;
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
.overlay :deep(.map-label-strong) {
  color: #fff;
}
.stage-note {
  position: absolute;
  top: 45%;
  width: 100%;
  text-align: center;
  color: #c9d3e3;
}
.stage-hint {
  font-size: var(--t-sm);
  margin: var(--s2) 0 0;
}
.side {
  min-width: 0;
  max-height: min(78vh, 880px);
  overflow-y: auto;
}
.plan {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.plan p,
.plan h3 {
  margin: 0;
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
@media (max-width: 900px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .canvas {
    height: 62vh;
  }
  /* 手机上放在图下面，不挡图 */
  .tool-panel {
    position: static;
    width: auto;
    max-width: none;
    max-height: none;
    margin-top: var(--s2);
  }
  .side {
    max-height: none;
  }
}
</style>
