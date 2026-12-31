import type { MarketOrder } from '@/core/capabilities/prices';

export interface NpcStation {
  stationID: number;
  systemID: number;
  /** 同一座空间站有几张单时取最低的 */
  price: number;
}
export interface NpcRegion {
  regionID: number;
  stations: NpcStation[];
  low: number;
  high: number;
}

/** NPC 卖单按星域分组：价格低的星域在前，价格一样的空间站多的在前 */
export function npcRegions(
  orders: readonly MarketOrder[],
  regionOf: (systemID: number) => number | undefined,
): NpcRegion[] {
  const regions = new Map<number, Map<number, NpcStation>>();
  for (const { location_id: stationID, system_id: systemID = 0, price } of orders) {
    const regionID = regionOf(systemID) ?? 0;
    const stations = regions.get(regionID) ?? new Map<number, NpcStation>();
    regions.set(regionID, stations);
    const known = stations.get(stationID);
    if (!known || price < known.price) stations.set(stationID, { stationID, systemID, price });
  }
  return [...regions]
    .map(([regionID, byStation]): NpcRegion => {
      const stations = [...byStation.values()].sort((a, b) => a.price - b.price);
      return {
        regionID,
        stations,
        low: stations[0]!.price,
        high: stations[stations.length - 1]!.price,
      };
    })
    .sort((a, b) => a.low - b.low || b.stations.length - a.stations.length);
}
