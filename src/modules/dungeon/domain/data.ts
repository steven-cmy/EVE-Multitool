import type { Localized } from '@/core/sde/types';
import { distance, type Vec3 } from '@/shared/orbit/camera';
import { type Turn, turnOf } from '@/shared/orbit/turn';

/** public/sde/dungeons.json，由 scripts/dungeons.mjs 生成；每一列的意思写在那里，没有的是 0 */
export interface DungeonsFile {
  /** 房间数据来自哪个版本的客户端；0 是从来没有取到过 */
  client: number;
  names: Localized[];
  sites: [
    id: number,
    name: number,
    kind: number,
    faction: number,
    level: number,
    ded: number,
    anomaly?: number,
  ][];
  /** 同名的几个副本怎么区分；旧文件没有 */
  marks?: [id: number, name: number, mark: string | Localized][];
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
    /** 刷怪点，列表里不用 */
    spawns: number,
  ][];
}
/** 进场提示，客户端里的原文，带游戏的标签；标题可能是空的 */
export type Message = [title: Localized, body: Localized];
/** public/sde/dungeon-rooms-<n>.json */
export interface RoomsFile {
  client: number;
  /** 有模型的多写一个外观；可采集的外观是 0，再写一单位多少立方米；布景最后是 1 */
  types: [
    typeID: number,
    kind: number,
    radius: number,
    name: Localized,
    graphicID?: number,
    volume?: number,
    scenery?: number,
  ][];
  dungeons: Record<string, RoomRow[]>;
}
export interface RoomRow {
  name?: string;
  message?: Message;
  spot: number[];
  landing?: number[];
  guess?: 1;
  gates?: number[][];
  /**
   * 刷怪点：[x, y, z, 几群, 怪群编号……]，按客户端的触发器推断。图上只画位置，不写是哪群怪，也不用
   * spawns.json 里配上的 `spawn`：哪一群刷在哪一处大多不知道，配上的那些里，三分之二只是因为那一间只有一处。
   * 所以怪只归到房间，距离只写 wiki 写的。配对脚本（scripts/dungeon-wiki/match.mjs）留着，等有准确的来源再用。
   */
  spawns?: number[][];
  /**
   * 和 spawns 一一对应：[警戒距离, 分散距离（米）, 一开始就在的几群, 触发后才刷的几群, 看不出来的几群,
   * 客户端备注里写的第几波……]；旧文件没有
   */
  spawnInfo?: number[][];
  items: number[][];
  /** 先是 gates，再依次是 items 的每一行：[偏航, 俯仰, 滚转, …]（度），都没有转的是 0；旧文件没有 */
  turns?: (number[] | 0)[];
  /** 和 items 一一对应：可采集物依次几个的储量（单位数，0 是没有写）；没有可采集物时、旧文件里没有这一项 */
  amounts?: (number[] | 0)[];
}
/** 和 scripts/dungeons.mjs 的 SHARDS、UNIT、KINDS 一致，有测试对照 */
export const SHARDS = 32;
export const UNIT = 10;
export const ITEM_KINDS = [
  'gate',
  'sentry',
  'box',
  'boss',
  'ore',
  'structure',
  'cloud',
  'beacon',
  'unseen',
] as const;
/** 布景在文件里是普通建筑，另有记号 */
export type ItemKind = (typeof ITEM_KINDS)[number] | 'scenery';
/** 图上能开关的种类，也是列表里的顺序 */
export const KINDS = [
  'gate',
  'sentry',
  'box',
  'boss',
  'spawn',
  'beacon',
  'ore',
  'structure',
  'scenery',
  'cloud',
  'unseen',
] as const;
export type Kind = (typeof KINDS)[number];

export interface Counts {
  rooms: number;
  gates: number;
  sentries: number;
  boxes: number;
}
export interface Site {
  id: number;
  name: Localized;
  /** SDE 的 archetypes */
  kind: number;
  /** 0 = SDE 没有写 */
  factionID: number;
  /** 1 到 5；0 = 没有写；三神裔入侵的几处写的是 9，不在这个刻度里 */
  level: number;
  /** DED 评级 1 到 10；0 = 没有 */
  ded: number;
  /** 异常等级 1 到 10，只有中文名里写着；0 = 没有 */
  anomaly: number;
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
  /** “副本编号 英文名” → 和同名的其他副本的区别 */
  marks: ReadonlyMap<string, string | Localized>;
  /** 种类 → 官方名称；个别种类没有 */
  kinds: ReadonlyMap<number, Localized>;
}

/** SDE 里的“未知”势力 */
const UNKNOWN_FACTION = 500021;
const NO_COUNTS: Counts = { rooms: 0, gates: 0, sentries: 0, boxes: 0 };
const factionOf = (id: number) => (id === UNKNOWN_FACTION ? 0 : id);
const goods = (typeID: number, count: number): Goods | undefined =>
  typeID ? { typeID, count } : undefined;

export function buildList(file: DungeonsFile): DungeonList {
  const counts = new Map(
    file.counts.map(([id, rooms, gates, sentries, boxes]) => [
      id,
      { rooms, gates, sentries, boxes },
    ]),
  );
  const about = new Map(file.missionDungeons.map(([id, ...rest]) => [id, rest]));
  const sites = file.sites.map(([id, name, kind, faction, level, ded, anomaly = 0]): Site => ({
    id,
    name: file.names[name]!,
    kind,
    factionID: factionOf(faction),
    level,
    ded,
    anomaly,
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
    marks: new Map(file.marks?.map(([id, name, mark]) => [`${id} ${file.names[name]!.en}`, mark])),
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
/** 摆放物 */
export interface Item extends Placed {
  kind: ItemKind;
  typeID: number;
  name: Localized;
  /** 能画成模型的：外观、半径（米）和朝向 */
  model?: { graphicID: number; radius: number; rotation: Turn };
  /** 可采集的：储量（单位数，0 是未知）和一单位多少立方米；旧文件没有 */
  reserve?: { units: number; volume: number };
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
/** 可能刷怪的位置；不知道是哪群怪。后面几样旧文件没有 */
export interface Spawn extends Placed {
  kind: 'spawn';
  /** 警戒距离、分散距离（米），按客户端的字段名推断；0 是没有写 */
  aggression?: number;
  jitter?: number;
  /** 几群一开始就在、几群触发后才刷、几群看不出来 */
  entries?: { initial: number; later: number; unclear: number };
  /** 客户端备注里写的第几波 */
  waves?: number[];
}
export type Thing = Gate | Item | Spawn;
export interface Room {
  index: number;
  /** 做副本的人写的名字，例如 R3，只有英文 */
  name: string;
  /** 没有的不写 */
  message?: Message;
  /** 在格子上的位置 */
  spot: Vec3;
  /** beacon：这一点上就是一个信标，真正的落点在它附近 */
  landing?: { at: Vec3; sure: boolean; beacon: boolean };
  gates: Gate[];
  spawns: Spawn[];
  /** 其余的摆放物 */
  items: Item[];
}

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
/** 几样东西是不是摆在同一点 */
export const samePlace = (a: Vec3, b: Vec3) => a.every((value, axis) => value === b[axis]);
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
    /** `line`、`nth`：朝向写在 turns 的第几行、第几个 */
    const item = (type: number, at: Vec3, line: number, nth: number): Item => {
      const [typeID, kind, radius, name, graphicID, volume, scenery] = file.types[type]!;
      const turns = row.turns?.[line] || [];
      const [yaw = 0, pitch = 0, roll = 0] = turns.slice(nth * 3);
      return {
        ...place(at, radius),
        kind: scenery ? 'scenery' : ITEM_KINDS[kind]!,
        typeID,
        name,
        ...(graphicID && { model: { graphicID, radius, rotation: turnOf(yaw, pitch, roll) } }),
        ...(volume && { reserve: { units: (row.amounts?.[line - 1] || [])[nth] ?? 0, volume } }),
      };
    };
    const gates = (row.gates ?? []).map((gate, i): Gate => {
      const [type, , , , to, sure, ...ships] = gate;
      return {
        ...item(type!, spotOf(gate, 1), 0, i),
        kind: 'gate',
        to: to! >= 0 ? to : undefined,
        sure: sure === 1,
        ships,
      };
    });
    const spawns = (row.spawns ?? []).map((spawn, i): Spawn => {
      const placed = { ...place(spotOf(spawn, 0)), kind: 'spawn' as const };
      const info = row.spawnInfo?.[i];
      if (!info) return placed;
      const [aggression, jitter, initial = 0, later = 0, unclear = 0, ...waves] = info;
      return { ...placed, aggression, jitter, entries: { initial, later, unclear }, waves };
    });
    const items = row.items.flatMap(([type, ...spots], line) =>
      Array.from({ length: spots.length / 3 }, (_, i) =>
        item(type!, spotOf(spots, i * 3), line + 1, i),
      ),
    );
    return {
      index,
      name: row.name ?? '',
      message: row.message,
      spot: row.spot as unknown as Vec3,
      landing: landing && {
        at: landing,
        sure: !row.guess,
        beacon: items.some(({ kind, at }) => kind === 'beacon' && samePlace(at, landing)),
      },
      gates: gates.sort(byAway),
      spawns: spawns.sort(byAway),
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
