import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import { pickLocale } from '@/core/sde/locale';
import { getGroup, getType, getTypeDogma } from '@/core/sde/queries';
import {
  jumpAlternatives,
  jumpRange,
  systemsInRange,
  type JumpAlternative,
} from '@/shared/route/jump';
import { hopFuel, jumpTimers, skilledFuelPerLy, totalWait } from '@/shared/route/jumpCost';
import { jumpDistances, jumpRouteOf, pickedJumpRoute } from '@/shared/route/routePlan';
import type { Universe } from '@/shared/route/universe';
import { matchesPlaces, shipSize, type PlaceFilter } from '../domain/docking';
import { useSettled } from '@/shared/settled/useSettled';
import { usePlaces } from './usePlaces';

/** 战略货舰：多一个减燃料的技能 */
const GROUP_JUMP_FREIGHTER = 902;
const ATTRIBUTE = { fuelType: 866, fuelPerLy: 868, fatigue: 1971 };

interface JumpShip {
  fuelTypeID: number;
  fuelName: string;
  fuelPerLy: number;
  /** 疲劳距离的倍率 */
  fatigue: number;
}

export interface JumpInput {
  universe: Ref<Universe | undefined>;
  lang: Ref<string>;
  from: Ref<number | undefined>;
  to: Ref<number | undefined>;
  via: Ref<number[]>;
  avoid: Ref<number[]>;
  /** 图上现在画的是跳跃路线；不是时什么都不算 */
  active: Readonly<Ref<boolean>>;
}
export interface JumpSettings {
  shipID: number | null;
  calibration: number;
  conservation: number;
  freighters: number;
  filter: PlaceFilter;
  picks: number[];
}

/** 星图的跳跃计划：船、技能、路线、每一跳的替代星系 */
export function useJumpPlan(input: JumpInput, start: JumpSettings) {
  const { universe, lang, from, to, via, avoid, active } = input;
  const shipID = ref(start.shipID);
  const calibration = ref<number | null>(start.calibration);
  const conservation = ref<number | null>(start.conservation);
  const freighters = ref<number | null>(start.freighters);
  const filter = ref<PlaceFilter>(start.filter);
  /** 用户挑过之后，起点和终点之间的每一站；没挑过为空，用自动路线 */
  const picks = ref<number[]>(start.picks);

  // ---- 船：按类别分组 ----
  const ships = shallowRef<
    { id: number; name: string; range: number; groupID: number; group: string }[]
  >([]);
  watch(
    [universe, lang],
    async () => {
      const wanted = lang.value;
      const rows = await Promise.all(
        (universe.value?.jumpShips ?? []).map(async ([id, range]) => {
          const type = await getType(id).catch(() => undefined);
          const group = type && (await getGroup(type.groupID).catch(() => undefined));
          return {
            id,
            range,
            groupID: type?.groupID ?? 0,
            name: pickLocale(type?.name, wanted) || String(id),
            group: pickLocale(group?.name, wanted) || '—',
          };
        }),
      );
      if (wanted === lang.value) ships.value = rows;
    },
    { immediate: true },
  );
  const shipOptions = computed(() => {
    const groups = new Map<number, typeof ships.value>();
    for (const ship of ships.value)
      groups.set(ship.groupID, [...(groups.get(ship.groupID) ?? []), ship]);
    return [...groups]
      .map(([id, rows]) => ({
        type: 'group' as const,
        key: `group-${id}`,
        label: rows[0]!.group,
        children: rows
          .sort((a, b) => a.name.localeCompare(b.name, lang.value))
          .map((ship) => ({
            value: ship.id,
            label: `${ship.name} (${ship.range} ly)`,
            group: ship.group,
          })),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, lang.value));
  });
  /** 船名和类别名都能搜 */
  const shipFilter = (pattern: string, option: { label?: unknown; group?: unknown }) =>
    `${String(option.label ?? '')} ${String(option.group ?? '')}`
      .toLowerCase()
      .includes(pattern.trim().toLowerCase());

  const chosen = computed(() => ships.value.find((ship) => ship.id === shipID.value));
  const size = computed(() => shipSize(chosen.value?.groupID ?? 0));
  const isFreighter = computed(() => chosen.value?.groupID === GROUP_JUMP_FREIGHTER);

  const ship = shallowRef<JumpShip>();
  watch(
    [shipID, lang],
    async ([id, wanted]) => {
      ship.value = undefined;
      if (!id) return;
      const dogma = await getTypeDogma(id).catch(() => undefined);
      const value = (attribute: number) =>
        dogma?.dogmaAttributes.find((row) => row.attributeID === attribute)?.value;
      const fuelTypeID = value(ATTRIBUTE.fuelType);
      const fuelPerLy = value(ATTRIBUTE.fuelPerLy);
      if (!fuelTypeID || !fuelPerLy) return;
      const fuel = await getType(fuelTypeID).catch(() => undefined);
      if (id !== shipID.value || wanted !== lang.value) return;
      ship.value = {
        fuelTypeID,
        fuelPerLy,
        fuelName: pickLocale(fuel?.name, wanted) || String(fuelTypeID),
        fatigue: value(ATTRIBUTE.fatigue) ?? 1,
      };
    },
    { immediate: true },
  );

  const range = computed(() => {
    const base = universe.value?.jumpShips.find(([id]) => id === shipID.value)?.[1];
    return base
      ? jumpRange(base, calibration.value ?? 0, universe.value!.jumpRangeBonus)
      : undefined;
  });
  const fuelPerLy = computed(
    () =>
      ship.value &&
      skilledFuelPerLy(
        ship.value.fuelPerLy,
        conservation.value ?? 0,
        isFreighter.value ? (freighters.value ?? 0) : 0,
      ),
  );

  // ---- 路线 ----
  const places = usePlaces(universe, size);
  watch(active, (on) => on && void places.loadPublic(), { immediate: true });

  const plan = computed(() =>
    from.value && to.value
      ? { from: from.value, to: to.value, via: via.value, avoid: avoid.value }
      : undefined,
  );
  const inRange = computed(() => {
    const origin = universe.value?.systems.get(from.value ?? 0);
    return active.value && origin && range.value
      ? systemsInRange(origin, universe.value!.systems.values(), range.value)
      : [];
  });
  /** 筛选也管自动路线：跳数一样时先走符合的星系。只看公开数据，查到自己的建筑不会让路线自己变 */
  const prefer = computed(() =>
    filter.value === 'any'
      ? undefined
      : (id: number) => matchesPlaces(places.publicPlacesIn(id), filter.value),
  );
  const auto = computed(() =>
    active.value && universe.value && range.value && plan.value
      ? jumpRouteOf(universe.value.systems, plan.value, range.value, prefer.value)
      : undefined,
  );
  const picked = computed(() =>
    active.value && universe.value && range.value && plan.value
      ? pickedJumpRoute(universe.value.systems, plan.value, range.value, picks.value)
      : undefined,
  );
  const liveRoute = computed(() => (picked.value ? { systems: picked.value } : auto.value));
  // 船的跳跃距离短、路线又长时要算零点几秒，分段算才不会卡住地图
  const {
    shown: { route },
    busy,
  } = useSettled({ route: liveRoute }, { initial: {} });
  const isPicked = computed(() => !!picked.value);

  const rows = computed(() => {
    const ids = route.value?.systems ?? [];
    const systems = universe.value?.systems;
    if (!systems) return [];
    const distances = jumpDistances(systems, ids);
    const timers = jumpTimers(distances, ship.value?.fatigue ?? 1);
    return ids.flatMap((id, index) => {
      const system = systems.get(id);
      const distance = distances[index - 1];
      if (!system) return [];
      return [
        {
          system,
          distance,
          fuel:
            distance !== undefined && fuelPerLy.value
              ? hopFuel(distance, fuelPerLy.value)
              : undefined,
          timer: timers[index - 1],
          /** 中间的站都能换；起点和终点不能 */
          middle: index > 0 && index < ids.length - 1,
        },
      ];
    });
  });
  const totals = computed(() => {
    const hops = rows.value.slice(1);
    const timers = hops.flatMap((row) => (row.timer ? [row.timer] : []));
    return {
      hops: hops.length,
      lightYears: hops.reduce((sum, row) => sum + (row.distance ?? 0), 0),
      fuel: hops.reduce((sum, row) => sum + (row.fuel ?? 0), 0),
      wait: totalWait(timers),
      fatigue: timers[timers.length - 1]?.fatigue ?? 0,
    };
  });
  // 路线上的站都查一遍自己能停靠的建筑
  watch(
    [rows, places.authorized, places.character],
    () => void places.loadOwn(rows.value.slice(1).map((row) => row.system.id)),
    { immediate: true },
  );

  // ---- 换一站 ----
  /** 正在换第几站（在 rows 里的序号） */
  const open = ref<number>();
  watch([from, to, via, avoid, range], () => (open.value = undefined));
  const alternatives = computed<JumpAlternative[]>(() => {
    const index = open.value;
    const ids = route.value?.systems ?? [];
    if (!index || !universe.value || !range.value || !ids[index + 1]) return [];
    const used = new Set(ids);
    return jumpAlternatives(
      universe.value.systems,
      ids[index - 1]!,
      ids[index + 1]!,
      range.value,
      new Set(avoid.value),
    ).filter((row) => !used.has(row.system.id));
  });
  const matching = computed(() =>
    alternatives.value.filter((row) => matchesPlaces(places.placesIn(row.system.id), filter.value)),
  );
  const choose = (id: number) => {
    const index = open.value;
    const ids = route.value?.systems;
    if (!index || !ids) return;
    const old = ids[index]!;
    picks.value = ids.slice(1, -1).map((other, i) => (i === index - 1 ? id : other));
    // 换掉的是途经点时，途经点跟着换
    if (via.value.includes(old)) via.value = via.value.map((other) => (other === old ? id : other));
    open.value = undefined;
  };
  const resetPicks = () => {
    picks.value = [];
    open.value = undefined;
  };

  watch([from, to], resetPicks);

  return {
    shipID,
    calibration,
    conservation,
    freighters,
    filter,
    picks,
    shipOptions,
    shipFilter,
    ship,
    isFreighter,
    range,
    inRange,
    route,
    busy,
    isPicked,
    rows,
    totals,
    places,
    open,
    alternatives,
    matching,
    choose,
    resetPicks,
    /** 交给别的工具的途经点：路线和默认算法给出的不同时，把每一站都带上 */
    handBackVia: () =>
      isPicked.value || prefer.value ? (route.value?.systems ?? []).slice(1, -1) : via.value,
  };
}
export type JumpPlan = ReturnType<typeof useJumpPlan>;
