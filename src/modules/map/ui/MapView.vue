<template>
  <MapShell
    v-model:panel="panel"
    v-model:open="sideOpen"
    :title="$t('map.title')"
    :kicker="$t('map.kicker')"
    :fine="$t('map.finePrint')"
    :name="inside ? insideName : undefined"
    :tabs="panels.map((id) => ({ id, label: panelLabel(id) }))"
    :note="note"
    :full="full"
  >
    <template #canvas>
      <!-- 过渡时星图会放大，不能盖到右侧面板上 -->
      <div class="canvas">
        <div
          ref="container"
          class="canvas"
          :class="{ away: !shows.star }"
          :inert="crossing.busy.value || layer !== 'star'"
          role="application"
          tabindex="0"
          :aria-label="$t('map.title')"
          data-test="star-layer"
        >
          <div ref="overlay" class="overlay" />
        </div>
      </div>
      <div
        ref="localBox"
        class="canvas"
        :class="{ away: !shows.local }"
        :inert="(crossing.busy.value && !crossing.travelling.value) || layer !== 'local'"
        role="application"
        tabindex="0"
        :aria-label="$t('map.local.title')"
        data-test="local-layer"
      />
      <BodyStack
        v-if="stack"
        :stack="stack"
        :reference="referenceBody"
        :selected="bodyID"
        @select="local.pickRow"
        @menu="local.openMenu"
        @pointerenter="local.keepStack"
        @pointerleave="local.leaveStack"
      />
      <CrossHint :text="crossText" :share="hint?.share ?? 0" @go="crossing.accept" />
      <MapMenu ref="menu" />
      <FloatingNotice v-if="sentNote" @close="sentNote = ''">
        <p>{{ sentNote }}</p>
      </FloatingNotice>
    </template>
    <template #notices>
      <template v-if="inside">
        <p v-if="localState === 'failed'" role="alert">
          {{ $t('map.local.failed') }}
          <n-button size="tiny" @click="local.retry">{{ $t('map.retry') }}</n-button>
        </p>
        <p v-else-if="localState === 'missing'" role="alert">{{ $t('map.local.missing') }}</p>
        <p v-else-if="localData?.failed && !localData.loading" role="alert">
          {{ $t('map.local.incomplete', { count: localData.failed }) }}
          <n-button size="tiny" @click="local.retry">{{ $t('map.retry') }}</n-button>
        </p>
        <MapLoading
          :bodies="!!localData?.loading || localState === 'loading'"
          :models="localModels"
        />
      </template>
      <p v-else-if="failed" role="alert">{{ $t('map.failed') }}</p>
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
        {{
          coloringID === 'militiaShips'
            ? $t('map.sourceFailed', { names: $t('map.variant.militiaShips.' + variant) })
            : $t('map.heat.unavailable')
        }}
      </p>
      <p v-else-if="extraPartialSince">
        {{
          $t('map.heat.partial', {
            since: new Date(extraPartialSince * 1000).toLocaleString(),
          })
        }}
      </p>
      <p v-if="coloringID === 'npcDay' && npcPartial" data-test="npc-partial">
        {{
          $t('map.history.npc', {
            hours: npcPartial.hours,
            since: new Date(npcPartial.from * 1000).toLocaleString(),
          })
        }}
      </p>
      <p
        v-if="(coloringID === 'sovChanges' || coloringID === 'sovLoss') && sovSince"
        data-test="sov-since"
      >
        {{ $t('map.history.sov', { since: new Date(sovSince * 1000).toLocaleString() }) }}
      </p>
      <p v-if="failedSources.length" role="alert" data-test="source-failed">
        {{ $t('map.sourceFailed', { names: failedSourceNames }) }}
        <n-button size="tiny" @click="ensureSources(failedSources)">{{ $t('map.retry') }}</n-button>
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
          <i18n-t keypath="map.entity.shown" scope="global">
            <template #name>
              <EntityLink
                v-if="entityRef"
                :kind="entityRef.kind"
                :id="entityRef.id"
                :name="entityName"
              />
            </template>
            <template #count>{{ entity.systems.size }}</template>
          </i18n-t>
          <template v-if="entity.incomplete">{{ $t('map.entity.incomplete') }}</template>
        </p>
      </template>
    </template>
    <template v-if="universe" #top>
      <MapHeader
        v-if="!inside || systems.has(inside)"
        :universe="universe"
        :system="systems.get(inside ?? selected ?? 0)"
        :chosen="chosen"
        :sovereignty="sourceValues.sovereignty"
        :up="inside ? starMapOf(inside, systems.get(inside)?.flat) : undefined"
        @area="openArea"
        @destination="setDestination"
        @waypoint="appendStop"
      />
      <MapSearch
        v-model:open="searchOpen"
        :systems="systems"
        :landmarks="landmarks"
        @system="goTo"
        @landmark="(id) => openLandmark(id, true)"
      />
    </template>
    <template #corner>
      <MapLegend
        v-if="universe"
        :entries="legend ?? []"
        :scale="typeof coloring.legend === 'function' && !coloring.list"
        :camps="campLegend"
        :notes="mergeNotes"
      />
      <template v-if="inside">
        <BodyOptions
          v-if="optionsOpen"
          v-model:hidden="hiddenKinds"
          v-model:labels="bodyLabels"
          v-model:agent-notes="agentNotes"
          v-model:line-colors="lineColors"
          v-model:other-systems="otherSystems"
          :quality="packed ? mapQuality : undefined"
          @update:quality="(next) => next && (mapQuality = next)"
          :still="lessMotion"
          :kinds="bodyKinds"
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
      <LayoutPanel
        v-if="universe && !inside && moreOpen"
        :level="groupLevel"
        v-model:bridges="bridges.settings.show"
        :names="labelSettings"
        v-model:split-null="splitNull"
        :chosen="chosen.length > 0"
        :security="coloring.id === 'security'"
      />
      <MapLayoutBar
        v-if="universe && !inside"
        v-model:level="groupLevel"
        v-model:open="layoutOpen"
        v-model:more="moreOpen"
      />
    </template>
    <template #bottom>
      <MapModeBar
        v-if="universe"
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
            <n-button size="small" :loading="entityState === 'loading'" @click="searchEntity">{{
              $t('map.entity.search')
            }}</n-button>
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
        v-if="universe || inside"
        v-model:mode="chosenMode"
        v-model:full="full"
        :turn="turn"
        :here-label="inside ? $t('map.local.here') : undefined"
        :selected-label="inside ? $t('map.local.zoomSelected') : undefined"
        @go="goHere"
        @recenter="inside ? local.recenter() : recenter()"
        @north="inside ? local.north() : map?.faceNorth()"
        @top="inside ? local.top() : map?.lookDown()"
      />
    </template>
    <template v-if="panel === 'selected' && inside" #default>
      <BodyPanel
        v-if="selectedBody"
        :body="selectedBody"
        :bodies="bodiesByID"
        :reference="referenceBody"
        :is-reference="bodyID === referenceID"
        :system-id="inside"
        :lang="lang"
        :show="local.show.value"
        @press="local.press"
        @select="(id) => local.select(id, true)"
        @reference="(id) => (referenceID = id)"
      />
    </template>
    <template v-else-if="panel === 'list' && inside" #default>
      <SpaceAgents :system-id="inside" />
      <BodyList
        v-model:opened="openedPlanets"
        :bodies="listedBodies"
        :reference="referenceBody"
        :selected="bodyID"
        @select="(id) => local.select(id, true)"
      />
      <p class="muted">{{ $t('map.local.notShown') }}</p>
      <p class="muted">{{ $t(mode === '2d' ? 'map.local.hint2d' : 'map.local.hint3d') }}</p>
      <p class="muted">{{ $t('map.cross.hintLocal') }}</p>
    </template>
    <template v-else-if="universe && graph" #default>
      <template v-if="panel === 'system'">
        <p v-if="inside && !systems.has(inside)" class="muted">{{ $t('map.local.noInfo') }}</p>
        <LandmarkPanel v-else-if="landmark" :landmark="landmark" :flat="mode === '2d'" />
        <AreaPanel
          v-else-if="area"
          :area="area"
          :universe="universe"
          :lang="lang"
          @area="openArea"
          @select="look"
        />
        <SystemPanel
          v-else-if="selected"
          ref="detail"
          :universe="universe"
          :graph="graph"
          :system-id="selected"
          :lang="lang"
          :in-system-map="!!inside"
          :away="!!inside && selected !== inside"
          :mode="inside ? undefined : detailMode"
          :sovereignty="sourceValues.sovereignty"
          :kills="sourceValues.kills"
          :period="inside ? 24 : (extraHours[0] ?? period)"
          :heat="inside ? dayHeat : extraHours[0] ? extraHeat[extraHours[0]] : heat"
          :jumps="sourceValues.jumps"
          :sources="sourceValues"
          :insurgency="insurgency.systems.value"
          :insurgency-age="insurgency.age.value"
          :entity="coloringID === 'entity' ? entity?.systems : undefined"
          :mine="mineTotals"
          :mark="marks[selected]"
          @select="look"
          @enter="(id) => enter(id)"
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
          <p>{{ $t('map.cross.hintStar') }}</p>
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
            @select="goTo"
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
        @select="goTo"
      />
      <NavPanel
        v-else-if="panel === 'route' && nav.active.value"
        :nav="nav"
        :universe="universe"
        :camps="gateCamps"
        :bubbles="bubbleSystems"
        :lang="lang"
        @select="goTo"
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
        @select="goTo"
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
            @select="goTo"
          />
        </template>
      </RoutePanel>
      <BridgePanel
        v-else-if="panel === 'bridges'"
        :state="bridges"
        :universe="universe"
        @select="goTo"
      />
      <MinePanel
        v-else-if="panel === 'mine'"
        :holdings="holdings"
        :variant="mineKind"
        :universe="universe"
        @select="goTo"
      />
      <template v-else>
        <p v-if="!markList.length" class="muted">{{ $t('map.marks.empty') }}</p>
        <ul v-else class="marks">
          <li v-for="row in markList" :key="row.system.id">
            <button type="button" @click="goTo(row.system.id)">
              {{ row.system.name }}
            </button>
            <span class="muted">{{ row.note }}</span>
            <n-button size="tiny" @click="setMark(row.system.id, undefined)">{{
              $t('map.marks.remove')
            }}</n-button>
          </li>
        </ul>
      </template>
    </template>
  </MapShell>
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
import EntityLink from '@/shared/entity/EntityLink.vue';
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
import { FULL_DAY, recordedSince } from '../domain/history';
import { loadMode, saveMode, type SavedMode } from '../domain/savedMode';
import { type SourceKey, SOURCES } from '../domain/sources';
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
import { frontsOf } from '../domain/frontlines';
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
import { skyStars } from '../domain/sky';
import { nodeAt, nodesOf } from '../domain/navigation';
import { BRIDGE_COLOR, BRIDGE_RANGE, type Link } from '../domain/bridges';
import type { HopKind, RouteLine } from '../domain/gateLines';
import { loadMarks, saveMarks, type SystemMark } from '../domain/marks';
import { modeOf, type ModeGroupID } from '../domain/modes';
import type { RouteMode } from '@/shared/route/routing';
import { gateKey, NOTHING_TO_AVOID } from '@/shared/route/routeAvoid';
import { kindsText, parseKinds, type LegKind } from '@/shared/route/legKinds';
import { parsePicks, picksText, type RouteLeg } from '@/shared/route/mixedRoute';
import { routeQuery } from '@/shared/route/routePlan';
import type { MapMode, MapSystem } from '@/shared/route/types';
import { loadUniverse, STATION_SERVICES, type Universe } from '@/shared/route/universe';
import { CAMP_COLOR, CAMP_HEATS, CAMP_KINDS, CAMP_RANGES, campsOnPath } from '../domain/camps';
import type { MapArea } from './AreaLink.vue';
import AreaPanel from './AreaPanel.vue';
import BridgePanel from './BridgePanel.vue';
import CampPanel from './CampPanel.vue';
import CampRoute from './CampRoute.vue';
import LandmarkPanel from './LandmarkPanel.vue';
import LayoutPanel from './LayoutPanel.vue';
import NavPanel from './NavPanel.vue';
import RoutePanel from './RoutePanel.vue';
import RouteStops from './RouteStops.vue';
import type { ClickKeys } from '@/shared/orbit/pointer';
import { gateBoards } from '../domain/gateBoards';
import { gateView } from './gateView';
import { lineColors } from './lineColors';
import { otherSystems } from './otherSystems';
import { mapQuality } from './mapQuality';
import { DASH, StarMap, type LabelLevels, type LinkKind, type MapPoint } from './starMap';
import { starMapOf } from './starMapLink';
import { SpaceAgents } from '@/modules/agents';
import { hasMapPack } from '@/modules/items';
import { agentNotes } from './agentNotes';
import BodyList from './BodyList.vue';
import BodyOptions from './BodyOptions.vue';
import BodyPanel from './BodyPanel.vue';
import BodyStack from './BodyStack.vue';
import CrossHint from '@/shared/hud/CrossHint.vue';
import HudButton from './HudButton.vue';
import MapHeader from './MapHeader.vue';
import MapLoading from './MapLoading.vue';
import MapLayoutBar from './MapLayoutBar.vue';
import MapLegend from './MapLegend.vue';
import MapModeBar from './MapModeBar.vue';
import MapViewBar from './MapViewBar.vue';
import MapSearch from './MapSearch.vue';
import MapShell from '@/shared/hud/MapShell.vue';
import MapMenu, { type MapMenuItem } from './MapMenu.vue';
import SharedPreview from './SharedPreview.vue';
import SystemPanel from './SystemPanel.vue';
import MinePanel from './MinePanel.vue';
import { useBridges } from './useBridges';
import { useCrossing } from './useCrossing';
import { useFullView } from '@/shared/hud/useFullView';
import { useGateCamps } from './useGateCamps';
import { mapSecurityColor, splitNull } from './splitNull';
import { displaySecurity } from '@/shared/route/security';
import { useSendWaypoints } from '@/shared/waypoint/useSendWaypoints';
import FloatingNotice from '@/shared/ui/FloatingNotice.vue';
import { useInsurgency } from './useInsurgency';
import { useLocalMap } from './useLocalMap';
import { useMapAddress, type MapTarget } from './useMapAddress';
import { useHeatOptions } from './useHeatOptions';
import { useHoldings } from './useHoldings';
import { useNavigation } from './useNavigation';
import { useRoutePlan } from './useRoutePlan';
import { useSources } from './useSources';

const i18n = useI18n();
const router = useRouter();
const current = useRoute();
const langStore = useLanguageStore();
/** 官方名称用的语言；数字、说明文字用 uiLang */
const lang = computed(() => langStore.getNameLang());
const uiLang = computed(() => langStore.getShortLocale() ?? 'en');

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
/** 近 24 小时的 NPC 被毁数还缺几个小时时，已有的部分 */
const npcPartial = computed(() => {
  const day = sourceValues.value.npcDay;
  return day && day.hours < FULL_DAY ? day : undefined;
});
/** 主权变更的记录还不满保留的天数时，从什么时候开始 */
const sovSince = computed(() => {
  const history = sourceValues.value.sovChanges;
  return history && recordedSince(history.from, Date.now() / 1000);
});
const heat = shallowRef<Heat>();
const heatFailed = ref(false);
const marks = ref(loadMarks());

const parseEntity = (value: string): EntityRef | undefined => {
  const [kind, id] = value.split(':');
  return (kind === 'character' || kind === 'corporation' || kind === 'alliance') && Number(id) > 0
    ? { kind, id: Number(id) }
    : undefined;
};

const opening = current.query;
const query = (key: string) => {
  const value = opening[key];
  return typeof value === 'string' ? value : '';
};
const numbers = (value: string) =>
  value
    .split(',')
    .map(Number)
    .filter((n) => n > 0);

// 选择写进地址栏：授权跳转回来、分享链接时都还在
/** 进出星系时不变 */
const VIEW_KEY = 'map.view';
const mode = ref<MapMode>(
  (['2d', '3d'] as const).find((view) => view === query('view')) ??
    (localStorage.getItem(VIEW_KEY) === '3d' ? '3d' : '2d'),
);
/** 用户点按钮换的才记在本机 */
const chosenMode = computed({
  get: () => mode.value,
  set: (value: MapMode) => {
    mode.value = value;
    try {
      localStorage.setItem(VIEW_KEY, value);
    } catch {
      // 存不下时下次从 2D 开始
    }
  },
});
/** 在哪个星系里面；没有时是星图。在里面时 selected 就是它 */
const inside = ref<number | undefined>(Number(current.params.inside) || undefined);
/** 图上每个点是一个星系，还是整个星座、星域 */
const groupLevel = ref<GroupLevel>(GROUP_LEVELS.find((id) => id === query('group')) ?? 'system');
const holdings = useHoldings();
/** 链接里写了功能时照链接的，否则用上次选的 */
const lastMode =
  query('color') || query('tab') === 'camps'
    ? {}
    : loadMode((kind) => !!holdings.authorized(kind as HoldingKind).length);
const modeQuery = (key: keyof SavedMode) => query(key) || (lastMode[key] ?? '');
const coloringID = ref(
  COLORINGS.some((c) => c.id === modeQuery('color'))
    ? modeQuery('color')
    : // 旧链接里堵门是单独的面板
      query('tab') === 'camps'
      ? 'camps'
      : 'security',
);
const selected = ref<number | undefined>(inside.value ?? (Number(query('system')) || undefined));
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
const PANELS = ['system', 'selected', 'list', 'route', 'bridges', 'mine', 'marks'] as const;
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
    : (PANELS.find((id) => id === query('tab')) ?? 'system'),
);
/** 手机上面板在图下面，平时只留标签 */
const narrow = window.matchMedia?.('(max-width: 900px)').matches;
const sideOpen = ref(!narrow || !['system', 'selected', 'list'].includes(panel.value));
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
const period = ref<KillPeriod>(KILL_PERIODS.find((h) => String(h) === modeQuery('period')) ?? 1);
const playersOnly = ref(modeQuery('players') === '1');
const variantQuery = ref(modeQuery('variant'));

// 角色、军团或联盟的击杀热度：只有选中着色“实体”时才取
const entityRef = shallowRef<EntityRef | undefined>(parseEntity(modeQuery('entity')));
const entityDays = ref<EntityWindow>(
  ENTITY_WINDOWS.find((d) => String(d) === modeQuery('edays')) ?? 30,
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
          warp: shared.warp ?? null,
          fast: false,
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
          warp: Number(query('warp')) > 0 ? Number(query('warp')) : null,
          fast: query('by') === 'time',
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
const panelLabel = (id: PanelID) => {
  if (id === 'selected' || id === 'list') return i18n.t(`map.local.tabs.${id}`);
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
    warp: plan.warp.value ?? undefined,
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
  plan.warp,
  plan.fast,
  plan.holds,
  plan.filter,
  plan.kinds,
  plan.legs,
];
/** 按现在的样子，地址里该写什么 */
const queryNow = () => {
  // 还没导入时，地址栏留着分享链接
  if (preview.value) return opening;
  const next: Record<string, string> = {};
  const put = (key: string, value: unknown) => {
    if (value !== undefined && value !== null && value !== '') next[key] = String(value);
  };
  put('view', mode.value);
  put('group', groupLevel.value === 'system' ? undefined : groupLevel.value);
  if (inside.value) {
    put('select', local.selected.value);
    put('ref', local.reference.value);
  } else put('system', selected.value);
  put('landmark', landmarkID.value);
  if (area.value) put(area.value.kind, area.value.id);
  // 有选中的实体时，打开链接就看它
  put('tab', ['system', 'selected'].includes(panel.value) ? undefined : panel.value);
  put('legs', kindsText(plan.kinds.value));
  put('from', from.value);
  put('to', to.value);
  put('via', via.value.join(','));
  put('avoid', avoid.value.join(','));
  put('mode', routeMode.value === 'shortest' ? undefined : routeMode.value);
  const ship = plan.shipID.value;
  put('ship', ship);
  put('by', plan.fast.value ? 'time' : undefined);
  const timed = ship || plan.fast.value;
  put('align', timed ? plan.align.value : undefined);
  put('warp', timed ? plan.warp.value : undefined);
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
  Object.assign(next, modeNow());
  put('use', user.use);
  put('key', user.key);
  return next;
};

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

/** 现在的功能和它自己的选项，写进地址栏，也存到本机 */
const modeNow = (): SavedMode => {
  const shown = entityRef.value;
  return {
    color: coloringID.value,
    ...(coloring.value.variants ? { variant: variant.value } : {}),
    ...(period.value === 1 ? {} : { period: String(period.value) }),
    ...(playersOnly.value ? { players: '1' } : {}),
    ...(coloringID.value === 'entity' && shown
      ? { entity: `${shown.kind}:${shown.id}`, edays: String(entityDays.value) }
      : {}),
  };
};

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
const mineKind = computed(() =>
  coloring.value.id === 'mine' ? (variant.value as HoldingKind) : undefined,
);
// 只有改了选择才存：从链接打开的、退回安全等级的都不覆盖
watch([coloringID, variantQuery, period, playersOnly, entityRef, entityDays], () =>
  saveMode(modeNow()),
);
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
  if (coloring.value.id === 'services') {
    const column = STATION_SERVICES.findIndex((service) => service === variant.value);
    const services = universe.value?.services;
    return services && merged(new Map([...services].map(([id, row]) => [id, row[column] ?? 0])));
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
  if (coloring.value.id === 'militiaShips') {
    const systems = extraHeat.value[variant.value === '24' ? 24 : 1]?.systems;
    return systems && merged(new Map([...systems].map(([id, s]) => [id, s.militiaKills ?? 0])));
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
    return merged(
      new Map([...totals].map(([id, row]) => [id, row.total])),
      variant.value === 'standings' ? 'average' : 'sum',
    );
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
    partial:
      (!!mineKind.value && !holdings.ready(mineKind.value)) ||
      !!extraPartialSince.value ||
      (coloring.value.id === 'npcDay' && !!npcPartial.value),
    factions:
      coloring.value.id === 'factions'
        ? factionNames.value
        : coloring.value.id === 'insurgencies'
          ? pirateNames.value
          : undefined,
    insurgency: insurgency.systems.value,
    fronts: coloring.value.id === 'fronts' ? fronts.value : undefined,
    splitNull: splitNull.value,
    camps: coloring.value.id === 'camps' ? campColors.value : undefined,
    values,
    scale: values
      ? killScale(ranked(values), positive.length ? Math.min(...positive) : 1)
      : killScale(kills && coloring.value.id === 'kills' ? ranked(kills) : []),
  };
});
const fronts = computed(() => {
  const war = sourceValues.value.factionWarfare;
  return war && graph.value && universe.value && frontsOf(war, graph.value, universe.value.systems);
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
const optionsOpen = ref(false);
/** 有打包好的模型才有画质可选；打开选项时再看一次系统设置 */
const packed = ref(false);
const lessMotion = ref(false);
watch(optionsOpen, async (open) => {
  if (!open) return;
  lessMotion.value = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  packed.value = await hasMapPack().catch(() => false);
});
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
  saveMode(modeNow());
  // 没有可画的内容时，打开能登录授权或填写的面板
  if (id === 'mine' && !holdings.authorized(kind as HoldingKind).length) show('mine');
  if (id === 'avoid' && !avoid.value.length) show('route');
};
watch(layoutOpen, (open) => open || (moreOpen.value = false));
const searchOpen = ref(false);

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
const localBox = ref<HTMLElement>();

/** 3D 用真实坐标（游戏的星图里 +Y 朝下，和系内坐标相反），2D 用星图布局 */
const pointOf = (system: MapSystem): MapPoint | undefined => {
  if (mode.value === '3d') {
    const [x, y, z] = system.position;
    return { id: system.id, x, y: -y, z: -z };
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
const hopKind = (kind: LegKind, a: number, b: number): HopKind =>
  kind === 'gate' && !graph.value?.get(a)?.includes(b) ? 'bridge' : kind;
const hopColor = (kind: LegKind, a: number, b: number) =>
  hopKind(kind, a, b) === 'bridge' ? BRIDGE_COLOR.open : LEG_COLOR[kind];
const PASSED_COLOR = '#3d4a5c';
const HERE_COLOR = '#5dff8f';

/** 图上画的路线，星图和星系里面共用 */
const routeLine = computed<RouteLine>(() => {
  const going = navPath.value;
  const nodes = going ? nodesOf(going.steps) : plan.path.value.systems;
  const legs = going ? going.steps.map(({ kind }) => kind) : plan.path.value.kinds;
  const kinds = legs.map((kind, i) => hopKind(kind, nodes[i]!, nodes[i + 1]!));
  const colors = legs.map((kind, i) => {
    if (going && i < going.at) return PASSED_COLOR;
    if (going && i > going.at) return LATER_COLOR[kind];
    return hopColor(kind, nodes[i]!, nodes[i + 1]!);
  });
  return { nodes, kinds, colors, next: going?.at };
});

const shownBridges = computed(() => {
  const layer = bridges.settings.show;
  return bridges.settings.rows
    .filter(({ access }) => layer === 'all' || (layer === 'access' && access))
    .map(({ a, b, access }) => ({
      a,
      b,
      color: access ? BRIDGE_COLOR.open : BRIDGE_COLOR.closed,
    }));
});
const paintBridges = () =>
  map?.setBridges(
    shownBridges.value.map(({ a, b, color }) => ({
      from: drawn.value.nodeOf(a),
      to: drawn.value.nodeOf(b),
      color,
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
          color: CAMP_COLOR[camp.kinds[0]!],
          diamond: camp.kinds[0] === 'fleet',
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
    [...spots.values()].map(({ from, to, color, glow, diamond }) => ({
      from,
      to,
      color,
      glow,
      diamond,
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
  const detail = discDetail(system, coloring.value, coloringData.value, uiLang.value);
  return i18n.t('map.discNote', {
    name: i18n.t(modeOf(coloring.value.id, variant.value).item.label),
    value:
      typeof detail === 'object'
        ? detail.params
          ? i18n.t(detail.key, detail.params)
          : i18n.t(detail.key)
        : (detail ?? '—'),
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
  // 继续放大会进去的
  const next = hint.value?.system;
  if (next && next !== selected.value) entries.push({ id: next, color: '#ffffff' });
  map.setRings(entries.map((entry) => ({ ...entry, id: drawn.value.nodeOf(entry.id) })));
  const route = routeLine.value;
  map.setRoute(route.nodes, route.colors, route.next);
  map.setSphere(plan.range.value ? plan.jumpFrom.value : undefined, plan.range.value ?? 0);
  // 跳跃落地的每一站都要停，都写名称
  map.setPinned([
    ...(selected.value ? [selected.value] : []),
    ...stops.value,
    ...plan.landings.value,
    ...(next ? [next] : []),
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
  const [names, texts] = [lang.value, uiLang.value];
  try {
    const all = await loadLandmarks(names, texts);
    if (names === lang.value && texts === uiLang.value) landmarks.value = all;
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
          ? { id, text: name, x, y: -y, z: -z }
          : { id, text: name, x: flat[0], y: flat[1], z: 0 },
      ),
  );
  map?.setPinnedLandmark(landmarkID.value);
};
const openLandmark = async (id: number, focus = false) => {
  leave();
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
  leave();
  selectArea(next);
  show('system');
  frameArea();
};
const neighbourRegions = computed(() =>
  graph.value ? regionNeighbours(systems.value, graph.value) : new Map<number, Set<number>>(),
);
const gatesOf = (id: number) => graph.value?.get(id)?.length ?? 0;
const labelSource = shallowRef<LabelLevels>();
/** 选中的星系、星座或星域：[星域, 星座] */
const chosen = computed<number[]>(() => {
  const system = systems.value.get(inside.value ?? selected.value ?? 0);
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

/** `reframe`：重新取景；换语言时只换名称，视角不动 */
const rebuild = (reframe: boolean) => {
  const world = universe.value;
  if (!map || !world || !graph.value) return;
  const points = places.value;
  if (reframe) {
    onMode = mode.value;
    map.setData(
      mode.value,
      points,
      points.filter((p) => p.id < FIRST_UNKNOWN_SPACE_ID),
    );
  }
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
/** 图上现在是哪种模式的位置 */
let onMode: MapMode | undefined;
const redraw = () => {
  // 在星系里面换了 2D、3D：回来时再按新的模式重画
  if (onMode !== mode.value) return;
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

// ---------- 星系里面 ----------
/** 进到一个星系里面，可以选中其中一个实体 */
const enter = (id: number, body?: number, from?: number) => {
  local.prepare(body, from);
  select(id);
  inside.value = id;
};
/** 虫洞在二维布局里没有位置，要看它就换成 3D；不记在本机 */
const needDepth = (id: number) => {
  const system = systems.value.get(id);
  if (system && !system.flat) mode.value = '3d';
};
/** 回到星图，选中的星系不变 */
const leave = () => {
  if (!inside.value) return;
  needDepth(inside.value);
  inside.value = undefined;
  local.prepare();
};
/** 去看一个星系：在星图里移过去，在星系里面时换到那个里面；就是现在这个时重置视角 */
const goTo = (id: number) => {
  if (!inside.value) select(id, true);
  else if (id === inside.value) local.reset();
  else enter(id);
};
/** 看一个星系的信息，不去那里：在星系里面时画面不动，右侧换成它的 */
const look = (id: number) => {
  if (!inside.value) return goTo(id);
  select(id);
  panel.value = 'system';
};
/** 选中的换回现在所在的星系 */
const backHere = () => inside.value && selected.value !== inside.value && select(inside.value);
/** 角色所在的星系；在里面看、又停靠在空间站时选中它 */
const goHere = (id: number, station?: number) => {
  if (!inside.value || !station) goTo(id);
  else if (id === inside.value) local.select(station, true);
  else enter(id, station);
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
  if (menu.value?.close() || local.closeStack()) return true;
  const open = [searchOpen, modeOpen, moreOpen, optionsOpen].find((state) => state.value);
  if (open) open.value = false;
  return !!open;
});
const detail = ref<InstanceType<typeof SystemPanel>>();
/** 在星系里面给别的星系发路点：右侧没有它的详情，结果浮在页面底部 */
const { message: sentNote, sending: sendingAway, send: sendAway } = useSendWaypoints();
watch([sentNote, sendingAway], ([text, busy], _, onCleanup) => {
  if (!text || busy) return;
  const timer = setTimeout(() => (sentNote.value = ''), 6000);
  onCleanup(() => clearTimeout(timer));
});
const sendWaypoint = async (id: number, append: boolean) => {
  if (inside.value && id !== inside.value) return sendAway({ targets: [id], append });
  // 结果和授权提示显示在右侧这个星系的详情里
  select(id);
  show('system');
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
      show('system');
    });
    add(t('map.menu.center'), () => map?.center(id));
    add(t('map.local.focus'), () => {
      selectGroup(id);
      frameArea();
    });
  } else if (id) {
    const known = id < FIRST_UNKNOWN_SPACE_ID;
    add(t('map.menu.detail'), () => {
      look(id);
      show('system');
    });
    if (inside.value) {
      add(t('map.local.enter', { name: nameOf(id) }), () => enter(id));
      add(t('map.local.showOnMap'), () => {
        leave();
        select(id);
      });
    } else {
      add(t('map.menu.center'), () => {
        select(id);
        map?.center(id);
      });
      add(t('map.local.focus'), () => select(id, true));
    }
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
      add(t('waypoint.setDestination'), () => void sendWaypoint(id, false));
      add(t('waypoint.appendOne'), () => void sendWaypoint(id, true));
    }
    add(t(marks.value[id] ? 'map.marks.remove' : 'map.marks.add'), () =>
      setMark(id, marks.value[id] ? undefined : { note: '' }),
    );
    add(t('map.menu.copyName'), () => void copyText(nameOf(id)));
    items.push('line');
    add(t('map.detail.openSystemMap'), () => enter(id));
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
  if (id === 'militiaShips') return [variant.value === '24' ? 24 : 1];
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
        // 旧后端没有民兵的数，不能当成 0
        const [first] = value.systems.values();
        if (coloring.value.id === 'militiaShips' && first && first.militiaKills === undefined)
          throw new Error('backend too old');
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
  militia: ['factionWarfare', 'advantage'],
  conflict: ['incursions'],
  sovereignty: ['sovCampaigns', 'skyhooks'],
};
/** 在星系里面时各组全写 */
const LOCAL_SOURCES: SourceKey[] = [
  'kills',
  'jumps',
  'sovereignty',
  'incursions',
  'factionWarfare',
  'sovCampaigns',
  'industry',
];
/** 在星系里面时固定写近 24 小时；没有后端时取不到，写成没有数据 */
const dayHeat = shallowRef<Heat>();
const loadDetail = async () => {
  if (!selected.value) return;
  if (inside.value) {
    void ensureSources(LOCAL_SOURCES);
    dayHeat.value = await loadKillHeat(24).catch(() => undefined);
    return;
  }
  void ensureSources(['sovereignty', ...(DETAIL_SOURCES[modeGroup.value] ?? [])]);
  if (modeGroup.value === 'statistics') void loadHeat();
};

watch([universe, graph], () => rebuild(!map?.view));
// 链接里有不存在的星系
watch(universe, (world) => {
  if (!world || !preview.value) return;
  if (sharedSystems(shared!.draft).every((id) => world.systems.has(id))) return;
  sharedError.value = 'broken';
  dismissShared();
});
watch(mode, () => {
  // 在星系里面，包括正移到另一个星系的时候：系内地图自己转过去
  if (inside.value && layer.value === 'local') return;
  crossing.finish();
  if (inside.value) return;
  // 换 2D / 3D 时选中的星系或地标留在画面中间，远近不变
  const zoom = map?.zoom;
  map?.keepPlaces();
  rebuild(true);
  if (selected.value) map?.focus(selected.value, { zoom });
  else if (landmarkID.value) map?.focusLandmark(landmarkID.value, { zoom });
  else frameArea();
  map?.moveFromKept();
});
watch(drawn, () => drawn.value !== onMap && redraw());
watch(plan.hasJump, (on) => on && void ensureSources(['kills']), { immediate: true });
// 只有算过门时间才用得上真实距离
watch(
  [() => !!plan.shipID.value || plan.fast.value, plan.hasGate],
  async ([timed, gate]) => {
    if (timed && gate && !gateDistance.value) gateDistance.value = await loadGateDistance();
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
watch([selected, modeGroup, inside], loadDetail);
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
watch([lang, uiLang], fetchLandmarks);

// ---------- 进出和地址 ----------
/** 系内地图背景里的星系：固定按安全等级上色，不用等别的数据 */
const skyOf = computed(() =>
  skyStars(systems.value.values(), ({ security, regionID }) => ({
    security: displaySecurity(security).toFixed(1),
    color: mapSecurityColor(security),
    region: universe.value?.regions.get(regionID) ?? '',
  })),
);
const local = useLocalMap({
  inside,
  mode,
  lang,
  container: localBox,
  onSelect: () => {
    backHere();
    panel.value = 'selected';
  },
  onClear: () => backHere(),
  chosen: () => (selected.value === inside.value ? undefined : selected.value),
  onDetail: () => (sideOpen.value = true),
  enter,
  leave: (id) => {
    leave();
    select(id, true);
  },
  openMenu: (page, title, items) => void menu.value?.open(page, title, items),
  onPress: () => {
    menu.value?.close();
    modeOpen.value = false;
  },
  onTurn: (degrees) => inside.value && (turn.value = degrees),
  onEdge: (share) => crossing.pushed('local', share),
  gates: ({ system, bodies }) =>
    gateView({
      here: systems.value.get(system.solarSystemID),
      bodies,
      systems: systems.value,
      mode: mode.value,
      route: routeLine.value,
      bridges: shownBridges.value,
      camps: campMarks.value,
      colorOf: (one) => coloring.value.color(one, coloringData.value),
      dashOf: (a, b) => DASH[linkKind(a, b)],
      securityOf: ({ security }) => ({
        text: displaySecurity(security).toFixed(1),
        color: mapSecurityColor(security),
      }),
      nameOf: (kind, name) =>
        kind === 'gate'
          ? name
          : `${i18n.t(kind === 'bridge' ? 'map.bridge.title' : 'map.route.jump')} · ${name}`,
    }),
  boards: async ({ system, bodies }) => {
    const here = systems.value.get(system.solarSystemID);
    return here ? gateBoards(here, bodies, systems.value, SOURCES) : new Map();
  },
  sky: () => skyOf.value,
  onLink: (id, keys) => (keys.ctrl ? pick(id, keys) : look(id)),
  onEnter: (id) => enter(id),
  onLinkMenu: openMenu,
});
const {
  data: localData,
  state: localState,
  models: localModels,
  byID: bodiesByID,
  kinds: bodyKinds,
  selected: bodyID,
  reference: referenceID,
  selectedBody,
  referenceBody,
  hidden: hiddenKinds,
  labels: bodyLabels,
  opened: openedPlanets,
  listed: listedBodies,
  stack,
} = local;
const crossing = useCrossing({
  first: inside.value ? 'local' : 'star',
  star: { box: container, map: () => map, open: () => openStar() },
  local: local.crossing,
  cross: (system) => (system ? enter(system) : leave()),
});
const { hint, layer, shows } = crossing;
const crossText = computed(() => {
  if (!hint.value) return undefined;
  const { system } = hint.value;
  return system ? i18n.t('map.cross.enter', { name: nameOf(system) }) : i18n.t('map.cross.leave');
});
watch(() => hint.value?.system, highlight);

const number = (key: string) => Number(query(key)) || undefined;
if (inside.value) local.prepare(number('select'), number('ref'));
const insideName = computed(
  () => systems.value.get(inside.value ?? 0)?.name ?? local.systemName.value,
);
const note = computed(() => {
  if (inside.value) return undefined;
  return !universe.value && !failed.value ? i18n.t('map.loading') : undefined;
});

/** “实体”只在星系里面有，“选中”还要真的选中了一个 */
const panels = computed(() =>
  PANELS.filter((id) => {
    if (id === 'selected') return !!inside.value && !!selectedBody.value;
    return id !== 'list' || !!inside.value;
  }),
);
watch(
  () => selectedBody.value?.id,
  (id) => id && panel.value === 'system' && (panel.value = 'selected'),
);
watch([panels, panel], () => panels.value.includes(panel.value) || (panel.value = 'system'));

/** 点了链接、后退、前进：只换层级和选中的，着色、路线、2D / 3D 不变 */
const openAddress = (target: MapTarget) => {
  if (target.inside) {
    if (target.inside !== inside.value) enter(target.inside, target.select, target.ref);
    else {
      local.reference.value = target.ref;
      if (target.select && target.select !== local.selected.value)
        local.select(target.select, true);
      else local.selected.value = target.select;
    }
    return;
  }
  const crossed = !!inside.value;
  leave();
  if (target.empty) return;
  if (target.system) {
    needDepth(target.system);
    if (crossed || target.system !== selected.value) select(target.system, true);
  } else if (target.landmark) void openLandmark(target.landmark, true);
  else {
    const kind = (['constellation', 'region'] as const).find((key) => target[key]);
    if (kind) {
      selectArea({ kind, id: target[kind]! });
      frameArea();
    } else selected.value = landmarkID.value = area.value = undefined;
  }
};
const address = useMapAddress({
  now: () => ({ inside: inside.value, query: queryNow() }),
  open: openAddress,
});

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
    inside,
    () => local.selected.value,
    () => local.reference.value,
  ],
  () => address.write(),
);

/** 星图在第一次要看的时候才建；直接打开星系里面时先不建 */
const startStar = async () => {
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
      onTurn: (degrees) => inside.value || (turn.value = degrees),
      onEdge: (share) => crossing.pushed('star', share),
      onCentre: crossing.centred,
    });
  } catch {
    failed.value = true;
    return;
  }
  await loading;
  rebuild(!map.view);
  aim();
  void landmarksReady.then(() => landmarkID.value && aim());
  void loadNeeded(coloring.value.needs).then(paint);
  // 还在星系里面，只是先建好
  if (!shows.star) map.pause();
};
let starting: Promise<void> | undefined;
/** 建好星图；在星系里面换过 2D、3D 的按新的模式重画 */
const openStar = async () => {
  await (starting ??= startStar());
  if (!map) starting = undefined;
  else if (onMode !== mode.value) rebuild(true);
  return map;
};
/** 视角对准选中的 */
const aim = () => {
  if (area.value) frameArea();
  else if (selected.value) map?.focus(selected.value);
  else if (landmarkID.value) map?.focusLandmark(landmarkID.value);
};
watch(
  inside,
  async (next, before) => {
    const done = await crossing.go(next, before);
    // 回来时停在刚才的星系上；要看的是别的，再移过去
    if (done && !next && selected.value !== before) aim();
  },
  { flush: 'post' },
);

let loading: Promise<void> | undefined;
let landmarksReady: Promise<void> = Promise.resolve();
onMounted(() => {
  address.write();
  loading = load();
  landmarksReady = fetchLandmarks();
  void ensureExtraHeat();
  if (coloring.value.id === 'entity' && entityRef.value) void loadEntity();
  void loadDetail();
  if (inside.value) void loadNeeded(coloring.value.needs);
  else void openStar();
});
onBeforeUnmount(() => map?.dispose());
</script>

<style scoped>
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
.mode-part {
  margin-top: var(--s4);
  padding-top: var(--s3);
  border-top: 1px solid var(--line);
}
.canvas {
  touch-action: none;
  overscroll-behavior: none;
}
.overlay {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  touch-action: none;
}
.overlay :deep(.map-label) {
  position: absolute;
  left: 0;
  top: 0;
  white-space: nowrap;
  color: #c9d3e3;
  font: 11px/14px var(--font-ui);
  text-shadow:
    0 0 3px #000,
    0 0 3px #000;
}
.overlay :deep(button.map-label) {
  background: none;
  border: 0;
  padding: 0 4px;
  cursor: pointer;
  /* 指针事件交给下面的画布：手指落在标签上时 OrbitControls 仍能收到两根手指，
     标签点击由 StarMap 按坐标命中处理（键盘 Enter 仍走按钮自己的 click） */
  pointer-events: none;
}
.overlay :deep(.map-label-region) {
  font: 600 13px/18px var(--font-ui);
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #f0d9a0;
}
.overlay :deep(.map-label-landmark) {
  font: italic 12px/16px var(--font-ui);
  letter-spacing: 1px;
  color: #b9c2d0;
}
.overlay :deep(.map-label-constellation) {
  font: 12px/16px var(--font-ui);
  color: #8fb4d9;
}
.overlay :deep(.map-label-note) {
  font: 600 12px/16px var(--font-ui);
}
.overlay :deep(.map-label-strong) {
  color: #fff;
}
.overlay :deep(.map-label-framed) {
  outline: 1px solid rgb(143 180 217 / 0.45);
  outline-offset: -1px;
  background: rgb(11 15 22 / 0.5);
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
.away {
  visibility: hidden;
}
.muted {
  color: var(--muted);
}
</style>
