import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import { TRADE_HUBS } from '@/core/capabilities/prices/hubs';
import type { MarketLocation } from '@/core/capabilities/prices';
import { getSearchRowMap, getType, getTypeDogma } from '@/core/sde';
import { loadGateGraph } from '@/core/sde/gates';
import { jumpsFrom, type GateGraph } from '@/core/sde/gateRoute';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { canJumpTo, findJumpRoute, lightYears } from '@/modules/map/domain/jump';
import { findRoute } from '@/modules/map/domain/routing';
import { loadUniverse, type Universe } from '@/modules/map/domain/universe';
import { possibleLegs, defaultLeg, type FreightSites, type FreightState, type JumpPath, type LegContext } from '@/modules/industry/domain/plan/freight';
import { HAULERS, skilledShip, type LevelOf, type ShipSpec } from '@/modules/industry/domain/plan/travel';

/** 四族同位素，跳货的燃料 */
export const ISOTOPES = [16274, 17887, 17888, 17889];
/** 体积小于这个数的物品没有单独的打包体积 */
const PACKAGED_FROM = 100;
const ATTRIBUTE = { speed: 37, agility: 70, warp: 600, fuelType: 866, range: 867, fuelPerLy: 868 };

/** 取价地点在哪个星系；整个星域的价格按那里的交易中心算 */
export const systemOfLocation = (location: MarketLocation): number | undefined =>
  TRADE_HUBS.find((hub) => hub.stationId === location.stationId)?.systemId ??
  location.systemId ??
  TRADE_HUBS.find((hub) => hub.regionId === location.regionId)?.systemId;

async function loadShip(typeID: number): Promise<ShipSpec | undefined> {
  const [type, dogma] = await Promise.all([getType(typeID), getTypeDogma(typeID)]);
  const value = (id: number) => dogma?.dogmaAttributes.find((entry) => entry.attributeID === id)?.value;
  const [agility, warp, speed, rangeLy, fuelTypeID, fuelPerLy] = [
    value(ATTRIBUTE.agility),
    value(ATTRIBUTE.warp),
    value(ATTRIBUTE.speed),
    value(ATTRIBUTE.range),
    value(ATTRIBUTE.fuelType),
    value(ATTRIBUTE.fuelPerLy),
  ];
  if (!type?.mass || !type.capacity || !agility || !warp || !speed) return undefined;
  return {
    typeID,
    mass: type.mass,
    capacity: type.capacity,
    agility,
    warp,
    speed,
    jump: rangeLy && fuelTypeID && fuelPerLy ? { rangeLy, fuelTypeID, fuelPerLy } : undefined,
  };
}

/** 跳跃路线；终点在高安时先跳到附近能开诱导的星系，再走星门 */
function jumpPathOf(universe: Universe, graph: GateGraph, from: number, to: number, range: number): JumpPath | undefined {
  const goal = universe.systems.get(to);
  if (!goal) return undefined;
  const ends = canJumpTo(goal)
    ? [[to, 0] as const]
    : [...jumpsFrom(graph, to)]
        .filter(([id]) => {
          const system = universe.systems.get(id);
          return id !== from && !!system && canJumpTo(system);
        })
        .sort((a, b) => a[1] - b[1])
        .slice(0, 5);
  for (const [end, gates] of ends) {
    const route = findJumpRoute(universe.systems, from, end, range);
    if (!route) continue;
    const systems = route.map((id) => universe.systems.get(id)!);
    return { lightYears: systems.slice(1).map((system, index) => lightYears(systems[index]!, system)), gates };
  }
  return undefined;
}

/** 物流要用的数据：打包体积、路线、货船、同位素价格。路段的费用和时间在 plan/freight.ts 里算 */
export function usePlanFreight(input: {
  sites: Ref<FreightSites>;
  state: Ref<FreightState>;
  typeIDs: Ref<number[]>;
  level: LevelOf;
  prices: Ref<ReadonlyMap<number, number>>;
}) {
  const failed = ref(false);

  // ---- 打包体积 ----
  const volumes = shallowRef<ReadonlyMap<number, number>>(new Map());
  watch(
    input.typeIDs,
    async (ids) => {
      const missing = ids.filter((id) => !volumes.value.has(id));
      if (!missing.length) return;
      try {
        const rows = await getSearchRowMap();
        const found = await Promise.all(
          missing.map(async (id): Promise<[number, number] | undefined> => {
            const listed = rows.get(id)?.[6] ?? 0;
            if (listed > 0 && listed < PACKAGED_FROM) return [id, listed];
            const type = await getType(id).catch(() => undefined);
            const volume = type?.packagedVolume ?? type?.volume;
            return volume ? [id, volume] : undefined;
          }),
        );
        volumes.value = new Map([...volumes.value, ...found.filter((entry) => entry !== undefined)]);
      } catch {
        failed.value = true;
      }
    },
    { immediate: true },
  );

  // ---- 路线和船：有路段时才下载 ----
  const legs = computed(() => possibleLegs(input.sites.value));
  const universe = shallowRef<Universe>();
  const graph = shallowRef<GateGraph>();
  const ships = shallowRef<ReadonlyMap<number, ShipSpec>>(new Map());
  const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
  watch(
    [() => legs.value.length > 0, lang],
    async ([needed]) => {
      if (!needed) return;
      try {
        const [world, gates, specs] = await Promise.all([
          loadUniverse(lang.value),
          loadGateGraph(),
          ships.value.size ? [...ships.value.values()] : Promise.all(HAULERS.map((entry) => loadShip(entry.typeID))),
        ]);
        universe.value = world;
        graph.value = gates;
        ships.value = new Map(specs.flatMap((ship) => (ship ? [[ship.typeID, ship] as const] : [])));
      } catch {
        failed.value = true;
      }
    },
    { immediate: true },
  );
  const skilled = computed(() => new Map([...ships.value].map(([id, ship]) => [id, skilledShip(ship, input.level)])));

  /** 路线只跟起点、终点和跳跃距离有关，改别的设置时不重算 */
  const routes = new Map<string, unknown>();
  const once = <T>(key: string, make: () => T): T => {
    if (!routes.has(key)) routes.set(key, make());
    return routes.get(key) as T;
  };
  const contexts = computed(() => {
    const result = new Map<string, LegContext>();
    const [world, gates] = [universe.value, graph.value];
    for (const leg of legs.value) {
      const settings = input.state.value.legs[leg.key] ?? defaultLeg();
      const ship = skilled.value.get(settings.shipTypeID);
      const jumpShip = skilled.value.get(settings.jumpShipTypeID);
      const range = jumpShip?.jump?.rangeLy;
      const route =
        world && gates
          ? once(`gate:${leg.from}:${leg.to}`, () =>
              findRoute(gates, leg.from, leg.to, { mode: 'avoid', securityOf: (id) => world.systems.get(id)?.security ?? 0 }),
            )
          : undefined;
      result.set(leg.key, {
        ship,
        jumpShip,
        gateJumps: route && route.length - 1,
        jumpPath: world && gates && range ? once(`jump:${leg.from}:${leg.to}:${range}`, () => jumpPathOf(world, gates, leg.from, leg.to, range)) : undefined,
        fuelPrice: jumpShip?.jump && input.prices.value.get(jumpShip.jump.fuelTypeID),
      });
    }
    return result;
  });
  const systemName = (id: number) => universe.value?.systems.get(id)?.name ?? '…';
  return { volumes, contexts, legs, ships: skilled, systemName, failed };
}

export type PlanFreightData = ReturnType<typeof usePlanFreight>;
