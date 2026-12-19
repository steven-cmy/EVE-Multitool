import type { BattleKillmail } from '@/core/capabilities/kills/types';
import { killedBy, MIN_KILLS, topCounts, type Count, type Field } from './stats';

/**
 * 爱用舰船、常去地点的“近期”统计，以及舰船详情页的各项数字。全部是纯函数，输入是去重后的击杀样本。
 */

/** 太空舱（普通和基因优化）：不算“用的船” */
const CAPSULES = new Set([670, 33328]);

export const TOP = 10;
/** 常见装配每组显示多少件 */
export const FIT_ROWS = 8;
/** 常见装配至少要有这么多封带物品的损失 */
export const MIN_FIT_LOSSES = 3;
/** 舰船页“最近击杀和损失”显示多少条 */
export const RECENT_ROWS = 50;

const bump = (map: Map<number, number>, key: number | undefined) => {
  if (key) map.set(key, (map.get(key) ?? 0) + 1);
};

export interface PilotShip {
  characterID: number;
  shipTypeID: number;
}

/**
 * 一封击杀里该实体出的船：攻击方用该实体角色的 shipTypeID，受害者用受害船。
 * 同一角色同一封只算一次；排除太空舱、没有 shipTypeID 的和没有角色 ID 的（NPC）。
 */
export function shipsIn(kill: BattleKillmail, id: number, field: Field): PilotShip[] {
  const seen = new Set<number>();
  const found: PilotShip[] = [];
  const take = (pilot: {
    characterID?: number;
    shipTypeID?: number;
    [key: string]: number | boolean | undefined;
  }) => {
    const character = pilot.characterID;
    const ship = pilot.shipTypeID;
    if (pilot[field] !== id || !character || !ship || CAPSULES.has(ship) || seen.has(character)) {
      return;
    }
    seen.add(character);
    found.push({ characterID: character, shipTypeID: ship });
  };
  for (const attacker of kill.attackers) take(attacker);
  take(kill.victim);
  return found;
}

/** 近期爱用舰船：样本不足 `MIN_KILLS` 封返回 `undefined` */
export function recentShips(
  kills: BattleKillmail[],
  id: number,
  field: Field,
  limit = TOP,
): Count[] | undefined {
  if (kills.length < MIN_KILLS) return undefined;
  const counts = new Map<number, number>();
  for (const kill of kills) {
    for (const pilot of shipsIn(kill, id, field)) bump(counts, pilot.shipTypeID);
  }
  return topCounts(counts, limit);
}

export interface Places {
  systems: Count[];
  regions: Count[];
}

/** 近期常去地点：每封击杀的星系计一次，星域由星系汇总（所有星系，不只前 10） */
export function recentPlaces(
  kills: BattleKillmail[],
  regionOf: (system: number) => number | undefined,
  limit = TOP,
): Places | undefined {
  if (kills.length < MIN_KILLS) return undefined;
  const systems = new Map<number, number>();
  for (const kill of kills) bump(systems, kill.solarSystemID);
  const regions = new Map<number, number>();
  for (const [system, count] of systems) {
    const region = regionOf(system);
    if (region) regions.set(region, (regions.get(region) ?? 0) + count);
  }
  return { systems: topCounts(systems, limit), regions: topCounts(regions, limit) };
}

/** 该实体用这艘船出手的击杀 */
export const flewShip = (kill: BattleKillmail, id: number, field: Field, ship: number): boolean =>
  kill.attackers.some((a) => a[field] === id && a.shipTypeID === ship);

/** 该实体丢了这艘船的损失 */
export const lostShip = (kill: BattleKillmail, id: number, field: Field, ship: number): boolean =>
  kill.victim[field] === id && kill.victim.shipTypeID === ship;

export interface ShipSummary {
  kills: number;
  losses: number;
  iskKilled: number;
  iskLost: number;
  /** 用这艘船的击杀里 solo（只有一名玩家攻击者）的占比 */
  soloShare: number;
  /** 用这艘船的击杀的平均玩家参战人数 */
  avgPilots: number;
}

const pilots = (kill: BattleKillmail): number =>
  new Set(kill.attackers.flatMap((a) => (a.characterID ? [a.characterID] : []))).size;

export function shipSummary(
  kills: BattleKillmail[],
  id: number,
  field: Field,
  ship: number,
): ShipSummary {
  let killed = 0;
  let lost = 0;
  let iskKilled = 0;
  let iskLost = 0;
  let solo = 0;
  let people = 0;
  for (const kill of kills) {
    if (flewShip(kill, id, field, ship)) {
      killed += 1;
      iskKilled += kill.zkb?.totalValue ?? 0;
      const count = pilots(kill);
      people += count;
      if (count === 1) solo += 1;
    } else if (lostShip(kill, id, field, ship)) {
      lost += 1;
      iskLost += kill.zkb?.totalValue ?? 0;
    }
  }
  return {
    kills: killed,
    losses: lost,
    iskKilled,
    iskLost,
    soloShare: killed ? solo / killed : 0,
    avgPilots: killed ? people / killed : 0,
  };
}

/** 开这艘船出手或被击毁最多的角色（军团/联盟页）：同一封同一角色只算一次 */
export function shipPilots(
  kills: BattleKillmail[],
  id: number,
  field: Field,
  ship: number,
  limit = TOP,
): Count[] {
  const counts = new Map<number, number>();
  for (const kill of kills) {
    for (const pilot of shipsIn(kill, id, field)) {
      if (pilot.shipTypeID === ship) bump(counts, pilot.characterID);
    }
  }
  return topCounts(counts, limit);
}

export type FitSlot = 'high' | 'mid' | 'low' | 'rig' | 'subsystem' | 'drone';
export const FIT_SLOTS: FitSlot[] = ['high', 'mid', 'low', 'rig', 'subsystem', 'drone'];

export interface FitRow {
  typeID: number;
  /** 多少封损失里出现过 */
  kills: number;
  /** 0–1，占带物品的损失的比例 */
  rate: number;
}

export interface Fits {
  /** 参与统计的损失数（有物品记录的） */
  losses: number;
  groups: { slot: FitSlot; rows: FitRow[] }[];
}

/**
 * 常见装配：只看该实体丢了这艘船、且库里有物品记录的损失，按物品出现率排，每组前 `FIT_ROWS`。
 * `slotOf` 给出物品属于哪一组（不属于任何组的，如弹药、货舱杂物，不统计）。
 * 损失少于 `MIN_FIT_LOSSES` 封时返回 `undefined`。
 */
export function commonFits(
  kills: BattleKillmail[],
  id: number,
  field: Field,
  ship: number,
  slotOf: (typeID: number) => FitSlot | undefined,
): Fits | undefined {
  const losses = kills.filter((kill) => lostShip(kill, id, field, ship) && kill.items?.length);
  if (losses.length < MIN_FIT_LOSSES) return undefined;
  const counts = new Map<FitSlot, Map<number, number>>();
  for (const kill of losses) {
    // 同一封里同一种物品只算一次，出现率才不会超过 100%
    for (const typeID of new Set(kill.items!.map((item) => item.typeID))) {
      const slot = slotOf(typeID);
      if (!slot) continue;
      const map = counts.get(slot) ?? new Map<number, number>();
      map.set(typeID, (map.get(typeID) ?? 0) + 1);
      counts.set(slot, map);
    }
  }
  return {
    losses: losses.length,
    groups: FIT_SLOTS.flatMap((slot) => {
      const map = counts.get(slot);
      if (!map) return [];
      const rows = topCounts(map, FIT_ROWS).map(({ id: typeID, count }) => ({
        typeID,
        kills: count,
        rate: count / losses.length,
      }));
      return [{ slot, rows }];
    }),
  };
}

/** 该实体的这艘船相关的击杀和损失，新到旧（输入已经是新到旧时顺序不变） */
export const shipKills = (
  kills: BattleKillmail[],
  id: number,
  field: Field,
  ship: number,
): BattleKillmail[] =>
  kills.filter((kill) => flewShip(kill, id, field, ship) || lostShip(kill, id, field, ship));

export { killedBy };

export type RecentMode = 'all' | 'kills' | 'losses';

export interface RecentRow {
  kill: BattleKillmail;
  /** 该实体是受害方 */
  loss: boolean;
  /** 该实体在这封里的角色和船：损失是受害者本人，击杀是出手的角色（可能不止一个） */
  mine: { characterID?: number; shipTypeID?: number }[];
  /** 玩家攻击者人数 */
  pilots: number;
}

/** 最近击杀和损失：样本本来就是新到旧；击杀和损失混排，可按 `mode` 只看一边 */
export function recentRows(
  kills: BattleKillmail[],
  id: number,
  field: Field,
  mode: RecentMode = 'all',
  limit = RECENT_ROWS,
): RecentRow[] {
  const rows: RecentRow[] = [];
  for (const kill of kills) {
    if (rows.length >= limit) break;
    const loss = kill.victim[field] === id;
    if ((mode === 'kills' && loss) || (mode === 'losses' && !loss)) continue;
    rows.push({
      kill,
      loss,
      mine: loss
        ? [{ characterID: kill.victim.characterID, shipTypeID: kill.victim.shipTypeID }]
        : shipsIn(kill, id, field),
      pilots: pilots(kill),
    });
  }
  return rows;
}

/** 这些行要显示名字的实体 ID（受害者的角色和军团、该实体出手的角色） */
export const recentNameIds = (rows: RecentRow[]): number[] => [
  ...new Set(
    rows.flatMap((row) =>
      [
        row.kill.victim.characterID,
        row.kill.victim.corporationID,
        ...row.mine.map((pilot) => pilot.characterID),
      ].filter((value): value is number => !!value),
    ),
  ),
];

/** 三种筛选下会显示的行用到的名字 ID，样本加载后一次批量解析 */
export const recentNamesForAllModes = (kills: BattleKillmail[], id: number, field: Field) =>
  recentNameIds(
    (['all', 'kills', 'losses'] as const).flatMap((mode) => recentRows(kills, id, field, mode)),
  );
