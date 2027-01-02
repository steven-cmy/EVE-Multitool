/**
 * 副本地图的数据：SDE 收录的站点、任务用到的副本。
 *  - dungeons.json：查询用的清单（站点、任务、种类、名称），全部来自 SDE，另加几间、几座炮台等从客户端数出来的数；
 *  - dungeon-rooms-<0..31>.json：每个副本的房间和摆放物，来自客户端 dungeons.fsdbinary，按 副本编号 % 32 分开放。
 *
 * 客户端没有写、这里推出来的有两样：门通向哪间（linkRooms）、门后的落点（landingOf）。拿不准的都带记号，页面写“推测”。
 * 刷新区有位置、怪群编号、分散距离、警戒距离、是不是一开始就在：怪名、数量、第几波在服务器上，这里没有（两个副本的备注里写了）。同一个编号在几个副本里出现时，刷的是同一群。
 */
import { readLocalized } from './clientTexts.mjs';
import { checkLayout, dictRows, listRows, textAt, TOP } from './fsdBinary.mjs';

export const SHARDS = 32;
export const ROOM_FILES = Array.from({ length: SHARDS }, (_, i) => `dungeon-rooms-${i}.json`);
/** 从来没有取到过客户端数据时写这两样 */
export const EMPTY_LIST = {
  names: [],
  sites: [],
  marks: [],
  missions: [],
  archetypes: [],
  missionDungeons: [],
  counts: [],
};
export const EMPTY_SHARD = { types: [], dungeons: {} };
/** 坐标的单位（米） */
export const UNIT = 10;

/** 没有列名，后面是各列的位置 */
const TABLE = {
  path: 'res:/staticdata/dungeons.fsdbinary',
  layout: '191cc12001f4a94c997ca09257fdd02d',
};
const DUNGEON = { size: 120, gates: 24, rooms: 40, level: 72, entry: 84, faction: 92 };
const GATE = { size: 24, ships: [8, 12], object: 16 };
/** message：标题、正文的文字编号，0 是没有。它在进这一间时弹出（推断：标题多是“Incoming Transmission”，内容写的是所在那一间） */
const ROOM = { size: 104, objects: 40, name: 64, message: [76, 80], grid: [84, 88, 92] };
/**
 * 刷怪的参数（推断：按客户端读取程序里的字段名和数值分布对上的）：
 * aggression 警戒距离（aggressionRange），jitter 分散距离（jitterRadius，HAS_JITTER 说明有没有写），
 * waits 是 entityDelaySpawn、objectTriggerSpawn：摆放物自己要等或要触发才出现。
 * amount 是可采集物的储量（单位数）：矿点、冰矿带逐种加起来和 wiki 写的总数一样；云的这一列是大小，不读。
 * turn 是偏航、俯仰、滚转（度），转法和星系内地图的空间站一样：成排的同一种建筑这样转过去正好首尾相接。
 */
const OBJECT = {
  size: 160,
  triggers: 24,
  aggression: 72,
  jitter: 84,
  waits: [100, 103],
  guard: 104,
  at: [124, 128, 132],
  amount: 136,
  turn: [152, 120, 140],
  type: 148,
};
const HAS_JITTER = 1;
/** 刷怪的触发器（推断，和攻略写的距离对过）；triggered 是 triggerSpawn：要触发才刷，不是一开始就在 */
const TRIGGER = { size: 72, note: 24, group: 52, triggered: 60, kind: 64 };
const HAS_NOTE = 16;
const MIN_DUNGEONS = 5000;

/** 摆放物的种类；写进文件的是序号 */
export const KINDS = [
  'gate',
  'sentry',
  'box',
  'boss',
  'ore',
  'structure',
  'cloud',
  'beacon',
  'unseen',
];
/** SDE 的物品组 → 种类；没有列出的是普通建筑 */
const GROUP_KIND = new Map([
  [366, 'gate'],
  [383, 'sentry'],
  ...[306, 496, 952, 1207, 2009].map((id) => [id, 'box']),
  ...[494, 495].map((id) => [id, 'boss']),
  ...[711, 4918, 4930, 4935, 4937, 4938].map((id) => [id, 'ore']),
  ...[227, 1882, 1971, 4579, 4719].map((id) => [id, 'cloud']),
]);
const ASTEROIDS = 25;
/** 布景：官方分组 Non-Interactable Object，游戏里不能互动。种类仍是普通建筑，另外记一笔 */
const SCENERY = 1975;
/** 副本里会出现的分类：天体、实体、小行星、玩家建筑 */
const CATEGORIES = new Set([2, 11, 25, 65]);
/** 看不见的：定位点、异常和信号本身、镜头和音乐；用信标模型的除外。默认不画，在这里刷怪的照样有刷新区 */
const UNSEEN_GROUPS = new Set([0, 310, 502, 885, 1973, 4055, 4825, 4828]);
const UNSEEN_NAMES = /^invisible |boombox|\bmusic\b/i;
/** 客户端里的一个空模型，什么也不画 */
const EMPTY_MODEL = /\/trigbeacon01\./i;
const BEACON_HULL = 'beacon';
/** 能画成模型的种类：不会动、样子确定的摆放物 */
export const MODELLED = new Set(['gate', 'sentry', 'box', 'boss', 'structure', 'beacon']);
/** 加速门送到这种信标旁边 */
const BEACON = 10124;
/** 离落点超过 1,000 公里的（多半是布景，个别是摆错的）不要 */
const FAR = 1e6;

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth'];
/** 做副本的人写的备注里的第几波：“Wave 2”“Second Wave”；没有写是 0 */
export function waveIn(note) {
  const [, number, word] = /\bwave (\d+)|\b(\w+) wave\b/i.exec(note) ?? [];
  return number ? Number(number) : ORDINALS.indexOf(word?.toLowerCase()) + 1;
}

/** 副本编号 → { level, factionID, entry, ships, rooms }；只留 `wanted` 里的 */
export function parseDungeons(data, wanted, layout = TABLE.layout) {
  checkLayout(data, { path: TABLE.path, layout });
  const int = (at) => data.readInt32LE(at);
  const out = new Map();
  let total = 0;
  for (const row of dictRows(data, TOP, DUNGEON.size)) {
    total += 1;
    const id = int(row);
    if (!wanted.has(id)) continue;
    const ships = new Map(
      [...listRows(data, row + DUNGEON.gates, GATE.size)].map((at) => [
        int(at + GATE.object),
        GATE.ships.map((column) => int(at + column)).filter(Boolean),
      ]),
    );
    const rooms = [...dictRows(data, row + DUNGEON.rooms, ROOM.size)].map((at) => ({
      id: int(at),
      name: textAt(data, at + ROOM.name).trim(),
      message: ROOM.message.map((column) => int(at + column)),
      grid: ROOM.grid.map((column) => int(at + column)),
      objects: [...dictRows(data, at + ROOM.objects, OBJECT.size)].map((spot) => ({
        id: int(spot),
        type: int(spot + OBJECT.type),
        at: OBJECT.at.map((column) => data.readFloatLE(spot + column)),
        turn: OBJECT.turn.map((column) => data.readFloatLE(spot + column)),
        aggression: Math.round(data.readFloatLE(spot + OBJECT.aggression)),
        jitter: data[spot + OBJECT.guard] & HAS_JITTER ? int(spot + OBJECT.jitter) : 0,
        amount: data.readFloatLE(spot + OBJECT.amount),
        waits: OBJECT.waits.some((column) => data[spot + column] !== 0),
        spawns: [...dictRows(data, spot + OBJECT.triggers, TRIGGER.size)]
          .filter((trigger) => int(trigger + TRIGGER.group) > 0)
          .map((trigger) => ({
            group: int(trigger + TRIGGER.group),
            triggered: data[trigger + TRIGGER.triggered] !== 0,
            wave:
              int(trigger + TRIGGER.kind) & HAS_NOTE
                ? waveIn(textAt(data, trigger + TRIGGER.note))
                : 0,
          })),
      })),
    }));
    out.set(id, {
      level: int(row + DUNGEON.level),
      factionID: int(row + DUNGEON.faction),
      entry: int(row + DUNGEON.entry),
      ships,
      rooms,
    });
  }
  if (total < (wanted.size && MIN_DUNGEONS)) throw new Error(`only ${total} dungeons`);
  return out;
}

export const readDungeons = async (client, wanted) =>
  parseDungeons(await client.read(TABLE.path), wanted);

/** 各间进场提示的文字：编号 → 各语言。没有正文的不算 */
export const readMessages = (client, dungeons) =>
  readLocalized(
    client,
    new Set(
      [...dungeons.values()].flatMap(({ rooms }) =>
        rooms.flatMap(({ message: [title, body] }) => (body ? [title, body].filter(Boolean) : [])),
      ),
    ),
  );
/** 标题开头的“[d]”不知道是什么意思，不要；和英文一样的语言不重复写 */
const cleanText = (text = {}) =>
  Object.fromEntries(
    Object.entries(text)
      .map(([lang, value]) => [
        lang,
        value
          .replace(/^\s*\[d\]\s*/i, '')
          .replaceAll('\r', '')
          .trim(),
      ])
      .filter(([lang, value], _, all) => {
        return value && (lang === 'en' || value !== all.find(([l]) => l === 'en')?.[1]);
      }),
  );
function messageOf([title, body], texts) {
  const text = body ? cleanText(texts?.get(body)) : undefined;
  return text?.en ? [cleanText(texts.get(title)), text] : undefined;
}

const length = (v) => Math.hypot(...v);
const minus = (a, b) => a.map((value, i) => value - b[i]);

/** 房间在格子上的位置：每个方向只留先后次序。客户端里有的隔 5 格、有的隔 300 格，照原样画会挤在一起 */
export function gridOf(rooms) {
  const axes = [0, 1, 2].map((axis) =>
    [...new Set(rooms.map(({ grid }) => grid[axis]))].sort((a, b) => a - b),
  );
  return rooms.map(({ grid }) => grid.map((value, axis) => axes[axis].indexOf(value)));
}

/** “R3”“Room 2”里的数字；“S1”（旁支）这种不算 */
const numberIn = (name) => {
  const found = /^(?:r|rm|room|l|level)?\s*(\d+)$/i.exec(name);
  return found ? Number(found[1]) : undefined;
};

/** 从 `from` 经过全部 `middle` 到 `to`，总路程最短的次序；房间很少，全部试一遍 */
function shortest(from, middle, to, gap) {
  if (!middle.length) return { path: [], long: gap(from, to) };
  let best;
  for (const next of middle) {
    const rest = shortest(
      next,
      middle.filter((room) => room !== next),
      to,
      gap,
    );
    const long = gap(from, next) + rest.long;
    if (!best || long < best.long) best = { path: [next, ...rest.path], long };
  }
  return best;
}

/** 两间之间走一道门的代价：编号倒着走最不像，其次是方向不对、隔得远 */
const COST = { back: 1.2, skip: 0.25, unnumbered: 0.5, turn: 0.35, far: 0.1 };
/** 门离房间中心不到这么远（米）时看不出朝哪边 */
const CENTERED = 500;
/** 房间比这还多的（只有两个 36 间的迷宫）不猜 */
const MOST_ROOMS = 16;

/**
 * 每道门通向哪间，客户端没有写。`rooms` 是 [{ name, spot（格子）, gates: [{ id, at }] }]，返回
 * { order：房间的先后（序号）, to：门的编号 → { room, sure } }。
 *
 * - 每间最多一道门、门比房间少一道时，是一条直线：没有门的那间一定是最后一间。中间只有一间时没有别的可能；
 *   中间有几间时按房间名里的数字排（有数字的 444 个副本，数字最大的都正好是没有门的那间），没有数字就按格子上最近的走。
 * - 只有两间时，第一间的门都通向另一间。
 * - 其余的（岔路）每道门选代价最小的那间，再改动代价最小的几道门，让每一间都走得到。
 */
export function linkRooms(rooms, first) {
  const to = new Map();
  const all = rooms.map((_, i) => i);
  if (rooms.length < 2) return { order: all, to };
  const gap = (a, b) => length(minus(rooms[a].spot, rooms[b].spot));
  const total = rooms.reduce((sum, { gates }) => sum + gates.length, 0);
  const numbers = rooms.map(({ name }, i) => numberIn(name) ?? (i === first ? 0 : undefined));
  const single = rooms.every(({ gates }) => gates.length <= 1);
  if (single && total === rooms.length - 1 && rooms[first].gates.length) {
    const last = all.find((i) => !rooms[i].gates.length);
    const middle = all.filter((i) => i !== first && i !== last);
    const named = new Set(middle.map((i) => numbers[i])).size === middle.length;
    const inside =
      named && middle.every((i) => numbers[i] !== undefined)
        ? middle.sort((a, b) => numbers[a] - numbers[b])
        : middle.length < 8
          ? shortest(first, middle, last, gap).path
          : middle;
    const order = [first, ...inside, last];
    const sure = middle.length < 2;
    order.slice(1).forEach((room, i) => to.set(rooms[order[i]].gates[0].id, { room, sure }));
    return { order, to };
  }
  const byName = (a, b) =>
    rooms[a].name.localeCompare(rooms[b].name, 'en', { numeric: true }) || a - b;
  if (rooms.length > MOST_ROOMS) {
    return { order: [first, ...all.filter((i) => i !== first).sort(byName)], to };
  }

  // 每道门都有去有回的（迷宫那种）编号说明不了先后，只看方向
  const both = total >= 2 * (rooms.length - 1);
  const costOf = (from, room, at) => {
    const way = minus(rooms[room].spot, rooms[from].spot);
    const long = length(way) * length(at);
    const facing = way.reduce((sum, value, axis) => sum + value * at[axis], 0);
    const turn = length(at) >= CENTERED && long ? 1 - facing / long : 1;
    const step = numbers[room] - numbers[from];
    let cost = COST.turn * turn + COST.far * length(way);
    if (!both) {
      cost += Number.isNaN(step)
        ? COST.unnumbered
        : step <= 0
          ? COST.back
          : Math.min(1, COST.skip * (step - 1));
    }
    return cost;
  };
  const doors = all.flatMap((from) => rooms[from].gates.map((gate) => ({ from, ...gate })));
  /** 同一间的几道门尽量通向不同的房间 */
  const free = (door, room) =>
    room !== door.from &&
    (rooms[door.from].gates.length >= rooms.length ||
      !doors.some((other) => other !== door && other.from === door.from && other.room === room));
  for (const door of doors) {
    door.room = all
      .filter((room) => free(door, room))
      .sort((a, b) => costOf(door.from, a, door.at) - costOf(door.from, b, door.at) || a - b)[0];
  }
  const walk = () => {
    const order = [first];
    for (const from of order) {
      for (const door of doors) {
        if (door.from === from && !order.includes(door.room)) order.push(door.room);
      }
    }
    return order;
  };
  let order = walk();
  while (order.length < rooms.length) {
    let best;
    for (const door of doors.filter(({ from }) => order.includes(from))) {
      const was = door.room;
      const before = costOf(door.from, was, door.at);
      for (const room of all) {
        if (order.includes(room) || !free(door, room)) continue;
        door.room = room;
        const extra = costOf(door.from, room, door.at) - before;
        if (walk().length > order.length && (!best || extra < best.extra))
          best = { door, room, extra };
      }
      door.room = was;
    }
    if (!best) break;
    best.door.room = best.room;
    order = walk();
  }
  const sure = (from) => rooms.length === 2 && from === first;
  for (const { id, from, room } of doors)
    if (room !== undefined) to.set(id, { room, sure: sure(from) });
  // 有编号的按编号排，没有编号的（旁支）接在通向它的那间后面；没有门能到的放最后
  const listed = order.filter((i) => i !== first && numbers[i] !== undefined);
  listed.sort((a, b) => numbers[a] - numbers[b]);
  listed.unshift(first);
  for (const i of order) {
    if (listed.includes(i)) continue;
    const before = doors.find(({ from, room }) => room === i && listed.includes(from));
    listed.splice(before ? listed.indexOf(before.from) + 1 : listed.length, 0, i);
  }
  return { order: [...listed, ...all.filter((i) => !order.includes(i)).sort(byName)], to };
}

/**
 * 玩家落在哪。第一间就是副本的入口摆放物，客户端写明了。门后的房间落在信标旁边：
 * 先不算兼做刷怪点的，有几个时取编号最小的（做房间时信标总是先放）。没有信标时没有落点。
 */
export function landingOf(objects, entry) {
  const start = objects.find(({ id }) => id === entry);
  if (start) return { at: start.at, sure: true };
  const beacons = objects.filter(({ type }) => type === BEACON).sort((a, b) => a.id - b.id);
  const quiet = beacons.filter(({ spawns }) => !spawns.length);
  const found = quiet[0] ?? beacons[0];
  return found && { at: found.at, sure: quiet.length === 1 || beacons.length === 1 };
}

const ofGroup = ({ groupID, categoryID }) =>
  GROUP_KIND.get(groupID) ?? (categoryID === ASTEROIDS ? 'ore' : 'structure');
/** `graphic` 是 SDE 的图形记录，没有时只按分组和名称判断 */
function kindWith(type, graphic) {
  if (graphic?.sofHullName === BEACON_HULL) return 'beacon';
  const hidden =
    UNSEEN_GROUPS.has(type.groupID) ||
    UNSEEN_NAMES.test(type.name.en ?? '') ||
    (!graphic?.sofHullName && EMPTY_MODEL.test(graphic?.graphicFile ?? ''));
  return hidden ? 'unseen' : ofGroup(type);
}
export const cleanName = (name) =>
  Object.fromEntries(
    Object.entries(name)
      .map(([lang, text]) => [lang, text.replace(/\s*\((?:do not translate|dnt)\s*\)/i, '').trim()])
      .filter(
        ([lang, text], _, all) =>
          text && (lang === 'en' || text !== all.find(([l]) => l === 'en')?.[1]),
      ),
  );

const withKinds = (types, graphics) =>
  new Map(
    [...types].map(([id, type]) => [
      id,
      {
        ...type,
        kind: kindWith(type, graphics.get(type.graphicID)),
        shaped: !!graphics.get(type.graphicID)?.sofHullName,
      },
    ]),
  );

export function createDungeonsCollector() {
  /** 物品 → { groupID, categoryID, graphicID, radius, volume, name }，只有副本里会出现的分类 */
  const types = new Map();
  const graphics = new Map();
  const sites = [];
  const missions = [];
  const archetypes = [];
  const idOf = (record) => Object.values(record)[0];
  return {
    addType(record, categoryID) {
      if (!CATEGORIES.has(categoryID)) return;
      const { typeID, groupID, graphicID, radius, volume = 0, name = {} } = record;
      types.set(typeID, { groupID, categoryID, graphicID, radius: radius ?? 0, volume, name });
    },
    addGraphic: ({ graphicID, sofHullName, graphicFile }) =>
      graphics.set(graphicID, { sofHullName, graphicFile }),
    addDungeon: (record) => sites.push({ id: idOf(record), ...record }),
    addArchetype: (record) => archetypes.push([idOf(record), record.title]),
    addMission(record) {
      const { killMission: kill, missionRewards: rewards, name } = record;
      if (kill?.dungeonID && name) missions.push({ id: idOf(record), name, kill, rewards });
    },
    /** 要从客户端读哪些副本 */
    wanted: () =>
      new Set([...sites.map(({ id }) => id), ...missions.map(({ kill }) => kill.dungeonID)]),
    /**
     * `texts` 是 readMessages 的结果；没有取到时各间都没有进场提示。
     * `titles`：副本 → wiki 里这一版的标题（spawns.json 的 title）
     */
    finish: (parsed, texts, titles) =>
      build({
        types: withKinds(types, graphics),
        sites,
        missions,
        archetypes,
        parsed,
        texts,
        titles,
      }),
  };
}

/** 做副本的人自己用的名称，给玩家看没有意义：gs6_wreck_environment_asset */
const DEV_NAMES = /_|\bhax\b/i;

/**
 * 同名的几个副本怎么区分：[[副本, 名称序号, wiki 的标题 或 只有这一版才有的建筑、星门的名称], …]。
 * 同组里有重复的不用，两样都没有的不写，页面再用数量或编号区分。`groups`：[[名称序号, 副本[]]]。
 */
export function marksOf(groups, thingsOf, titles = new Map()) {
  return groups.flatMap(([name, all]) => {
    const ids = [...new Set(all)];
    if (ids.length < 2) return [];
    const things = new Map(ids.map((id) => [id, thingsOf(id)]));
    return ids.flatMap((id) => {
      const others = ids.filter((other) => other !== id);
      const title = titles.get(id);
      if (title && !others.some((other) => titles.get(other) === title)) return [[id, name, title]];
      // 几种语言里都不能和别的版本重名
      const taken = new Set(
        others.flatMap((other) =>
          things.get(other).flatMap((thing) => Object.entries(thing.name).map(String)),
        ),
      );
      const [own] = things
        .get(id)
        .filter(
          (thing) =>
            thing.name.en &&
            !DEV_NAMES.test(thing.name.en) &&
            !Object.entries(thing.name).some((n) => taken.has(`${n}`)),
        )
        .sort((a, b) => b.radius - a.radius || a.typeID - b.typeID);
      return own ? [[id, name, own.name]] : [];
    });
  });
}

function build({ types, sites, missions, archetypes, parsed, texts, titles }) {
  const shards = ROOM_FILES.map(() => ({ types: [], dungeons: {} }));
  const seen = shards.map(() => new Map());
  /** 副本编号 → [几间, 几道门, 几座炮台, 几个箱子, 几处刷新区] */
  const counts = new Map();
  for (const [id, dungeon] of [...parsed].sort((a, b) => a[0] - b[0])) {
    const shard = shards[id % SHARDS];
    const known = seen[id % SHARDS];
    const typeIndex = (typeID) => {
      if (!known.has(typeID)) {
        const type = types.get(typeID);
        const row = [
          typeID,
          KINDS.indexOf(type.kind),
          Math.round(type.radius),
          cleanName(type.name),
          // 有船体配方的才有模型；布景最后多一个 1
          ...(type.kind === 'structure' && type.groupID === SCENERY
            ? [type.shaped ? type.graphicID : 0, 0, 1]
            : MODELLED.has(type.kind) && type.shaped
              ? [type.graphicID]
              : []),
          // 可采集的没有模型，多写一单位多少立方米
          ...(type.kind === 'ore' ? [0, type.volume] : []),
        ];
        known.set(typeID, shard.types.push(row) - 1);
      }
      return known.get(typeID);
    };
    const { rooms, tally } = roomsOf(dungeon, types, typeIndex, texts);
    shard.dungeons[id] = rooms;
    counts.set(id, tally);
  }

  const names = [];
  const nameIndex = new Map();
  const indexOf = (name) => {
    const clean = cleanName(name);
    const key = JSON.stringify(clean);
    if (!nameIndex.has(key)) nameIndex.set(key, names.push(clean) - 1);
    return nameIndex.get(key);
  };
  const ordered = (rows) => rows.sort((a, b) => a[0] - b[0]);
  const siteRows = ordered(
    sites
      .filter(({ id }) => parsed.has(id))
      .map(({ id, name, archetypeID, factionID, description }) => [
        id,
        indexOf(name),
        archetypeID ?? 0,
        factionID ?? 0,
        parsed.get(id).level,
        // 描述里写了“(6 of 10)”的才有 DED 评级；客户端的难度最高只到 5
        Number(/(\d+) ?(?:of|\/) ?10\b/.exec(description?.en ?? '')?.[1] ?? 0),
        // 只有中文名写了异常的等级，1 到 10：“天使避难所（难度9）”
        Number(/难度\s*(\d+)/.exec(name.zh ?? '')?.[1] ?? 0),
      ]),
  );
  const unique = new Map();
  for (const { id, name, kill, rewards } of missions) {
    if (!parsed.has(kill.dungeonID)) continue;
    const pay = (reward) =>
      reward ? [reward.rewardTypeID ?? 0, reward.rewardQuantity ?? 0] : [0, 0];
    const row = [
      indexOf(name),
      kill.dungeonID,
      kill.objectiveTypeID ?? 0,
      kill.objectiveTypeID ? kill.objectiveQuantity || 1 : 0,
      ...pay(rewards?.reward),
      ...pay(rewards?.bonusReward),
      rewards?.bonusTimeInterval ?? 0,
    ];
    // 不同代理人给的同一个任务有好几条记录，内容相同的只留一条
    const key = row.join();
    if (!unique.has(key)) unique.set(key, [id, ...row]);
  }
  const used = new Set(siteRows.map((row) => row[2]));
  /** 看得见的建筑和星门 */
  const thingsOf = (id) => {
    const shard = shards[id % SHARDS];
    const seenTypes = new Set(
      shard.dungeons[id].flatMap(({ items, gates = [] }) =>
        [...items, ...gates].map(([type]) => type),
      ),
    );
    return [...seenTypes]
      .map((type) => shard.types[type])
      .filter(([, kind]) => KINDS[kind] === 'gate' || KINDS[kind] === 'structure')
      .map(([typeID, , radius, name]) => ({ typeID, radius, name }));
  };
  const sameName = (rows) => {
    const groups = new Map();
    // 按英文名分组，和页面一样；个别副本只有别的语言的名称不同
    for (const [name, id] of rows) {
      const { en } = names[name];
      groups.set(en, [...(groups.get(en) ?? []), [name, id]]);
    }
    return [...groups.values()].map((group) => [group[0][0], group.map(([, id]) => id)]);
  };
  const groups = [
    ...sameName(siteRows.map(([id, name]) => [name, id])),
    ...sameName([...unique.values()].map(([, name, id]) => [name, id])),
  ];
  return {
    list: {
      names,
      /** [副本, 名称序号, 种类, 势力, 难度, DED 评级（没有是 0）, 异常等级（没有是 0）] */
      sites: siteRows,
      marks: marksOf(groups, thingsOf, titles),
      /** [任务, 名称序号, 副本, 要交的物品, 数量, 奖励, 数量, 限时奖励, 数量, 限时（分钟）]；没有的是 0，29 是 ISK */
      missions: ordered([...unique.values()]),
      archetypes: ordered(archetypes.filter(([id, title]) => used.has(id) && title)),
      /** 任务用的副本：[副本, 敌人的势力, 任务等级]；势力 500021 是“未知” */
      missionDungeons: ordered(
        [...new Set([...unique.values()].map((row) => row[2]))].map((id) => [
          id,
          parsed.get(id).factionID,
          parsed.get(id).level,
        ]),
      ),
      /** [副本, 几间, 几道门, 几座炮台, 几个箱子, 几处刷新区] */
      counts: ordered([...counts].map(([id, tally]) => [id, ...tally])),
    },
    shards,
  };
}

function roomsOf({ entry, ships, rooms }, types, typeIndex, texts) {
  const spots = gridOf(rooms);
  const gatesIn = ({ objects }) => objects.filter(({ type }) => kindOfType(types, type) === 'gate');
  const first = Math.max(
    0,
    rooms.findIndex(({ objects }) => objects.some(({ id }) => id === entry)),
  );
  const { order, to } = linkRooms(
    rooms.map((room, i) => ({ name: room.name, spot: spots[i], gates: gatesIn(room) })),
    first,
  );
  // 有两间在同一格时，改成按先后排成一列
  const crowded = new Set(spots.map(String)).size < rooms.length;
  const place = new Map(order.map((room, i) => [room, i]));
  const tally = [rooms.length, 0, 0, 0, 0];
  const out = order.map((index) => {
    const { name, message, objects } = rooms[index];
    const said = messageOf(message, texts);
    const landing = landingOf(objects, entry);
    const origin = landing?.at ?? [0, 0, 0];
    const units = (at) => at.map((value) => Math.round(value / UNIT) + 0);
    const near = objects.filter(
      ({ at }) => at.every(Number.isFinite) && length(minus(at, origin)) <= FAR,
    );
    const items = new Map();
    const gates = [];
    /** 物品序号 → 依次几个的朝向；加速门单独放 */
    const turns = new Map();
    const gateTurns = [];
    /** 物品序号 → 依次几个的储量，只有可采集的 */
    const amounts = new Map();
    const spawns = new Map();
    for (const object of near.sort((a, b) => a.id - b.id)) {
      const at = units(object.at);
      if (object.spawns.length) {
        const key = at.join();
        if (!spawns.has(key)) spawns.set(key, []);
        spawns.get(key).push(object);
      }
      const kind = kindOfType(types, object.type);
      if (!kind) continue;
      if (kind === 'gate') {
        const link = to.get(object.id);
        const room = link ? place.get(link.room) : -1;
        gates.push([
          typeIndex(object.type),
          ...at,
          room,
          link?.sure ? 1 : 0,
          ...(ships.get(object.id) ?? []),
        ]);
        gateTurns.push(...turnOf(object));
        tally[1] += 1;
        continue;
      }
      if (kind === 'sentry') tally[2] += 1;
      if (kind === 'box') tally[3] += 1;
      const index = typeIndex(object.type);
      if (!items.has(index)) {
        items.set(index, [index]);
        turns.set(index, []);
      }
      items.get(index).push(...at);
      if (kind === 'ore') amounts.set(index, [...(amounts.get(index) ?? []), amountOf(object)]);
      turns.get(index).push(...(MODELLED.has(kind) ? turnOf(object) : []));
    }
    tally[4] += spawns.size;
    return {
      ...(name && { name }),
      /** 进场提示：[标题, 正文]，各语言 */
      ...(said && { message: said }),
      spot: crowded ? [place.get(index), 0, 0] : spots[index],
      ...(landing && { landing: units(landing.at) }),
      ...(landing && !landing.sure && { guess: 1 }),
      /** [物品序号, x, y, z, 通向第几间（-1 是不知道）, 1 = 确定, 允许进入的舰船清单…] */
      ...(gates.length && { gates }),
      /**
       * spawns：[x, y, z, 几个触发器, 各自的怪群编号…]；
       * spawnInfo 一一对应：[警戒距离, 分散距离（米）, 一开始就在的几群, 触发后才刷的几群, 看不出来的几群, 备注里写的第几波…]
       */
      ...(spawns.size && {
        spawns: [...spawns].map(([key, hosts]) => {
          const groups = hosts.flatMap(({ spawns: all }) => all.map(({ group }) => group));
          return [...key.split(',').map(Number), groups.length, ...groups];
        }),
        spawnInfo: [...spawns.values()].map(spawnInfo),
      }),
      /** [物品序号, x, y, z, x, y, z, …] */
      items: [...items.values()],
      /** 先是 gates，再依次是 items 的每一行：[偏航, 俯仰, 滚转, …]（度）；都没有转的写 0 */
      turns: [gateTurns, ...turns.values()].map((row) => (row.some(Boolean) ? row : 0)),
      /** 和 items 一一对应：依次几个的储量（单位数，0 是没有写）；不能采集的写 0 */
      ...(amounts.size && { amounts: [...items.keys()].map((index) => amounts.get(index) ?? 0) }),
    };
  });
  return { rooms: out, tally };
}

/** 留一位小数，先各自取整再加会和总数差几个；个别写的是 0 或负数，当作没有写 */
const amountOf = ({ amount }) => (amount > 0 ? Math.round(amount * 10) / 10 : 0);
const kindOfType = (types, id) => types.get(id)?.kind;
/** 一圈以内，留一位小数；个别写的是好几圈 */
const turnOf = ({ turn = [0, 0, 0] }) =>
  turn.map((value) => (Number.isFinite(value) ? Math.round((value % 360) * 10) / 10 + 0 : 0));

/** 一处刷怪点的参数；有几个摆放物在同一处时距离取最大的 */
function spawnInfo(hosts) {
  const all = hosts.flatMap(({ spawns, waits }) => spawns.map((spawn) => ({ ...spawn, waits })));
  const count = (test) => all.filter(test).length;
  const most = (key) => Math.max(0, ...hosts.map((host) => host[key]).filter(Number.isFinite));
  const waves = all.filter(({ wave }) => wave).map(({ wave }) => wave);
  return [
    most('aggression'),
    most('jitter'),
    count(({ triggered, waits }) => !triggered && !waits),
    count(({ triggered }) => triggered),
    // 怪本身不用触发，摆放物却要等或要触发才出现：攻略里两种说法都有
    count(({ triggered, waits }) => !triggered && waits),
    ...[...new Set(waves)].sort((a, b) => a - b),
  ];
}
