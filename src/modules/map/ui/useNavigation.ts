import { computed, nextTick, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { getCurrentShip } from '@/core/esi/currentShip';
import { isAuthError, isEsiRequestError } from '@/core/esi/authed';
import { dockIdOf, getCharacterLocation } from '@/core/esi/location';
import { getCharacterFatigue, isCharacterOnline } from '@/core/esi/presence';
import { SCOPE_FATIGUE, SCOPE_LOCATION, SCOPE_ONLINE, SCOPE_SHIP } from '@/core/esi/scopes';
import type { GateDistance } from '@/core/sde/gatePositions';
import type { GateGraph } from '@/core/sde/gateRoute';
import { useTokenStore } from '@/core/sso/TokenStore';
import { gateWarps } from '@/shared/route/gateTime';
import { planLegs } from '@/shared/route/mixedRoute';
import { gateAvoided } from '@/shared/route/routeAvoid';
import type { RouteMode } from '@/shared/route/routing';
import type { Universe } from '@/shared/route/universe';
import {
  loadNavigation,
  navRoute,
  NAVIGATION_KEY,
  nearestAhead,
  nodeAt,
  nodesOf,
  observe,
  outlook,
  rejoin,
  replaceRoute,
  restDraft,
  saveNavigation,
  startNavigation,
  timerFromEsi,
  type NavRoute,
  type NavState,
} from '../domain/navigation';
import type { RoutePlanner } from './useRoutePlan';

const SECOND = 1000;
/** ESI 的缓存时间：位置和舰船 5 秒，在线 60 秒；疲劳 5 分钟，没过期时请求层直接用本机缓存 */
const EVERY = {
  location: 5 * SECOND,
  ship: 30 * SECOND,
  online: 60 * SECOND,
  fatigue: 60 * SECOND,
};
/** 页面在后台时多久读一次位置 */
const HIDDEN = 30 * SECOND;
const RETRY = [10, 20, 40, 60].map((seconds) => seconds * SECOND);
/** 离线超过这么久就不再查 */
const OFFLINE_LIMIT = 15 * 60 * SECOND;
const SETTLE_LIMIT = 20 * SECOND;

export type NavTrouble = 'auth' | 'limited' | 'lost';
export type NavFailure = 'ship' | 'route' | 'back' | 'esi';

export interface NavigationInput {
  plan: RoutePlanner;
  universe: Ref<Universe | undefined>;
  graph: Ref<GateGraph | undefined>;
  distance: Ref<GateDistance | undefined>;
  mode: Ref<RouteMode>;
  /** 预览别人的路线、从别的工具打开时，不接着上次的导航 */
  resume: boolean;
}

/** 导航：按角色位置往前推，走偏、停靠、换船、离线都在这里处理 */
export function useNavigation({ plan, universe, graph, distance, mode, resume }: NavigationInput) {
  const tokens = useTokenStore();
  const state = shallowRef<NavState>();
  const character = ref<number>();
  const now = ref(Date.now());
  const online = ref(true);
  /** 离线太久，停止读取；用户点继续再开始 */
  const suspended = ref(false);
  const trouble = ref<NavTrouble>();
  const currentShip = ref<number>();
  const working = ref(false);
  const failure = ref<NavFailure>();

  // ---- 授权 ----
  const pilot = computed(() => {
    const id = character.value ?? tokens.activeCharacter?.id;
    const found = tokens.characters.find((row) => row.id === id);
    return found && !found.needsLogin ? found : undefined;
  });
  const needed = computed(() => [
    SCOPE_LOCATION,
    SCOPE_SHIP,
    SCOPE_ONLINE,
    ...(plan.hasJump.value || state.value?.steps.some((step) => step.kind === 'jump')
      ? [SCOPE_FATIGUE]
      : []),
  ]);
  const missing = computed(() =>
    needed.value.filter((scope) => !pilot.value || !tokens.hasScope(pilot.value.id, scope)),
  );

  /** 按用时选路时，没选船就用现在开的船；没授权或读不到就算了，用户可以自己选 */
  const useFlownShip = async () => {
    const id = pilot.value?.id;
    if (!id || plan.shipID.value || !tokens.hasScope(id, SCOPE_SHIP)) return;
    const ship = await getCurrentShip(id).catch(() => undefined);
    if (ship && plan.fast.value && !plan.shipID.value) plan.shipID.value = ship.ship_type_id;
  };

  // ---- 读位置 ----
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** 换了一次导航，之前还没回来的请求作废 */
  let turn = 0;
  let failures = 0;
  let offlineSince = 0;
  let last = { ship: 0, online: 0, fatigue: 0 };
  const due = (key: keyof typeof last) => Date.now() - last[key] >= EVERY[key] - SECOND / 2;

  const save = () => {
    if (state.value && character.value)
      saveNavigation({
        version: 1,
        character: character.value,
        savedAt: Date.now(),
        state: state.value,
      });
  };
  const see = (system: number, docked: boolean) => {
    state.value = observe(state.value!, { at: Date.now(), system, docked });
  };
  /** 读一轮；返回隔多久再读，不用再读时为空 */
  const read = async (id: number, mine: number): Promise<number | undefined> => {
    if (due('online')) {
      const value = await isCharacterOnline(id);
      if (mine !== turn) return undefined;
      last.online = Date.now();
      online.value = value;
    }
    if (!online.value) {
      offlineSince ||= Date.now();
      // 离线时不计时
      see(state.value!.away ?? nodeAt(state.value!.steps, state.value!.at), true);
      suspended.value = Date.now() - offlineSince > OFFLINE_LIMIT;
      return suspended.value ? undefined : EVERY.online;
    }
    offlineSince = 0;
    const place = await getCharacterLocation(id);
    if (mine !== turn) return undefined;
    see(place.solar_system_id, dockIdOf(place) !== undefined);
    if (state.value!.arrivedAt) return undefined;
    if (due('ship')) {
      const { ship_type_id } = await getCurrentShip(id);
      if (mine !== turn) return undefined;
      last.ship = Date.now();
      currentShip.value = ship_type_id;
    }
    if (due('fatigue') && state.value!.steps.some((step) => step.kind === 'jump')) {
      const fatigue = await getCharacterFatigue(id);
      if (mine !== turn) return undefined;
      last.fatigue = Date.now();
      const known = timerFromEsi(fatigue, state.value!.timer);
      if (known) state.value = { ...state.value!, timer: known };
    }
    return document.hidden ? HIDDEN : EVERY.location;
  };
  const loop = async (mine: number) => {
    clearTimeout(timer);
    if (mine !== turn || !character.value || !state.value || state.value.arrivedAt) return;
    let wait: number | undefined;
    try {
      wait = await read(character.value, mine);
      if (mine !== turn) return;
      failures = 0;
      trouble.value = undefined;
    } catch (error) {
      if (mine !== turn) return;
      const kind = isEsiRequestError(error) ? error.kind : 'network';
      if (isAuthError(kind)) {
        trouble.value = 'auth';
      } else {
        trouble.value = kind === 'rateLimited' ? 'limited' : 'lost';
        const asked = isEsiRequestError(error) ? (error.retryAfterSeconds ?? 0) * SECOND : 0;
        wait = Math.max(asked, RETRY[Math.min(failures++, RETRY.length - 1)]!);
      }
    }
    save();
    if (wait) timer = setTimeout(() => void loop(mine), wait);
  };
  const run = () => {
    failures = 0;
    offlineSince = 0;
    last = { ship: 0, online: 0, fatigue: 0 };
    suspended.value = false;
    trouble.value = undefined;
    online.value = true;
    void loop(++turn);
  };
  // 回到页面时马上读一次；限速、断网时照原来的等待
  const shown = () => {
    if (document.hidden || !state.value || trouble.value || suspended.value) return;
    now.value = Date.now();
    void loop(++turn);
  };
  document.addEventListener('visibilitychange', shown);
  const clock = setInterval(() => {
    if (state.value && !state.value.arrivedAt) now.value = Date.now();
  }, SECOND);

  const halt = () => {
    turn++;
    clearTimeout(timer);
    state.value = undefined;
    character.value = undefined;
    currentShip.value = undefined;
    trouble.value = undefined;
    failure.value = undefined;
  };
  const stop = () => {
    halt();
    saveNavigation(undefined);
  };
  // 在另一个标签页里结束了
  const synced = (event: StorageEvent) => {
    if (event.key === NAVIGATION_KEY && !event.newValue && state.value) halt();
  };
  window.addEventListener('storage', synced);
  onScopeDispose(() => {
    turn++;
    clearTimeout(timer);
    clearInterval(clock);
    document.removeEventListener('visibilitychange', shown);
    window.removeEventListener('storage', synced);
  });

  // ---- 算路线 ----
  /** 等路线和舰船数据都算好；走不通时为空 */
  const settled = async (from: number): Promise<NavRoute | undefined> => {
    const ready = () =>
      plan.shipFailed.value ||
      (!plan.busy.value &&
        !!plan.ship.value &&
        plan.ship.value.typeID === plan.shipID.value &&
        plan.legs.value[0]?.from === from);
    await nextTick();
    if (!ready())
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(late);
          unwatch();
          resolve();
        };
        const late = setTimeout(done, SETTLE_LIMIT);
        const unwatch = watch(ready, (ok) => ok && done(), { flush: 'post' });
      });
    if (!ready() || plan.failed.value || !plan.flight.value) return undefined;
    return navRoute(plan.legs.value, plan.timed.value, {
      flight: plan.flight.value,
      pass: plan.pass.value,
      crawl: plan.crawl.value,
      multiplier: plan.ship.value!.fatigue,
    });
  };
  const start = async () => {
    const id = pilot.value?.id;
    if (!id || missing.value.length || working.value) return;
    working.value = true;
    failure.value = undefined;
    try {
      // 没选船时按现在开的船算
      if (!plan.shipID.value) plan.shipID.value = (await getCurrentShip(id)).ship_type_id;
      const route = await settled(plan.stops.value[0]!);
      if (!route) {
        failure.value = plan.shipFailed.value ? 'ship' : 'route';
        return;
      }
      now.value = Date.now();
      const { startCooldown, startFatigue } = plan;
      character.value = id;
      state.value = startNavigation(route, plan.shipID.value, now.value, {
        cooldownUntil: now.value + (startCooldown.value ?? 0) * 60 * SECOND,
        fatigueUntil: now.value + (startFatigue.value ?? 0) * 60 * SECOND,
        jumpedAt: 0,
        esi: false,
      });
      save();
      run();
    } catch {
      failure.value = 'esi';
    } finally {
      working.value = false;
    }
  };
  const here = () => state.value!.away ?? nodeAt(state.value!.steps, state.value!.at);
  /** 从现在的位置重新规划剩下的路；算不出来时，原来的路线和导航都不变 */
  const replan = async (ship = state.value?.ship) => {
    if (!state.value || !ship || working.value) return;
    working.value = true;
    failure.value = undefined;
    const mine = character.value;
    const from = here();
    const [before, shipBefore] = [plan.snapshot(), plan.shipID.value];
    try {
      if (plan.shipID.value !== ship) plan.shipID.value = ship;
      plan.load(restDraft(state.value, from), []);
      const route = await settled(from);
      if (!state.value || character.value !== mine) return;
      if (route) {
        state.value = replaceRoute(state.value, route, ship, Date.now());
        save();
        return;
      }
      failure.value = 'route';
      plan.shipID.value = shipBefore;
      plan.load(...before);
    } finally {
      working.value = false;
    }
  };
  /** 过门回到原来的路线，再接着走 */
  const goBack = () => {
    failure.value = undefined;
    const now = state.value;
    const flight = plan.flight.value;
    if (now?.away === undefined || !universe.value || !graph.value) return;
    const avoid = plan.avoided.value;
    const target = nearestAhead(now, now.away, (id) =>
      (graph.value!.get(id) ?? []).filter(
        (to) => !avoid.systems.has(to) && !gateAvoided(avoid, id, to),
      ),
    );
    const leg =
      target !== undefined && flight
        ? planLegs(universe.value.systems, graph.value, {
            stops: [now.away, nodesOf(now.steps)[target]!],
            kinds: ['gate'],
            avoid,
            mode: mode.value,
            timing: plan.timing.value,
            limits: plan.ship.value?.limits,
          })[0]
        : undefined;
    if (target === undefined || !flight || !leg || leg.failed) {
      failure.value = 'back';
      return;
    }
    const detour = navRoute(
      [leg],
      [
        {
          kind: 'gate',
          gates: leg.systems.length - 1,
          warps: gateWarps(leg.systems, distance.value, { last: false }),
        },
      ],
      { flight, pass: plan.pass.value, crawl: plan.crawl.value, multiplier: 1 },
    );
    state.value = rejoin(now, detour.steps, target, Date.now());
    save();
  };

  const saved = resume ? loadNavigation(Date.now()) : undefined;
  if (saved && tokens.characters.some((row) => row.id === saved.character)) {
    character.value = saved.character;
    state.value = saved.state;
    // 过门回原路线、换船时要用这艘船的数据
    plan.shipID.value ??= saved.state.ship;
    run();
  }

  return {
    state,
    active: computed(() => !!state.value),
    pilot,
    /** 正在导航的角色；还没开始时为空，用当前角色 */
    character,
    needed,
    outlook: computed(() => state.value && outlook(state.value, now.value)),
    now,
    online,
    suspended,
    trouble,
    working,
    failure,
    /** 现在开的船和估算用的不一样 */
    otherShip: computed(() =>
      state.value && currentShip.value && currentShip.value !== state.value.ship
        ? currentShip.value
        : undefined,
    ),
    /** 从现在的位置起还要经过的星系 */
    ahead: computed(() => state.value?.steps.slice(state.value.at) ?? []),
    useFlownShip,
    start,
    stop,
    replan,
    goBack,
    resume: run,
  };
}
export type Navigation = ReturnType<typeof useNavigation>;
