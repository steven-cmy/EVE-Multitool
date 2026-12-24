import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import { TRADE_HUBS } from '@/core/capabilities/prices/hubs';
import type { MarketLocation } from '@/core/capabilities/prices';
import { getSearchRowMap, getType } from '@/core/sde';
import { loadGateDistance, type GateDistance } from '@/core/sde/gatePositions';
import { loadGateGraph } from '@/core/sde/gates';
import type { GateGraph } from '@/core/sde/gateRoute';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { gateWarps } from '@/shared/route/gateTime';
import { gateRouteOf, jumpDelivery, jumpDistances } from '@/shared/route/routePlan';
import { usePassSeconds } from '@/shared/route/passSeconds';
import { loadRouteShip } from '@/shared/route/shipSpec';
import { loadUniverse, type Universe } from '@/shared/route/universe';
import { possibleLegs, defaultLeg, type FreightSites, type FreightState, type LegContext } from '@/modules/industry/domain/plan/freight';
import { HAULERS, skilledShip, TRAVEL_SKILLS, type LevelOf, type ShipSpec } from '@/modules/industry/domain/plan/travel';

/** 四族同位素，跳货的燃料 */
export const ISOTOPES = [16274, 17887, 17888, 17889];
/** 体积小于这个数的物品没有单独的打包体积 */
const PACKAGED_FROM = 100;

/** 取价地点在哪个星系；整个星域的价格按那里的交易中心算 */
export const systemOfLocation = (location: MarketLocation): number | undefined =>
  TRADE_HUBS.find((hub) => hub.stationId === location.stationId)?.systemId ??
  location.systemId ??
  TRADE_HUBS.find((hub) => hub.regionId === location.regionId)?.systemId;

/** 物流要用的数据：打包体积、路线、货船、同位素价格。路段的费用和时间在 plan/freight.ts 里算 */
export function usePlanFreight(input: {
  sites: Ref<FreightSites>;
  state: Ref<FreightState>;
  typeIDs: Ref<number[]>;
  level: LevelOf;
  prices: Ref<ReadonlyMap<number, number>>;
}) {
  const failed = ref(false);
  const pass = usePassSeconds();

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
  const distance = shallowRef<GateDistance>();
  const ships = shallowRef<ReadonlyMap<number, ShipSpec>>(new Map());
  /** 列表里的货船，加上从星图带回来的别的船 */
  const shipIDs = computed(() => {
    const used = Object.values(input.state.value.legs).flatMap((leg) => [leg.shipTypeID, leg.jumpShipTypeID]);
    return [...new Set([...HAULERS.map((entry) => entry.typeID), ...used])].join();
  });
  const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
  watch(
    [() => legs.value.length > 0, lang, shipIDs],
    async ([needed, , list]) => {
      if (!needed) return;
      const wanted = list.split(',').map(Number);
      try {
        const [world, gates, between, specs] = await Promise.all([
          loadUniverse(lang.value),
          loadGateGraph(),
          loadGateDistance(),
          Promise.all(wanted.map((typeID) => ships.value.get(typeID) ?? loadRouteShip(typeID))),
        ]);
        universe.value = world;
        graph.value = gates;
        distance.value = between;
        ships.value = new Map(specs.flatMap((ship) => (ship?.capacity ? [[ship.typeID, ship] as const] : [])));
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
      const plan = { from: leg.from, to: leg.to, via: settings.via, avoid: settings.avoid, mode: settings.routeMode };
      const jump = { from: leg.from, to: leg.to, via: settings.jumpVia, avoid: settings.jumpAvoid };
      const route = world && gates ? once(`gate:${JSON.stringify(plan)}:${JSON.stringify(ship?.limits)}`, () => gateRouteOf(world.systems, gates, plan, ship?.limits)) : undefined;
      const delivery =
        world && gates && range
          ? once(`jump:${JSON.stringify(jump)}:${range}:${settings.landing}:${JSON.stringify(jumpShip?.limits)}`, () =>
              jumpDelivery(world.systems, gates, jump, range, settings.landing, jumpShip?.limits),
            )
          : undefined;
      result.set(leg.key, {
        ship,
        jumpShip,
        pass: pass.value,
        gateWarps: route && !route.failed ? gateWarps(route.systems, distance.value) : undefined,
        jumpPath: delivery && { lightYears: jumpDistances(world!.systems, delivery.systems), landing: delivery.landing, gates: delivery.gates, approach: gateWarps(delivery.approach, distance.value) },
        fuelPrice: jumpShip?.jump && input.prices.value.get(jumpShip.jump.fuelTypeID),
      });
    }
    return result;
  });
  const systemName = (id: number) => universe.value?.systems.get(id)?.name ?? '…';
  const systems = computed(() => universe.value?.systems ?? new Map());
  const jumpSkill = computed(() => input.level(TRAVEL_SKILLS.jumpDriveCalibration));
  return { volumes, jumpSkill, contexts, legs, ships: skilled, systems, systemName, failed };
}

export type PlanFreightData = ReturnType<typeof usePlanFreight>;
