import type { Localized } from '@/core/sde/types';
import type { Room } from './data';

/** 一种可采集的东西：矿石、冰、气云 */
export interface Ore {
  typeID: number;
  name: Localized;
  /** 图上的编号，一颗一个 */
  ids: number[];
  /** 储量已知的那些加起来：单位数、立方米 */
  units: number;
  volume: number;
  /** 有几颗不知道储量 */
  unknown: number;
}
export interface OreRoom {
  room: number;
  ores: Ore[];
}

/** 同一种合在一起，体积大的在前 */
function merge(ores: readonly Ore[]): Ore[] {
  const found = new Map<number, Ore>();
  for (const ore of ores) {
    const { typeID, name, ids, units, volume, unknown } = ore;
    const last = found.get(typeID);
    found.set(typeID, {
      typeID,
      name,
      ids: [...(last?.ids ?? []), ...ids],
      units: (last?.units ?? 0) + units,
      volume: (last?.volume ?? 0) + volume,
      unknown: (last?.unknown ?? 0) + unknown,
    });
  }
  return [...found.values()].sort(
    (a, b) => b.volume - a.volume || b.ids.length - a.ids.length || a.typeID - b.typeID,
  );
}

/** 每一间有什么可采集的；没有的房间不列 */
export const oreRooms = (rooms: readonly Room[]): OreRoom[] =>
  rooms.flatMap(({ index, items }) => {
    const ores = merge(
      items
        .filter(({ kind }) => kind === 'ore')
        .map(({ id, typeID, name, reserve }) => {
          const units = reserve?.units ?? 0;
          const volume = units * (reserve?.volume ?? 0);
          return { typeID, name, ids: [id], units, volume, unknown: units ? 0 : 1 };
        }),
    );
    return ores.length ? [{ room: index, ores }] : [];
  });
/** 各间合在一起 */
export const allOres = (rooms: readonly OreRoom[]): Ore[] =>
  merge(rooms.flatMap(({ ores }) => ores));

export interface OreTotals {
  count: number;
  volume: number;
  value: number;
  /** 每立方米值多少，只算有价格的；没有时是 undefined */
  each?: number;
  /** 有的不知道储量，或者没有价格 */
  partial: boolean;
}
/** `prices`：物品 → 一单位的价格，没有价格的不在里面 */
export function oreTotals(ores: readonly Ore[], prices: ReadonlyMap<number, number>): OreTotals {
  let [count, volume, value, priced] = [0, 0, 0, 0];
  let partial = false;
  for (const ore of ores) {
    const price = prices.get(ore.typeID);
    count += ore.ids.length;
    volume += ore.volume;
    if (price) {
      value += ore.units * price;
      priced += ore.volume;
    }
    partial ||= !!ore.unknown || !price;
  }
  return { count, volume, value, each: priced ? value / priced : undefined, partial };
}
