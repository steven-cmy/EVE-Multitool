import type { Localized } from '@/core/sde/types';
import { distance, type Vec3 } from '@/shared/orbit/camera';

/** public/sde/dungeons.json，由 scripts/dungeons.mjs 生成；每一列的意思写在那里，没有的是 0 */
export interface DungeonsFile {
  /** 房间数据来自哪个版本的客户端；0 是从来没有取到过 */
  client: number;
  names: Localized[];
  sites: [id: number, name: number, kind: number, faction: number, level: number, ded: number][];
  missions: [
    id: number,
    name: number,
    dungeon: number,
    item: number,
    count: number,
    reward: number,
    rewardCount: number,
    bonus: number,
    bonusCount: number,
    minutes: number,
  ][];
  archetypes: [id: number, name: Localized][];
  missionDungeons: [id: number, faction: number, level: number][];
  counts: [
    id: number,
    rooms: number,
    gates: number,
    sentries: number,
    boxes: number,
    spawns: number,
  ][];
}
/** public/sde/dungeon-rooms-<n>.json */
export interface RoomsFile {
  client: number;
  types: [typeID: number, kind: number, radius: number, name: Localized][];
  dungeons: Record<string, RoomRow[]>;
}
export interface RoomRow {
  name?: string;
  spot: number[];
  landing?: number[];
  guess?: 1;
  gates?: number[][];
  spawns?: number[][];
  items: number[][];
}
/** 和 scripts/dungeons.mjs 的 SHARDS、UNIT、KINDS 一致，有测试对照 */
export const SHARDS = 32;
export const UNIT = 10;
export const ITEM_KINDS = ['gate', 'sentry', 'box', 'boss', 'ore', 'structure', 'cloud'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
/** 图上能开关的种类，也是列表里的顺序 */
export const KINDS = [
  'gate',
  'spawn',
  'sentry',
  'box',
  'boss',
  'ore',
  'structure',
  'cloud',
] as const;
export type Kind = (typeof KINDS)[number];

export interface Counts {
  rooms: number;
  gates: number;
  sentries: number;
  boxes: number;
  spawns: number;
}
export interface Site {
  id: number;
  name: Localized;
  /** SDE 的 archetypes */
  kind: number;
  /** 0 = SDE 没有写 */
  factionID: number;
  /** 1 到 5；0 = 没有写 */
  level: number;
  /** DED 评级 1 到 10；0 = 没有 */
  ded: number;
  counts: Counts;
}
export interface Goods {
  typeID: number;
  count: number;
}
export interface Mission {
  id: number;
  name: Localized;
  dungeonID: number;
  factionID: number;
  level: number;
  counts: Counts;
  /** 要交的物品 */
  item?: Goods;
  /** 只有个别任务写明；没有写的由代理人按等级和声望算 */
  reward?: Goods;
  bonus?: Goods & { minutes: number };
}
export interface DungeonList {
  client: number;
  sites: Site[];
  siteByID: ReadonlyMap<number, Site>;
  missions: Mission[];
  /** 种类 → 官方名称；个别种类没有 */
  kinds: ReadonlyMap<number, Localized>;
}

/** SDE 里的“未知”势力 */
const UNKNOWN_FACTION = 500021;
const NO_COUNTS: Counts = { rooms: 0, gates: 0, sentries: 0, boxes: 0, spawns: 0 };
const factionOf = (id: number) => (id === UNKNOWN_FACTION ? 0 : id);
const goods = (typeID: number, count: number): Goods | undefined =>
  typeID ? { typeID, count } : undefined;

export function buildList(file: DungeonsFile): DungeonList {
  const counts = new Map(
    file.counts.map(([id, rooms, gates, sentries, boxes, spawns]) => [
      id,
      { rooms, gates, sentries, boxes, spawns },
    ]),
  );
  const about = new Map(file.missionDungeons.map(([id, ...rest]) => [id, rest]));
  const sites = file.sites.map(([id, name, kind, faction, level, ded]): Site => ({
    id,
    name: file.names[name]!,
    kind,
    factionID: factionOf(faction),
    // 三神裔入侵的几处写的是 9，不在 1 到 5 里
    level: level <= 5 ? level : 0,
    ded,
    counts: counts.get(id) ?? NO_COUNTS,
  }));
  return {
    client: file.client,
    sites,
    siteByID: new Map(sites.map((site) => [site.id, site])),
    missions: file.missions.map((row): Mission => {
      const [id, name, dungeonID, item, count, reward, rewardCount, bonus, bonusCount, minutes] =
        row;
      const [faction = 0, level = 0] = about.get(dungeonID) ?? [];
      const extra = goods(bonus, bonusCount);
      return {
        id,
        name: file.names[name]!,
        dungeonID,
        factionID: factionOf(faction),
        level,
        counts: counts.get(dungeonID) ?? NO_COUNTS,
        item: goods(item, count),
        reward: goods(reward, rewardCount),
        bonus: extra && { ...extra, minutes },
      };
    }),
    kinds: new Map(file.archetypes),
  };
}

interface Placed {
  /** 整个副本里不重复 */
  id: number;
  at: Vec3;
  /** 离落点多远（米），算到物体表面；没有落点时没有 */
  away?: number;
}
export interface Item extends Placed {
  kind: ItemKind;
  typeID: number;
  name: Localized;
}
export interface Gate extends Item {
  kind: 'gate';
  /** 通向第几间（从 0 数）；没有时不知道 */
  to?: number;
  /** 不是推测 */
  sure: boolean;
  /** 允许进入的舰船清单（SDE typeLists） */
  ships: number[];
}
export interface Spawn extends Placed {
  kind: 'spawn';
  /** 这一间的第几处，从 1 数，离落点近的在前 */
  number: number;
}
export interface Room {
  index: number;
  /** 做副本的人写的名字，例如 R3，只有英文 */
  name: string;
  /** 在格子上的位置 */
  spot: Vec3;
  landing?: { at: Vec3; sure: boolean };
  gates: Gate[];
  spawns: Spawn[];
  /** 其余的摆放物 */
  items: Item[];
}
export type Thing = Gate | Spawn | Item;

export const thingsIn = ({ gates, spawns, items }: Room): Thing[] => [
  ...gates,
  ...spawns,
  ...items,
];

const spotOf = (row: readonly number[], from: number): Vec3 => [
  row[from]! * UNIT,
  row[from + 1]! * UNIT,
  row[from + 2]! * UNIT,
];
const byAway = (a: Placed, b: Placed) => (a.away ?? 0) - (b.away ?? 0) || a.id - b.id;

/** 一个副本的全部房间；没有这个副本时是 undefined */
export function buildRooms(file: RoomsFile, dungeonID: number): Room[] | undefined {
  let id = 0;
  return file.dungeons[dungeonID]?.map((row, index): Room => {
    const landing = row.landing && spotOf(row.landing, 0);
    /** 加速门、建筑的半径不小，游戏里显示的距离是到表面的 */
    const place = (at: Vec3, radius = 0): Placed => ({
      id: ++id,
      at,
      away: landing && Math.max(0, distance(at, landing) - radius),
    });
    const item = (type: number, at: Vec3): Item => {
      const [typeID, kind, radius, name] = file.types[type]!;
      return { ...place(at, radius), kind: ITEM_KINDS[kind]!, typeID, name };
    };
    const gates = (row.gates ?? []).map((gate): Gate => {
      const [type, , , , to, sure, ...ships] = gate;
      return {
        ...item(type!, spotOf(gate, 1)),
        kind: 'gate',
        to: to! >= 0 ? to : undefined,
        sure: sure === 1,
        ships,
      };
    });
    const spawns = (row.spawns ?? [])
      .map((spawn) => place(spotOf(spawn, 0)))
      .sort(byAway)
      .map((spawn, i): Spawn => ({ ...spawn, kind: 'spawn', number: i + 1 }));
    const items = row.items.flatMap(([type, ...spots]) =>
      Array.from({ length: spots.length / 3 }, (_, i) => item(type!, spotOf(spots, i * 3))),
    );
    return {
      index,
      name: row.name ?? '',
      spot: row.spot as unknown as Vec3,
      landing: landing && { at: landing, sure: !row.guess },
      gates: gates.sort(byAway),
      spawns,
      items: items.sort(byAway),
    };
  });
}

/** 任务物品会在哪里：只有一个箱子时很可能就在里面；一个都没有时多半是打掉目标后掉的 */
export type ItemPlace = { kind: 'likely' | 'candidates' | 'drop'; ids: number[] };
export function itemPlace(rooms: readonly Room[]): ItemPlace {
  const ids = rooms.flatMap(({ items }) =>
    items.filter(({ kind }) => kind === 'box' || kind === 'boss').map(({ id }) => id),
  );
  return { kind: ids.length === 0 ? 'drop' : ids.length === 1 ? 'likely' : 'candidates', ids };
}
