import { computed, nextTick, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { loadFittingIndexRows } from '@/core/sde/fittingIndex';
import type { GateDistance } from '@/core/sde/gatePositions';
import type { GateGraph } from '@/core/sde/gateRoute';
import { pickLocale } from '@/core/sde/locale';
import { getGroup, getType } from '@/core/sde/queries';
import { getSearchRowMap, searchRowName } from '@/core/sde/search';
import { filterByName } from '@/shared/names/filterByName';
import type { GateTiming } from '@/shared/route/fastGates';
import type { FastestResult } from '@/shared/route/fastest';
import { runFastest } from '@/shared/route/fastestClient';
import {
  alignSeconds,
  ASSUMED_FLIGHT,
  crawlSeconds,
  gateWarps,
  NAVIGATION_SPEED,
  routeTime,
  skilledAgility,
  type TimedLeg,
} from '@/shared/route/gateTime';
import {
  canJumpTo,
  jumpAlternatives,
  jumpRange,
  systemsInRange,
  type JumpAlternative,
} from '@/shared/route/jump';
import { hopFuel, skilledFuelPerLy } from '@/shared/route/jumpCost';
import type { LegKind } from '@/shared/route/legKinds';
import { legKey, planLegs, type RouteLeg } from '@/shared/route/mixedRoute';
import { usePassSeconds } from '@/shared/route/passSeconds';
import { mergeAvoid, type RouteAvoid } from '@/shared/route/routeAvoid';
import { jumpDistances } from '@/shared/route/routePlan';
import type { RouteMode } from '@/shared/route/routing';
import { loadRouteShip, type RouteShip } from '@/shared/route/shipSpec';
import type { Universe } from '@/shared/route/universe';
import { useSettled } from '@/shared/settled/useSettled';
import { matchesPlaces, shipSize, type PlaceFilter } from '../domain/docking';
import { bridgesIn, canUseBridges, withBridges, type Link } from '../domain/bridges';
import {
  foundDraft,
  gateFrom,
  hopByGate,
  kindsFor,
  plainOffer,
  setKind,
  swapEnds,
  swapStation,
  type RouteDraft,
} from '../domain/editRoute';
import { usePlaces } from './usePlaces';

/** 战略货舰：多一个减燃料的技能 */
const GROUP_JUMP_FREIGHTER = 902;
const CATEGORY_SHIP = 6;

export interface RouteInput {
  universe: Ref<Universe | undefined>;
  graph: Ref<GateGraph | undefined>;
  /** 没取到时按平均距离估算 */
  distance: Ref<GateDistance | undefined>;
  /** 能走的跳桥 */
  bridges: Readonly<Ref<readonly Link[]>>;
  lang: Ref<string>;
  from: Ref<number | undefined>;
  to: Ref<number | undefined>;
  via: Ref<number[]>;
  avoid: Readonly<Ref<readonly number[]>>;
  mode: Ref<RouteMode>;
  /** 别的数据给出的要避开的星系和星门，例如堵门 */
  alsoAvoid: Readonly<Ref<RouteAvoid>>;
}
export interface RouteSettings {
  shipID: number | null;
  calibration: number;
  conservation: number;
  freighters: number;
  /** 手填的对齐时间，秒 */
  align: number | null;
  /** 手填的常规速度，m/s；只用来算自动导航 */
  speed: number | null;
  /** 手填的跃迁速度，AU/s */
  warp: number | null;
  /** 过门按用时最短选路 */
  fast: boolean;
  /** 自动找路线时加的途经点 */
  auto: number[];
  holds?: ReadonlyMap<string, readonly number[]>;
  filter: PlaceFilter;
  kinds: readonly LegKind[];
  picks: ReadonlyMap<string, readonly number[]>;
}

interface ShipRow {
  id: number;
  name: string;
  groupID: number;
  group: string;
  range?: number;
}
/** 第几段的第几站 */
export interface Station {
  leg: number;
  at: number;
}

/** 星图的路线：每一段过门或跳跃，船、技能、用时、燃料、每一站的替代星系 */
export function useRoutePlan(input: RouteInput, start: RouteSettings) {
  const {
    universe,
    graph: gates,
    distance,
    bridges,
    lang,
    from,
    to,
    via,
    avoid,
    mode,
    alsoAvoid,
  } = input;
  const pass = usePassSeconds();
  const avoided = computed(() =>
    mergeAvoid({ systems: new Set(avoid.value), gates: new Set() }, alsoAvoid.value),
  );
  const shipID = ref(start.shipID);
  const calibration = ref<number | null>(start.calibration);
  const conservation = ref<number | null>(start.conservation);
  const freighters = ref<number | null>(start.freighters);
  const align = ref<number | null>(start.align);
  const speed = ref<number | null>(start.speed);
  const warp = ref<number | null>(start.warp);
  const fast = ref(start.fast);
  /** 出发时已有的，分钟；是角色自己的状态，不写进地址栏 */
  const startFatigue = ref<number | null>(null);
  const startCooldown = ref<number | null>(null);
  const startTimer = computed(() => ({
    fatigue: startFatigue.value ?? 0,
    cooldown: startCooldown.value ?? 0,
  }));
  const filter = ref<PlaceFilter>(start.filter);

  // ---- 每一段怎么走 ----
  const stops = computed(() =>
    [from.value, ...via.value, to.value].filter((id): id is number => !!id),
  );
  /** 上一次改走法时的样子；之后途经点改了，走法跟着星系走 */
  const draft = shallowRef<RouteDraft>({
    stops: stops.value,
    kinds: start.kinds,
    picks: start.picks,
    holds: start.holds,
  });
  const kinds = computed(() => (from.value && to.value ? kindsFor(draft.value, stops.value) : []));
  const hasJump = computed(() => kinds.value.includes('jump'));
  const hasGate = computed(() => kinds.value.includes('gate'));
  const now = (): RouteDraft => ({ ...draft.value, stops: stops.value, kinds: kinds.value });
  const apply = (next: RouteDraft) => {
    draft.value = next;
    from.value = next.stops[0];
    to.value = next.stops[next.stops.length - 1];
    if (next.stops.slice(1, -1).join() !== via.value.join()) via.value = next.stops.slice(1, -1);
    open.value = undefined;
  };
  const setFast = (on: boolean) => {
    fast.value = on;
    // 定好的过门路线也重新选
    const current = now();
    const gates = new Set(
      current.kinds.flatMap((kind, i) =>
        kind === 'gate' ? [legKey(current.stops[i]!, current.stops[i + 1]!)] : [],
      ),
    );
    apply({ ...current, picks: new Map([...current.picks].filter(([key]) => !gates.has(key))) });
  };
  const setAll = (kind: LegKind) => apply({ ...now(), kinds: kinds.value.map(() => kind) });

  // ---- 船：按类别分组。有跳跃段时只列有跳跃引擎的 ----
  const jumpShips = shallowRef<ShipRow[]>([]);
  const allShips = shallowRef<ShipRow[]>([]);
  const describe = async (id: number, wanted: string): Promise<ShipRow> => {
    const type = await getType(id).catch(() => undefined);
    const group = type && (await getGroup(type.groupID).catch(() => undefined));
    return {
      id,
      range: universe.value?.jumpShips.find((row) => row[0] === id)?.[1],
      groupID: type?.groupID ?? 0,
      name: pickLocale(type?.name, wanted) || String(id),
      group: pickLocale(group?.name, wanted) || '—',
    };
  };
  watch(
    [universe, lang, hasJump],
    async () => {
      if (!hasJump.value || !universe.value) return;
      const wanted = lang.value;
      const rows = await Promise.all(universe.value.jumpShips.map(([id]) => describe(id, wanted)));
      if (wanted === lang.value) jumpShips.value = rows;
    },
    { immediate: true },
  );
  const shipsLoading = ref(false);
  let shipsLang = '';
  /** 全部舰船：打开下拉时才读 */
  const loadShips = async () => {
    const wanted = lang.value;
    if (hasJump.value || shipsLang === wanted || shipsLoading.value) return;
    shipsLoading.value = true;
    try {
      const [index, names] = await Promise.all([loadFittingIndexRows(), getSearchRowMap()]);
      const rows = index.filter((row) => row[1] === CATEGORY_SHIP);
      const groups = new Map(
        await Promise.all(
          [...new Set(rows.map((row) => row[2]))].map(
            async (id) =>
              [id, pickLocale((await getGroup(id))?.name, wanted) || String(id)] as const,
          ),
        ),
      );
      allShips.value = rows.flatMap(([id, , groupID]) => {
        const named = names.get(id);
        return named
          ? [{ id, groupID, name: searchRowName(named, wanted), group: groups.get(groupID)! }]
          : [];
      });
      shipsLang = wanted;
    } catch {
      // 下次打开再试
    } finally {
      shipsLoading.value = false;
    }
  };
  /** 已经选中的那艘：列表还没读，或列表里没有时也要写出名字 */
  const chosen = shallowRef<ShipRow>();
  const ship = shallowRef<RouteShip & { fuelName: string }>();
  const shipFailed = ref(false);
  watch(
    [shipID, lang, universe],
    async ([id, wanted]) => {
      if (id !== ship.value?.typeID) ship.value = undefined;
      shipFailed.value = false;
      if (!id) {
        chosen.value = undefined;
        return;
      }
      const [row, spec] = await Promise.all([
        describe(id, wanted),
        loadRouteShip(id).catch(() => undefined),
      ]);
      const fuel = spec?.jump && (await getType(spec.jump.fuelTypeID).catch(() => undefined));
      if (id !== shipID.value || wanted !== lang.value) return;
      chosen.value = row;
      shipFailed.value = !spec;
      ship.value = spec && {
        ...spec,
        fuelName: pickLocale(fuel?.name, wanted) || String(spec.jump?.fuelTypeID ?? ''),
      };
    },
    { immediate: true },
  );
  // 这几项是给那艘船填的
  watch(shipID, () => (align.value = speed.value = warp.value = null));

  const shipOptions = computed(() => {
    const listed = hasJump.value ? jumpShips.value : allShips.value;
    const extra = chosen.value;
    const groups = new Map<number, ShipRow[]>();
    for (const row of extra && !listed.some((other) => other.id === extra.id)
      ? [...listed, extra]
      : listed)
      groups.set(row.groupID, [...(groups.get(row.groupID) ?? []), row]);
    return [...groups]
      .map(([id, rows]) => ({
        type: 'group' as const,
        key: `group-${id}`,
        label: rows[0]!.group,
        children: [...rows]
          .sort((a, b) => a.name.localeCompare(b.name, lang.value))
          .map((row) => ({
            value: row.id,
            label: hasJump.value && row.range ? `${row.name} (${row.range} ly)` : row.name,
            group: row.group,
          })),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, lang.value));
  });
  /** 船名和类别名都能搜 */
  const shipFilter = (pattern: string, option: { label?: unknown; group?: unknown }) =>
    filterByName(pattern, { label: `${String(option.label ?? '')} ${String(option.group ?? '')}` });

  const isFreighter = computed(() => ship.value?.groupID === GROUP_JUMP_FREIGHTER);
  const size = computed(() => shipSize(ship.value?.groupID ?? 0));
  const range = computed(() => {
    const base = universe.value?.jumpShips.find(([id]) => id === shipID.value)?.[1];
    return base
      ? jumpRange(base, calibration.value ?? 0, universe.value!.jumpRangeBonus)
      : undefined;
  });
  const fuelPerLy = computed(
    () =>
      ship.value?.jump &&
      skilledFuelPerLy(
        ship.value.jump.fuelPerLy,
        conservation.value ?? 0,
        isFreighter.value ? (freighters.value ?? 0) : 0,
      ),
  );
  /** 没手填时：驾驶技能全满、不装任何装备 */
  const defaultAlign = computed(
    () =>
      ship.value &&
      alignSeconds({
        mass: ship.value.mass,
        agility: skilledAgility(ship.value.agility, {
          command: 5,
          evasive: 5,
          advanced: ship.value.limits.capitalSize ? 5 : 0,
          freighter: isFreighter.value ? 5 : 0,
        }),
      }),
  );
  const flight = computed(
    () =>
      ship.value && {
        align: align.value || defaultAlign.value!,
        warp: warp.value || ship.value.warp,
        speed: ship.value.speed,
      },
  );
  /** 按用时选路时，没选船就用假设的数值，不能算不出来 */
  const routeFlight = computed(
    () =>
      flight.value ??
      (fast.value && !shipID.value
        ? {
            ...ASSUMED_FLIGHT,
            align: align.value || ASSUMED_FLIGHT.align,
            warp: warp.value || ASSUMED_FLIGHT.warp,
          }
        : undefined),
  );
  const timing = computed<GateTiming | undefined>(() =>
    fast.value && routeFlight.value
      ? { flight: routeFlight.value, pass: pass.value, distance: distance.value }
      : undefined,
  );

  const defaultSpeed = computed(() => ship.value && ship.value.speed * NAVIGATION_SPEED);

  // ---- 路线 ----
  const places = usePlaces(universe, size);
  watch(hasJump, (on) => on && void places.loadPublic(), { immediate: true });
  /** 筛选也管自动路线：跳数一样时先走符合的星系。只看公开数据，查到自己的建筑不会让路线自己变 */
  const prefer = computed(() =>
    filter.value === 'any'
      ? undefined
      : (id: number) => matchesPlaces(places.publicPlacesIn(id), filter.value),
  );
  /** 星门加上这艘船能走的跳桥 */
  const canBridge = computed(() => canUseBridges(ship.value));
  const graph = computed(
    () => gates.value && withBridges(gates.value, canBridge.value ? bridges.value : []),
  );
  // 星门限制只看换船后的数据，别的船属性变化不重算
  const limits = computed(() => ship.value?.limits);
  const legsWith = (by: GateTiming | undefined): RouteLeg[] =>
    universe.value && graph.value && kinds.value.length
      ? planLegs(universe.value.systems, graph.value, {
          stops: stops.value,
          kinds: kinds.value,
          avoid: avoided.value,
          mode: mode.value,
          timing: by,
          range: range.value,
          limits: limits.value,
          prefer: prefer.value,
          picks: draft.value.picks,
        })
      : [];
  const live = computed(() => legsWith(timing.value));
  /** 同样的条件下跳数最少的路线，用来比较 */
  const direct = computed(() => (timing.value ? legsWith(undefined) : []));
  // 船的跳跃距离短、路线又长时要算零点几秒，分段算才不会卡住地图
  const {
    shown: { legs, direct: shortest },
    busy,
  } = useSettled(
    { legs: live, direct },
    { initial: { legs: [] as RouteLeg[], direct: [] as RouteLeg[] } },
  );
  const isPicked = computed(() => legs.value.some((leg) => leg.picked));
  const failed = computed(() => legs.value.some((leg) => leg.failed));

  /** 每个跳跃段每一跳多少光年 */
  const hopsOf = (rows: readonly RouteLeg[]) =>
    rows.map((leg) =>
      leg.kind === 'jump' && universe.value
        ? jumpDistances(universe.value.systems, leg.systems)
        : [],
    );
  const hops = computed(() => hopsOf(legs.value));
  const timedOf = (rows: readonly RouteLeg[], distances: readonly number[][]) =>
    rows.map((leg, index): TimedLeg => {
      const holds = draft.value.holds?.get(legKey(leg.from, leg.to));
      if (leg.kind === 'jump')
        return {
          kind: 'jump',
          lightYears: distances[index]!,
          // 站数变了，原来的等待就对不上了
          holds: holds?.length === distances[index]!.length ? holds : undefined,
        };
      const previous = rows[index - 1];
      return {
        kind: 'gate',
        hold: holds?.length === 1 ? holds[0] : undefined,
        gates: Math.max(0, leg.systems.length - 1),
        warps: gateWarps(leg.systems, distance.value, {
          before:
            previous?.kind === 'gate' ? previous.systems[previous.systems.length - 2] : undefined,
          last: index === rows.length - 1,
        }),
      };
    });
  const timed = computed(() => timedOf(legs.value, hops.value));
  const timeWith = (crawl: number, rows: readonly TimedLeg[] = timed.value) =>
    legs.value.length && !failed.value
      ? routeTime(rows, routeFlight.value, {
          multiplier: ship.value?.fatigue ?? 1,
          pass: pass.value,
          start: startTimer.value,
          crawl,
        })
      : undefined;
  const time = computed(() => timeWith(0));
  /** 跳数最少的路线要几跳、多久；和现在的路线一样时没有 */
  const versusShortest = computed(() => {
    const rows = shortest.value;
    if (!rows.length || rows.some((leg) => leg.failed)) return undefined;
    if (rows.every((leg, i) => leg.systems.join() === legs.value[i]?.systems.join()))
      return undefined;
    return {
      gates: rows.reduce((sum, leg) => sum + (leg.kind === 'gate' ? leg.systems.length - 1 : 0), 0),
      seconds: timeWith(0, timedOf(rows, hopsOf(rows)))?.total,
    };
  });
  /** 自动导航每道门多花几秒 */
  const crawl = computed(() =>
    flight.value ? crawlSeconds(flight.value.align, speed.value || defaultSpeed.value!) : 0,
  );
  /** 过门都用自动导航时 */
  const autopilot = computed(() =>
    flight.value && hasGate.value ? timeWith(crawl.value) : undefined,
  );
  const fuelOf = (ly: number) => (fuelPerLy.value ? hopFuel(ly, fuelPerLy.value) : undefined);
  const totals = computed(() => {
    const all = hops.value.flat();
    return {
      gates: timed.value.reduce((sum, leg) => sum + (leg.kind === 'gate' ? leg.gates : 0), 0),
      hops: all.length,
      lightYears: all.reduce((sum, ly) => sum + ly, 0),
      fuel: all.reduce((sum, ly) => sum + (fuelOf(ly) ?? 0), 0),
    };
  });
  /** 图上画到第一个走不通的地方为止；kinds[i] 是 systems[i] 到下一个怎么走 */
  const path = computed(() => {
    const systems: number[] = [];
    const kinds: LegKind[] = [];
    for (const leg of legs.value) {
      if (leg.failed) break;
      for (const id of systems.length ? leg.systems.slice(1) : leg.systems) systems.push(id);
      for (let i = 1; i < leg.systems.length; i++) kinds.push(leg.kind);
    }
    return { systems, kinds };
  });
  const legBridges = computed(() =>
    legs.value.map((leg) => (gates.value ? bridgesIn(leg, gates.value) : [])),
  );
  /** 跳跃落地的星系 */
  const landings = computed(() =>
    legs.value.flatMap((leg) => (leg.kind === 'jump' ? leg.systems.slice(1) : [])),
  );
  /** 从哪里第一次起跳：跳跃范围以它为中心 */
  const jumpFrom = computed(() => legs.value.find((leg) => leg.kind === 'jump')?.from);
  const inRange = computed(() => {
    const origin = universe.value?.systems.get(jumpFrom.value ?? 0);
    return origin && range.value
      ? systemsInRange(origin, universe.value!.systems.values(), range.value)
      : [];
  });
  // 跳跃路线上的站都查一遍自己能停靠的建筑
  watch(
    [landings, places.authorized, places.character],
    () => void places.loadOwn(landings.value),
    { immediate: true },
  );

  // ---- 自动找路线 ----
  const maxFatigue = ref<number | null>(null);
  const auto = shallowRef<ReadonlySet<number>>(new Set(start.auto));
  const wanted = computed(() =>
    stops.value.filter(
      (id, index) => !index || index === stops.value.length - 1 || !auto.value.has(id),
    ),
  );
  const finding = ref(false);
  /** 没找到，或没搜完；路线改过以后就不再显示 */
  const findResult = shallowRef<FastestResult | 'error'>();
  const before = shallowRef<{ draft: RouteDraft; auto: ReadonlySet<number> }>();
  let running: ReturnType<typeof runFastest> | undefined;
  const cancelFind = () => {
    running?.cancel();
    running = undefined;
    finding.value = false;
  };
  onScopeDispose(cancelFind);
  watch([stops, kinds, avoided, mode, shipID, range, filter], () => {
    cancelFind();
    findResult.value = undefined;
  });
  const find = async (limited: boolean) => {
    cancelFind();
    findResult.value = undefined;
    if (!universe.value || !graph.value || !ship.value || !flight.value) return;
    const [systems, goals] = [universe.value.systems, wanted.value];
    const job = (running = runFastest({
      systems,
      graph: graph.value,
      stops: goals,
      avoid: avoided.value,
      mode: mode.value,
      limits: { ...ship.value.limits },
      range: range.value ?? 0,
      multiplier: ship.value.fatigue,
      pass: pass.value,
      flight: { ...flight.value },
      start: startTimer.value,
      maxFatigue: limited ? (maxFatigue.value ?? 0) : undefined,
      landings:
        filter.value === 'any'
          ? undefined
          : new Set(
              [...systems.keys()].filter((id) => matchesPlaces(places.placesIn(id), filter.value)),
            ),
    }));
    finding.value = true;
    const result = await job.result.catch(() => 'error' as const);
    if (running !== job) return;
    cancelFind();
    if (result !== 'error' && !('failed' in result)) {
      const found = foundDraft(goals, result.steps);
      before.value = { draft: now(), auto: auto.value };
      auto.value = new Set(found.auto);
      apply(found.draft);
      // 换路线触发的清空先跑完
      await nextTick();
    }
    findResult.value = result;
  };
  const undoFind = () => {
    if (!before.value) return;
    auto.value = before.value.auto;
    apply(before.value.draft);
    before.value = undefined;
  };

  // ---- 换一站 ----
  const open = ref<Station>();
  watch([stops, kinds, avoided, range], () => (open.value = undefined));
  const isOpen = (leg: number, at: number) => open.value?.leg === leg && open.value.at === at;
  const canSwap = (leg: number, at: number) => !!swapEnds(legs.value, leg, at);
  const toggle = (leg: number, at: number) => {
    open.value = isOpen(leg, at) ? undefined : { leg, at };
  };
  const alternatives = computed<JumpAlternative[]>(() => {
    const ends = open.value && swapEnds(legs.value, open.value.leg, open.value.at);
    if (!ends || !universe.value || !range.value) return [];
    const used = new Set(path.value.systems);
    return jumpAlternatives(
      universe.value.systems,
      ...ends,
      range.value,
      avoided.value.systems,
    ).filter((row) => !used.has(row.system.id));
  });
  const matching = computed(() =>
    alternatives.value.filter((row) => matchesPlaces(places.placesIn(row.system.id), filter.value)),
  );
  const choose = (id: number) => {
    if (!open.value || !canSwap(open.value.leg, open.value.at)) return;
    apply(swapStation(now(), legs.value, open.value.leg, open.value.at, id));
  };

  return {
    shipID,
    calibration,
    conservation,
    freighters,
    align,
    defaultAlign,
    speed,
    defaultSpeed,
    warp,
    fast,
    setFast,
    timing,
    routeFlight,
    versusShortest,
    startFatigue,
    startCooldown,
    holds: computed(() => draft.value.holds),
    auto,
    maxFatigue,
    finding,
    findResult,
    find,
    canUndoFind: computed(() => !!before.value),
    undoFind,
    timed,
    autopilot,
    shipName: computed(() => chosen.value?.name),
    avoided,
    flight,
    crawl,
    /** 路线用的图：星门加跳桥 */
    graph,
    /** 每一段里走的跳桥 */
    legBridges,
    bridgeCount: computed(() => legBridges.value.flat().length),
    /** 现在的样子，load 可以换回来 */
    snapshot: (): [RouteDraft, readonly number[]] => [now(), [...auto.value]],
    /** 整条换成给定的路线 */
    load: (next: RouteDraft, added: readonly number[]) => {
      auto.value = new Set(added);
      before.value = undefined;
      apply(next);
    },
    pass,
    filter,
    shipOptions,
    shipFilter,
    shipsLoading,
    loadShips,
    ship,
    shipFailed,
    isFreighter,
    range,
    inRange,
    jumpFrom,
    stops,
    kinds,
    hasJump,
    hasGate,
    legs,
    busy,
    failed,
    isPicked,
    hops,
    fuelOf,
    time,
    totals,
    path,
    landings,
    places,
    setAll,
    setLeg: (leg: number, kind: LegKind) => apply(setKind(now(), leg, kind)),
    hopByGate: (leg: number, at: number) => apply(hopByGate(now(), legs.value, leg, at)),
    gateFrom: (leg: number, at: number, target: number) =>
      apply(gateFrom(now(), legs.value, leg, at, target)),
    open,
    isOpen,
    canSwap,
    toggle,
    alternatives,
    matching,
    choose,
    resetPicks: () => apply({ ...now(), picks: new Map() }),
    /** 交给别的工具的路线；那边表示不了的混合走法是 undefined */
    offer: computed(() => {
      const systems = universe.value?.systems;
      // 那边只有星门，走不了跳桥
      return systems && !legBridges.value.flat().length
        ? plainOffer(
            // 那边只按跳数选路，按用时选的要把每一站都带上
            fast.value ? legs.value.map((leg) => ({ ...leg, picked: true })) : legs.value,
            (id) => !!systems.get(id) && canJumpTo(systems.get(id)!),
            !!prefer.value,
          )
        : undefined;
    }),
  };
}
export type RoutePlanner = ReturnType<typeof useRoutePlan>;
