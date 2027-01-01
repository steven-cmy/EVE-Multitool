<template>
  <div class="plan">
    <slot name="stops" />
    <n-radio-group
      v-if="legs.length"
      :value="hasJump && hasGate ? null : hasJump ? 'jump' : 'gate'"
      size="small"
      name="map-leg-kind"
      :aria-label="$t('map.route.kindLabel')"
      data-test="route-kind"
      @update:value="setAll"
    >
      <n-radio-button value="gate">{{ $t('map.route.allGate') }}</n-radio-button>
      <n-radio-button value="jump">{{ $t('map.route.allJump') }}</n-radio-button>
    </n-radio-group>
    <n-radio-group
      v-if="hasGate || !legs.length"
      :value="fast"
      size="small"
      name="map-route-by"
      :aria-label="$t('map.route.byLabel')"
      data-test="route-by"
      @update:value="chooseBy"
    >
      <n-radio-button :value="false">{{ $t('map.route.shortest') }}</n-radio-button>
      <n-radio-button :value="true">{{ $t('map.route.fastest') }}</n-radio-button>
    </n-radio-group>
    <n-radio-group
      v-if="hasGate || ship || !legs.length"
      :value="mode"
      size="small"
      name="map-route-mode"
      :aria-label="$t('map.color.security')"
      @update:value="(value: RouteMode) => emit('mode', value)"
    >
      <n-radio-button value="shortest">{{ $t('map.route.anySecurity') }}</n-radio-button>
      <n-radio-button value="highsec">{{ $t('map.route.highsec') }}</n-radio-button>
      <n-radio-button value="avoid">{{ $t('map.route.avoidUnsafe') }}</n-radio-button>
    </n-radio-group>
    <p v-if="!legs.length" class="muted">{{ $t('map.plan.pick') }}</p>

    <template v-if="legs.length">
      <n-select
        v-model:value="shipID"
        size="small"
        filterable
        clearable
        :options="shipOptions"
        :filter="shipFilter"
        :loading="shipsLoading"
        :placeholder="$t(hasJump ? 'map.jump.ship' : 'map.route.shipForTime')"
        :aria-label="$t('map.jump.ship')"
        data-test="route-ship"
        @update:show="(show: boolean) => show && loadShips()"
      />
      <p v-if="shipFailed" role="alert">{{ $t('map.route.shipFailed') }}</p>
      <p v-if="fast && hasGate" class="muted small" data-test="fast-note">
        <template v-if="!shipID && routeFlight">{{
          $t('map.route.assumed', { align: routeFlight.align, warp: routeFlight.warp })
        }}</template>
        <template v-else>{{ $t('map.route.fastShort') }}</template><HelpHint
          :label="$t('help.about')"
          >{{ $t('map.route.fastNote') }}</HelpHint
        >
      </p>
      <details v-if="ship || hasJump || fast" class="settings" data-test="route-settings">
        <summary>{{ $t('map.route.settings') }}</summary>
        <label v-if="ship || fast" class="field">
          <span class="muted">{{ $t('map.route.align') }}</span>
          <n-input-number
            v-model:value="align"
            size="small"
            :min="0.1"
            :precision="2"
            :show-button="false"
            :placeholder="(defaultAlign ?? ASSUMED_FLIGHT.align).toFixed(2)"
            data-test="align"
          />
        </label>
        <label v-if="ship || fast" class="field">
          <span class="muted">{{ $t('map.route.warp') }}</span>
          <n-input-number
            v-model:value="warp"
            size="small"
            :min="0.1"
            :max="100"
            :precision="2"
            :show-button="false"
            :placeholder="(ship?.warp ?? ASSUMED_FLIGHT.warp).toFixed(2)"
            data-test="warp"
          />
        </label>
        <label v-if="ship || fast" class="field">
          <span class="muted">{{ $t('map.route.pass') }}</span>
          <n-input-number
            :value="pass"
            size="small"
            :min="0"
            :max="600"
            data-test="pass"
            @update:value="(value: number | null) => (pass = value ?? DEFAULT_PASS_SECONDS)"
          />
        </label>
        <label v-if="ship && hasGate" class="field">
          <span class="muted">{{ $t('map.route.speed') }}</span>
          <n-input-number
            v-model:value="speed"
            size="small"
            :min="1"
            :show-button="false"
            :placeholder="defaultSpeed?.toFixed(0)"
            data-test="speed"
          />
        </label>
        <template v-if="hasJump || ship?.jump">
          <label class="field">
            <span class="muted">{{ $t('map.jump.skill') }}</span>
            <n-input-number v-model:value="calibration" size="small" :min="0" :max="5" />
          </label>
          <label class="field">
            <span class="muted">{{ $t('map.jump.conservation') }}</span>
            <n-input-number v-model:value="conservation" size="small" :min="0" :max="5" />
          </label>
          <label v-if="isFreighter" class="field">
            <span class="muted">{{ $t('map.jump.freighters') }}</span>
            <n-input-number v-model:value="freighters" size="small" :min="0" :max="5" />
          </label>
          <label class="field">
            <span class="muted">{{ $t('map.route.startFatigue') }}</span>
            <n-input-number
              v-model:value="startFatigue"
              size="small"
              :min="0"
              :max="MAX_FATIGUE"
              placeholder="0"
              data-test="start-fatigue"
            />
          </label>
          <label class="field">
            <span class="muted">{{ $t('map.route.startCooldown') }}</span>
            <n-input-number
              v-model:value="startCooldown"
              size="small"
              :min="0"
              :max="MAX_COOLDOWN"
              placeholder="0"
              data-test="start-cooldown"
            />
          </label>
        </template>
      </details>
      <template v-if="hasJump || ship?.jump">
        <label class="field">
          <span class="muted">{{ $t('map.place.filter') }}</span>
          <n-select
            v-model:value="filter"
            size="small"
            :options="filterOptions"
            data-test="place-filter"
          />
        </label>
        <p v-if="range" class="muted">
          {{ $t('map.jump.range', { ly: range.toFixed(2) }) }}
          <template v-if="jumpFrom">{{
            $t('map.jump.inRange', { system: nameOf(jumpFrom), count: inRange.length })
          }}</template>
        </p>
      </template>

      <section v-if="ship?.jump" class="find" data-test="find-route">
        <h3>
          {{ $t('map.route.find')
          }}<HelpHint :label="$t('help.about')">{{ $t('map.route.findNote') }}</HelpHint>
        </h3>
        <n-radio-group v-model:value="limited" size="small" name="map-find">
          <n-radio-button :value="false">{{ $t('map.route.findAny') }}</n-radio-button>
          <n-radio-button :value="true">{{ $t('map.route.findLimited') }}</n-radio-button>
        </n-radio-group>
        <label v-if="limited" class="field">
          <span class="muted">{{ $t('map.route.maxFatigue') }}</span>
          <n-input-number
            v-model:value="maxFatigue"
            size="small"
            :min="0"
            :max="MAX_FATIGUE"
            placeholder="0"
            data-test="max-fatigue"
          />
        </label>
        <n-space size="small">
          <n-button
            size="small"
            type="primary"
            :loading="finding"
            data-test="find"
            @click="find(limited)"
            >{{ $t('map.route.findRun') }}</n-button
          >
          <n-button v-if="canUndoFind" size="small" data-test="undo-find" @click="undoFind">{{
            $t('map.route.findUndo')
          }}</n-button>
        </n-space>
        <p v-if="findText" role="alert" data-test="find-result">{{ findText }}</p>
      </section>

      <BusyArea :busy="busy || finding">
        <dl v-if="!failed" class="totals" data-test="route-totals">
          <template v-if="totals.gates">
            <dt>{{ $t('map.route.gate') }}</dt>
            <dd class="num">{{ $t('map.route.jumps', { count: totals.gates }) }}</dd>
          </template>
          <template v-if="bridgeCount">
            <dt class="part">{{ $t('map.bridge.title') }}</dt>
            <dd class="num" data-test="route-bridges">
              {{ $t('map.route.jumps', { count: bridgeCount }) }}
            </dd>
          </template>
          <template v-if="totals.hops">
            <dt>{{ $t('map.route.jump') }}</dt>
            <dd class="num">
              {{ $t('map.jump.hops', { count: totals.hops, ly: totals.lightYears.toFixed(2) }) }}
            </dd>
            <template v-if="ship?.jump">
              <dt><TypeLabel :type-id="ship.jump.fuelTypeID" :name="ship.fuelName" /></dt>
              <dd class="num" data-test="jump-fuel">{{ quantity(totals.fuel) }}</dd>
            </template>
          </template>
          <template v-if="routeFlight && time">
            <dt class="strong">{{ $t('map.route.total') }}</dt>
            <dd class="num strong" data-test="route-time">{{ duration(time.total) }}</dd>
            <template v-if="versusShortest?.seconds">
              <dt class="part">{{ $t('map.route.shortestRoute') }}</dt>
              <dd class="num" data-test="versus-shortest">
                {{ $t('map.route.jumps', { count: versusShortest.gates }) }} ·
                {{ duration(versusShortest.seconds) }}
              </dd>
            </template>
            <template v-if="autopilot && !bridgeCount">
              <dt>{{ $t('map.route.autopilot') }}</dt>
              <dd class="num" data-test="autopilot-time">{{ duration(autopilot.total) }}</dd>
            </template>
            <template v-if="hasJump">
              <template v-if="totals.gates">
                <dt class="part">{{ $t('map.route.gateTime') }}</dt>
                <dd class="num">{{ duration(time.gate) }}</dd>
              </template>
              <dt class="part">{{ $t('map.route.jumpTime') }}</dt>
              <dd class="num">{{ duration(time.jump) }}</dd>
              <dt class="part">{{ $t('map.jump.wait') }}</dt>
              <dd class="num">{{ duration(time.wait) }}</dd>
              <dt>{{ $t('map.jump.fatigue') }}</dt>
              <dd class="num">{{ duration(time.fatigue * 60) }}</dd>
            </template>
          </template>
        </dl>
        <p v-if="routeFlight && time" class="muted small">
          {{ $t('map.route.estimate')
          }}<HelpHint :label="$t('help.calc')"
            >{{ $t('map.route.timeNote') }}
            <template v-if="autopilot && !bridgeCount">{{
              $t('map.route.autopilotNote')
            }}</template>
            <template v-if="hasJump">{{ $t('map.jump.assume') }}</template></HelpHint
          >
        </p>
        <p v-if="bridgeCount" class="muted small">{{ $t('map.bridge.routeNote') }}</p>
        <n-space size="small">
          <n-button
            v-if="canHandBack && offer"
            size="small"
            type="primary"
            data-test="hand-back"
            @click="emit('handBack')"
            >{{ $t('map.plan.handBack') }}</n-button
          >
          <n-button v-if="isPicked && !canUndoFind" size="small" @click="resetPicks">{{
            $t('map.jump.resetPicks')
          }}</n-button>
        </n-space>
        <p v-if="canHandBack && !failed && !offer" class="muted small">
          {{ $t(bridgeCount ? 'map.bridge.cannotHandBack' : 'map.route.noHandBack')
          }}<HelpHint v-if="!bridgeCount" :label="$t('help.about')">{{
            $t('map.route.cannotHandBack')
          }}</HelpHint>
        </p>
        <NavStart v-if="!failed && path.systems.length > 1" :nav="nav" />
        <SendWaypoints
          v-if="!hasJump && !failed"
          :targets="stops.slice(1)"
          :all="path.systems.slice(1)"
          :every="fast"
        />
        <ShareRoute
          v-if="!failed"
          v-model:with-bridges="shareBridges"
          :link="shareLink"
          :bridges="bridgeCount"
        />

        <n-checkbox v-if="hasHidden" v-model:checked="expanded" size="small">{{
          $t('map.route.showAll')
        }}</n-checkbox>
        <ol class="legs">
          <li class="line" data-test="route-start">
            <SystemLine
              :system="universe.systems.get(legs[0]!.from)"
              :universe="universe"
              strong
              @select="pick"
            />
            <DetourPicker
              v-if="hasJump"
              :systems="universe.systems"
              @pick="(id) => gateFrom(0, 0, id)"
            />
          </li>
          <li v-for="(leg, index) in legs" :key="index" :class="['leg', leg.kind]" data-test="leg">
            <div class="line">
              <strong class="small">{{ $t(`map.route.${leg.kind}`) }}</strong>
              <span v-if="!leg.failed" class="muted small">{{ summary(index) }}</span>
              <n-button
                size="tiny"
                class="end"
                data-test="toggle-leg"
                @click="setLeg(index, leg.kind === 'gate' ? 'jump' : 'gate')"
                >{{ $t(leg.kind === 'gate' ? 'map.route.toJump' : 'map.route.toGate') }}</n-button
              >
            </div>
            <p v-if="waitFirst(index)" class="small" data-test="wait-first">
              {{ waitFirst(index) }}
            </p>
            <template v-if="leg.failed">
              <p role="alert" data-test="leg-failed">{{ reason(leg) }}</p>
              <div class="line">
                <SystemLine
                  :system="universe.systems.get(leg.to)"
                  :universe="universe"
                  strong
                  @select="pick"
                />
              </div>
            </template>
            <template v-else-if="leg.kind === 'gate'">
              <template v-if="leg.systems.length > 2">
                <template v-if="expanded">
                  <div v-for="id in leg.systems.slice(1, -1)" :key="id" class="line">
                    <SystemLine
                      :system="universe.systems.get(id)"
                      :universe="universe"
                      @select="pick"
                    />
                  </div>
                </template>
                <span v-else class="muted small">{{
                  $t('map.route.between', { count: leg.systems.length - 2 })
                }}</span>
              </template>
              <p v-for="[a, b] in legBridges[index]" :key="`${a}-${b}`" class="small bridge">
                {{ $t('map.bridge.title') }}: {{ nameOf(a) }} → {{ nameOf(b) }}
              </p>
              <div class="line">
                <SystemLine
                  :system="universe.systems.get(leg.to)"
                  :universe="universe"
                  strong
                  @select="pick"
                />
              </div>
            </template>
            <template v-else>
              <div v-for="(id, i) in leg.systems.slice(1)" :key="`${i}-${id}`" class="hop">
                <div class="line sub">
                  <span class="num muted">{{
                    $t('map.jump.ly', { ly: hops[index]![i]!.toFixed(2) })
                  }}</span>
                  <span v-if="fuelOf(hops[index]![i]!)" class="num muted">{{
                    $t('map.jump.hopFuel', { count: quantity(fuelOf(hops[index]![i]!)!) })
                  }}</span>
                  <n-button
                    v-if="leg.systems.length > 2"
                    size="tiny"
                    quaternary
                    class="end"
                    data-test="hop-by-gate"
                    @click="hopByGate(index, i)"
                    >{{ $t('map.route.toGate') }}</n-button
                  >
                </div>
                <div class="line">
                  <SystemLine
                    :system="universe.systems.get(id)"
                    :universe="universe"
                    strong
                    @select="pick"
                  />
                  <n-button
                    v-if="canSwap(index, i + 1)"
                    size="tiny"
                    :type="isOpen(index, i + 1) ? 'primary' : 'default'"
                    :aria-expanded="isOpen(index, i + 1)"
                    data-test="swap-hop"
                    @click="toggle(index, i + 1)"
                    >{{ $t('map.jump.swap') }}</n-button
                  >
                  <DetourPicker
                    :systems="universe.systems"
                    @pick="(target) => gateFrom(index, i + 1, target)"
                  />
                </div>
                <div class="line sub">
                  <span v-if="cooling(index, i)" class="muted small" data-test="cooldown">{{
                    cooling(index, i)
                  }}</span>
                  <DropCount :row="drops.bySystem.value.get(id)" :now="drops.now.value" />
                  <PlaceTags :places="places.placesIn(id)" :loading="places.isLoading(id)" />
                </div>
                <JumpAlternatives
                  v-if="isOpen(index, i + 1)"
                  :plan="plan"
                  :universe="universe"
                  :kills="kills"
                  :drops="drops"
                />
              </div>
            </template>
          </li>
        </ol>
      </BusyArea>

      <template v-if="hasJump">
        <p v-if="drops.failed.value" class="muted small" data-test="drops-failed">
          {{ $t('map.drops.unavailable') }}
        </p>
        <p v-else-if="drops.partialSince.value" class="muted small" data-test="drops-note">
          {{
            $t('map.heat.partial', {
              since: new Date(drops.partialSince.value * 1000).toLocaleString(),
            })
          }}
        </p>
        <p class="muted small" data-test="jump-caveat">
          {{ $t('map.route.jumpCaveat')
          }}<HelpHint :label="$t('help.about')"
            ><p>{{ $t('map.jump.rule') }}</p>
            <p>{{ $t('map.drops.note') }}</p>
            <p>{{ $t('map.place.note') }}</p></HelpHint
          >
        </p>
        <p v-if="!universe.stations" role="alert">{{ $t('map.place.noStations') }}</p>
        <p v-if="places.publicState.value === 'failed'" role="alert">
          {{ $t('map.place.publicFailed') }}
          <n-button size="tiny" @click="places.loadPublic">{{ $t('map.retry') }}</n-button>
        </p>
        <p v-if="places.error.value && !placesRefused" role="alert">
          {{
            $t(`map.mine.error.${places.error.value}`, {
              name: places.character.value?.name,
              seconds: '—',
            })
          }}
        </p>
        <AuthHint
          v-if="!places.authorized.value || placesRefused"
          :scopes="PLACE_SCOPES"
          :refused="placesRefused"
          :label="$t('map.auth.placesLabel')"
          :reason="$t('map.auth.places')"
        />
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { isAuthError } from '@/core/esi/authed';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import AuthHint from '@/shared/auth/AuthHint.vue';
import { formatQuantity } from '@/shared/price/format';
import { ASSUMED_FLIGHT, DEFAULT_PASS_SECONDS } from '@/shared/route/gateTime';
import { MAX_COOLDOWN, MAX_FATIGUE } from '@/shared/route/jumpCost';
import type { RouteLeg } from '@/shared/route/mixedRoute';
import type { RouteMode } from '@/shared/route/routing';
import type { Universe } from '@/shared/route/universe';
import BusyArea from '@/shared/settled/BusyArea.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { SystemKills } from '../domain/activity';
import { PLACE_FILTERS } from '../domain/docking';
import DetourPicker from './DetourPicker.vue';
import DropCount from './DropCount.vue';
import JumpAlternatives from './JumpAlternatives.vue';
import PlaceTags from './PlaceTags.vue';
import NavStart from './NavStart.vue';
import SendWaypoints from './SendWaypoints.vue';
import SystemLine from './SystemLine.vue';
import ShareRoute from './ShareRoute.vue';
import { useDrops } from './useDrops';
import { useDuration } from './useDuration';
import type { Navigation } from './useNavigation';
import { PLACE_SCOPES } from './usePlaces';
import type { RoutePlanner } from './useRoutePlan';

/** 路线：每一段过门或跳跃。有跳跃段时才出现跳跃的设置 */
const props = defineProps<{
  plan: RoutePlanner;
  universe: Universe;
  mode: RouteMode;
  nav: Navigation;
  canHandBack: boolean;
  /** 分享链接；路线还没算好时没有 */
  shareLink?: string;
  /** 近 1 小时击杀；没取到时不显示 */
  kills?: ReadonlyMap<number, SystemKills>;
}>();
/** 分享链接里写不写跳桥 */
const shareBridges = defineModel<boolean>('shareBridges', { required: true });
const emit = defineEmits<{ select: [id: number]; handBack: []; mode: [mode: RouteMode] }>();
const i18n = useI18n();
// 整个页面只有一份计划，拆开后模板里能直接双向绑定
const {
  shipID,
  shipOptions,
  shipFilter,
  shipsLoading,
  loadShips,
  ship,
  shipFailed,
  align,
  defaultAlign,
  speed,
  defaultSpeed,
  warp,
  fast,
  setFast,
  routeFlight,
  versusShortest,
  startFatigue,
  startCooldown,
  maxFatigue,
  finding,
  findResult,
  find,
  canUndoFind,
  undoFind,
  autopilot,
  pass,
  calibration,
  conservation,
  isFreighter,
  freighters,
  range,
  jumpFrom,
  inRange,
  filter,
  stops,
  hasJump,
  hasGate,
  legs,
  busy,
  failed,
  hops,
  fuelOf,
  time,
  totals,
  path,
  isPicked,
  resetPicks,
  setAll,
  setLeg,
  hopByGate,
  gateFrom,
  isOpen,
  canSwap,
  toggle,
  places,
  offer,
  legBridges,
  bridgeCount,
} = props.plan;
const placesRefused = computed(() => isAuthError(places.error.value));
const drops = useDrops(() => hasJump.value);

const chooseBy = (on: boolean) => {
  setFast(on);
  if (on) void props.nav.useFlownShip();
};

const expanded = ref(false);
/** 自动找路线：是否限制到达时的疲劳 */
const limited = ref(false);
const findText = computed(() => {
  const result = findResult.value;
  if (!result) return '';
  if (result === 'error') return i18n.t('map.route.findFailed');
  if (!('failed' in result)) return result.complete ? '' : i18n.t('map.route.findPartial');
  return result.minFatigue === undefined
    ? i18n.t('map.route.findNone')
    : i18n.t('map.route.findTired', { fatigue: duration(Math.ceil(result.minFatigue) * 60) });
});
const hasHidden = computed(() =>
  legs.value.some((leg) => leg.kind === 'gate' && leg.systems.length > 2),
);
const filterOptions = computed(() =>
  PLACE_FILTERS.map((value) => ({ value, label: i18n.t(`map.place.filters.${value}`) })),
);
const pick = (id: number) => emit('select', id);
const nameOf = (id: number) => props.universe.systems.get(id)?.name ?? String(id);
const quantity = (value: number) => formatQuantity(value, i18n.locale.value);
const duration = useDuration();
/** 一段的跳数和用时 */
const summary = (index: number) => {
  const leg = legs.value[index]!;
  const spent = time.value?.legs[index];
  const length =
    leg.kind === 'gate'
      ? i18n.t('map.route.jumps', { count: leg.systems.length - 1 })
      : i18n.t('map.jump.hops', {
          count: hops.value[index]!.length,
          ly: hops.value[index]!.reduce((sum, ly) => sum + ly, 0).toFixed(2),
        });
  return routeFlight.value && spent ? `${length} · ${duration(spent.travel + spent.wait)}` : length;
};
/** 第一次起跳前、过门段出发前要干等的时间 */
const waitFirst = (index: number) => {
  const spent = time.value?.legs[index];
  if (!spent) return '';
  const earlier = time.value!.legs.slice(0, index).some((leg) => leg.hops.length);
  const wait = !spent.hops.length ? spent.wait : earlier ? 0 : spent.hops[0]!.wait * 60;
  return wait >= 1 ? i18n.t('map.route.waitFirst', { wait: duration(wait) }) : '';
};
/** 跳完以后的冷却，和下一次起跳前还要等多久；后面不再跳就不用等 */
const cooling = (leg: number, hop: number) => {
  const all = time.value?.legs ?? [];
  const next =
    all[leg]?.hops[hop + 1] ?? all.slice(leg + 1).find((row) => row.hops.length)?.hops[0];
  const here = all[leg]?.hops[hop];
  if (!here || !next) return '';
  const same = Math.abs(next.wait - here.cooldown) < 1 / 60;
  const done = next.wait * 60 < 1;
  const waits = same ? 'cooldownOnly' : done ? 'cooldownDone' : 'cooldown';
  const key = next.hold * 60 >= 1 ? 'cooldownHold' : waits;
  return i18n.t(`map.route.${key}`, {
    cooldown: duration(here.cooldown * 60),
    wait: duration(next.wait * 60),
    hold: duration(next.hold * 60),
  });
};
const reason = (leg: RouteLeg) =>
  leg.failed === 'path'
    ? i18n.t('map.plan.noRoute', { from: nameOf(leg.from), to: nameOf(leg.to) })
    : i18n.t(`map.route.failed.${leg.failed}`, { from: nameOf(leg.from), to: nameOf(leg.to) });
</script>

<style scoped>
.plan {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.plan p {
  margin: 0;
}
.field {
  display: flex;
  gap: var(--s2);
  align-items: center;
  justify-content: space-between;
}
.field > :last-child {
  width: 170px;
  flex: none;
}
.settings summary {
  cursor: pointer;
  color: var(--muted);
}
.settings > .field {
  margin-top: var(--s2);
}
.find {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s2) 0;
  border-block: 1px solid var(--line);
}
.find h3 {
  margin: 0;
}
.totals {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 2px var(--s3);
  margin: var(--s1) 0;
}
.totals dd {
  margin: 0;
  text-align: right;
}
.totals .part {
  padding-left: var(--s3);
  color: var(--muted);
}
.strong {
  font-weight: 600;
}
.legs {
  list-style: none;
  padding: 0;
  margin: var(--s2) 0 0;
}
.leg {
  margin: var(--s1) 0;
  padding-left: var(--s2);
  border-left: 3px solid #35e0ff;
}
/* 和图上的颜色一致 */
.leg.jump {
  border-left-color: #ff9f43;
}
.bridge {
  color: #4ade80;
}
.line {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1) var(--s2);
  align-items: center;
  padding: 2px 0;
}
.end {
  margin-left: auto;
}
.sub,
.small {
  font-size: var(--t-sm);
}
.muted {
  color: var(--muted);
}
</style>
