<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('map.kicker') }}</span>
      <h1>{{ $t('map.title') }}</h1>
    </header>
    <div class="panel-body">
      <p v-if="failed" role="alert">{{ $t('map.failed') }}</p>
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
                >{{ id === 'display' ? displaySummary : $t(`map.tabs.${id}`) }}</n-button
              >
            </div>
            <ul v-if="legend" class="legend">
              <li v-for="[color, text] in legend" :key="text">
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
              <p class="muted small">{{ $t('map.labels.note') }}</p>
            </div>
            <div v-else-if="panel === 'route'" class="plan">
              <RouteStops v-bind="stopProps" v-on="stopEvents" />
              <n-radio-group v-model:value="routeMode" size="small" name="map-route-mode">
                <n-radio-button value="shortest">{{ $t('map.route.shortest') }}</n-radio-button>
                <n-radio-button value="highsec">{{ $t('map.route.highsec') }}</n-radio-button>
                <n-radio-button value="avoid">{{ $t('map.route.avoidUnsafe') }}</n-radio-button>
              </n-radio-group>
              <p v-if="!route" class="muted">{{ $t('map.plan.pick') }}</p>
              <template v-else>
                <p v-if="route.failed" role="alert">
                  {{
                    $t('map.plan.noRoute', {
                      from: nameOf(route.failed[0]),
                      to: nameOf(route.failed[1]),
                    })
                  }}
                </p>
                <template v-else>
                  <p>{{ $t('map.route.jumps', { count: route.systems.length - 1 }) }}</p>
                  <n-button
                    v-if="canHandBack"
                    size="small"
                    type="primary"
                    @click="handBack('route')"
                    >{{ $t('map.plan.handBack') }}</n-button
                  >
                  <SendWaypoints :targets="stops.slice(1)" :all="route.systems.slice(1)" />
                </template>
                <RouteList
                  :systems="routeSystems"
                  :stops="stops"
                  :regions="universe.regions"
                  @select="(id) => select(id, true)"
                />
              </template>
            </div>
            <JumpPanel
              v-else-if="panel === 'jump'"
              :plan="jump"
              :universe="universe"
              :can-hand-back="canHandBack"
              :kills="sourceValues.kills"
              @select="(id) => select(id, true)"
              @hand-back="handBack('jump')"
            >
              <template #stops><RouteStops v-bind="stopProps" v-on="stopEvents" /></template>
            </JumpPanel>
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
            @update:value="(id: number | undefined) => id && select(id, true)"
          />
          <dl v-if="stops.length" class="summary" data-test="route-summary">
            <dt>{{ $t(pathKind === 'jump' ? 'map.tabs.jump' : 'map.tabs.route') }}</dt>
            <dd>
              {{ from ? nameOf(from) : '—' }} → {{ to ? nameOf(to) : '—' }}
              <span v-if="pathJumps" class="muted">{{
                $t('map.route.jumps', { count: pathJumps })
              }}</span>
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
          <SystemPanel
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
          />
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
import type { GateGraph } from '@/core/sde/gateRoute';
import { loadGateGraph } from '@/core/sde/gates';
import { getCachedEntityName, resolveEntityNames } from '@/core/esi/entityNames';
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
import { PLACE_FILTERS } from '../domain/docking';
import { loadMarks, saveMarks, type SystemMark } from '../domain/marks';
import type { RouteMode } from '@/shared/route/routing';
import { gateRouteOf, routeQuery } from '@/shared/route/routePlan';
import type { MapMode, MapSystem } from '@/shared/route/types';
import { loadUniverse, type Universe } from '@/shared/route/universe';
import JumpPanel from './JumpPanel.vue';
import RouteList from './RouteList.vue';
import RouteStops from './RouteStops.vue';
import SendWaypoints from './SendWaypoints.vue';
import { StarMap, type LabelLevels, type MapPoint } from './starMap';
import MapMenu, { type MapMenuItem } from './MapMenu.vue';
import SystemPanel from './SystemPanel.vue';
import MinePanel from './MinePanel.vue';
import SystemPicker from './SystemPicker.vue';
import { useHoldings } from './useHoldings';
import { useJumpPlan } from './useJumpPlan';
import { useSources } from './useSources';

const i18n = useI18n();
const router = useRouter();
const current = useRoute();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale());

const universe = shallowRef<Universe>();
const graph = shallowRef<GateGraph>();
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
/** 图内左上角打开的面板；空 = 都收起。地址里仍叫 tab，别的工具用 tab=route、tab=jump 打开 */
const PANELS = ['display', 'route', 'jump', 'mine', 'marks'] as const;
type PanelID = (typeof PANELS)[number] | '';
const panel = ref<PanelID>(PANELS.find((id) => id === query('tab')) ?? '');
/** 图上画的是星门路线还是跳跃路线：最后打开的那个，面板收起后仍然画着 */
const pathKind = ref<'route' | 'jump'>(
  panel.value === 'jump' || (panel.value !== 'route' && query('path') === 'jump')
    ? 'jump'
    : 'route',
);
watch(panel, (id) => {
  if (id === 'route' || id === 'jump') pathKind.value = id;
});
const from = ref<number | undefined>(Number(query('from')) || undefined);
const to = ref<number | undefined>(Number(query('to')) || undefined);
const via = ref<number[]>(numbers(query('via')));
const avoid = ref<number[]>(numbers(query('avoid')));
const routeMode = ref<RouteMode>((query('mode') as RouteMode) || 'shortest');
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
const jump = useJumpPlan(
  { universe, lang, from, to, via, avoid, active: computed(() => pathKind.value === 'jump') },
  {
    shipID: Number(query('ship')) || null,
    calibration: level('jdc'),
    conservation: level('jfc'),
    freighters: level('jf'),
    filter: PLACE_FILTERS.find((id) => id === query('stop')) ?? 'any',
    picks: numbers(query('mids')),
  },
);

const urlState = [mode, coloringID, selected, panel, pathKind, from, to, via, avoid, routeMode];
const jumpState = [
  jump.shipID,
  jump.calibration,
  jump.conservation,
  jump.freighters,
  jump.filter,
  jump.picks,
];
watch([...urlState, ...jumpState, period, playersOnly, variantQuery, entityRef, entityDays], () => {
  const next: Record<string, string> = {};
  const put = (key: string, value: unknown) => {
    if (value !== undefined && value !== null && value !== '') next[key] = String(value);
  };
  put('view', mode.value === '3d' ? '3d' : undefined);
  put('color', coloringID.value === 'security' ? undefined : coloringID.value);
  put('system', selected.value);
  put('tab', panel.value);
  put('path', pathKind.value === 'jump' && panel.value !== 'jump' ? 'jump' : undefined);
  put('from', from.value);
  put('to', to.value);
  put('via', via.value.join(','));
  put('avoid', avoid.value.join(','));
  put('mode', routeMode.value === 'shortest' ? undefined : routeMode.value);
  const ship = jump.shipID.value;
  put('ship', ship);
  put('jdc', ship ? jump.calibration.value : undefined);
  put('jfc', ship && jump.conservation.value !== 5 ? jump.conservation.value : undefined);
  put('jf', ship && jump.freighters.value !== 5 ? jump.freighters.value : undefined);
  put('stop', jump.filter.value === 'any' ? undefined : jump.filter.value);
  put('mids', jump.isPicked.value ? jump.picks.value.join(',') : undefined);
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
});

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

const stops = computed(() =>
  [from.value, ...via.value, to.value].filter((id): id is number => !!id),
);
const routePlan = (start: number, end: number) => ({
  from: start,
  to: end,
  via: via.value,
  avoid: avoid.value,
  mode: routeMode.value,
});
/** 从别的工具打开时，把路线带回那个页面 */
const user = { use: query('use'), key: query('key') };
const canHandBack = computed(
  () => !!user.key && router.hasRoute(user.use) && !!from.value && !!to.value,
);
const handBack = (kind: 'route' | 'jump') => {
  if (!from.value || !to.value) return;
  const plan = routePlan(from.value, to.value);
  const offer = {
    ...plan,
    via: kind === 'jump' ? jump.handBackVia() : plan.via,
    tab: kind,
    ship: jump.shipID.value ?? undefined,
  };
  router.push({ name: user.use, query: { ...routeQuery(offer), key: user.key } });
};
const route = computed(() => {
  if (!graph.value || !universe.value || !from.value || !to.value) return undefined;
  return gateRouteOf(systems.value, graph.value, routePlan(from.value, to.value));
});
const routeSystems = computed(() =>
  (route.value?.systems ?? []).flatMap((id) => systems.value.get(id) ?? []),
);
/** 图上画的那条路线 */
const path = computed(
  () => (pathKind.value === 'jump' ? jump.route.value : route.value)?.systems ?? [],
);
const pathJumps = computed(() => Math.max(0, path.value.length - 1));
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

const paint = () => {
  const current = coloringData.value;
  map?.setColors((id) => coloring.value.color(systems.value.get(id)!, current));
  highlight();
};

const highlight = () => {
  if (!map) return;
  const entries: { id: number; color: string }[] = [];
  entries.push(...jump.inRange.value.map((r) => ({ id: r.system.id, color: '#2f9fb5' })));
  entries.push(...Object.keys(marks.value).map((id) => ({ id: Number(id), color: '#ffd54a' })));
  entries.push(...avoid.value.map((id) => ({ id, color: '#ff4d4f' })));
  // 换一站时标出能换的星系
  entries.push(
    ...(panel.value === 'jump' ? jump.matching.value : []).map((r) => ({
      id: r.system.id,
      color: '#7ae582',
    })),
  );
  entries.push(...stops.value.map((id) => ({ id, color: '#35e0ff' })));
  if (selected.value) entries.push({ id: selected.value, color: '#ffffff' });
  map.setRings(entries);
  const jumping = pathKind.value === 'jump';
  map.setRoute(path.value, jumping ? '#ff9f43' : '#35e0ff');
  map.setSphere(jumping && jump.range.value ? from.value : undefined, jump.range.value ?? 0);
  // 跳跃路线的每一站都要停，都写名称
  map.setPinned([
    ...(selected.value ? [selected.value] : []),
    ...stops.value,
    ...(jumping ? path.value : []),
  ]);
};

// ---------- 名称 ----------
const labelSettings = reactive(loadLabelSettings());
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
  paint();
};

const select = (id: number, focus = false) => {
  selected.value = id;
  if (focus) map?.focus(id);
};

/** 已经开着跳跃计划时留在那里，否则打开路线 */
const openPlanner = () => {
  if (panel.value !== 'jump') panel.value = pathKind.value;
};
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
watch(mode, () => {
  // 换 2D / 3D 时选中的星系留在画面中间，远近不变
  const zoom = map?.zoom;
  rebuild();
  if (selected.value) map?.focus(selected.value, zoom);
});
watch(pathKind, (kind) => kind === 'jump' && void ensureSources(['kills']), { immediate: true });
watch(coloring, async (next) => {
  if (next.id === 'entity' && entityRef.value && entityState.value === 'idle') void loadEntity();
  await loadNeeded(next.needs);
  paint();
});
watch(
  [panel, selected, stops, avoid, marks, path, pathKind, jump.inRange, jump.matching, jump.range],
  highlight,
);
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

onMounted(async () => {
  try {
    map = new StarMap(container.value!, overlay.value!, {
      onPick: (id) => select(id),
      onMenu: openMenu,
      onPress: () => menu.value?.close(),
      // 窄屏上面板在图的下面，不挡图
      covered: () => {
        const el = toolPanel.value;
        return el && getComputedStyle(el).position === 'absolute' ? el.offsetLeft + el.offsetWidth : 0;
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
  await loadNeeded(coloring.value.needs);
  paint();
  loadDetail();
  if (selected.value) map?.focus(selected.value);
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
  color: #f0d9a0;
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
