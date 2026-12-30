/**
 * SDE 和 ESI 都没有的客户端数据：地标在二维星图上的位置，每条小行星带的矿石，物品被击毁后留下哪种残骸。
 *
 * 文件从 CCP 的下载服务器取，只取要用的三个。格式没有文档，用文件开头结构说明的哈希把关：
 * 变了就抛错，由调用方决定用什么代替，不猜。
 */
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { parseResourceIndex } from './model-preview/resources.mjs';

const base = (value, fallback) => (value || fallback).replace(/\/+$/, '');
// 两个地址主要给测试用（指向假服务器）
const BINARIES = base(process.env.EVE_BINARIES_BASE, 'https://binaries.eveonline.com');
const RESOURCES = base(process.env.EVE_RESOURCES_BASE, 'https://resources.eveonline.com');
const HEADERS = { 'User-Agent': 'EVE-Multitool SDE index' };
const TIMEOUT_MS = 60_000;
const ATTEMPTS = 3;

const LANDMARKS = {
  path: 'res:/staticdata/landmarks.static',
  layout: '0def6fb5a2ba0eaf631a6ffae3dc25797e41185fefe18db5d553019ae5c11895',
};
const BELTS = {
  path: 'res:/staticdata/asteroidcountbytypeidbeltid.static',
  layout: '9789e710df43c398d57f754fb488c1f76b5b2f26f1ac9100875e20d0bf5d9f7a',
};
/** 前 16 字节是结构指纹；没有列名，记录 152 字节，第 140 字节是残骸 typeID */
const TYPES = {
  path: 'res:/staticdata/types.fsdbinary',
  layout: '4f25d0f64115864bd8c4f58da09c1758',
  size: 152,
  wreck: 140,
};
/** 少于这些就当作没读对 */
const MIN_LANDMARKS = 40;
const MIN_BELTS = 35_000;
const MIN_WRECKS = 5_000;

async function download(url) {
  for (let attempt = 1; ; attempt += 1) {
    let status;
    try {
      const response = await fetch(url, {
        headers: HEADERS,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      if (!response.ok) throw new Error(`HTTP ${status} for ${url}`);
      const data = Buffer.from(await response.arrayBuffer());
      return data[0] === 0x1f && data[1] === 0x8b ? gunzipSync(data) : data;
    } catch (error) {
      // 4xx 再试也一样
      if (attempt === ATTEMPTS || (status >= 400 && status < 500)) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
}

/** 打开某个版本的客户端，按 `res:/` 路径读文件 */
export async function openClient(build) {
  const manifest = (await download(`${BINARIES}/eveonline_${build}.txt`)).toString('utf8');
  const entry = manifest
    .split('\n')
    .find((line) => line.toLowerCase().startsWith('app:/resfileindex.txt,'));
  if (!entry) throw new Error('resfileindex.txt is not in the client manifest');
  const index = parseResourceIndex(
    (await download(`${BINARIES}/${entry.split(',')[1]}`)).toString('utf8'),
  );
  return {
    read(path) {
      const file = index.get(path)?.file;
      if (!file) throw new Error(`${path} is not in the client`);
      return download(`${RESOURCES}/${file}`);
    },
  };
}

/** 跳过开头的结构说明，返回数据从哪里开始 */
export function dataStart(data, layout) {
  const size = data.readUInt32LE(0);
  const found = createHash('sha256')
    .update(data.subarray(4, 4 + size))
    .digest('hex');
  if (found !== layout) throw new Error(`the layout changed (${found})`);
  return 4 + size;
}

/** 索引在末尾的字典：[键, 值的起始位置]。有的字典每条索引 12 字节，后 4 字节用不到 */
export function* dictEntries(data, at, entrySize = 8) {
  const size = data.readUInt32LE(at);
  const foot = at + size - data.readUInt32LE(at + size);
  const count = data.readUInt32LE(foot);
  for (let i = 0; i < count; i += 1) {
    const entry = foot + 4 + i * entrySize;
    yield [data.readUInt32LE(entry), at + 4 + data.readUInt32LE(entry + 4)];
  }
}

/** 地标 ID → [x, y]，单位米，和 SDE 星系的 position2D 是同一套坐标 */
export function parseLandmarks(data, layout = LANDMARKS.layout) {
  const out = new Map();
  for (const [id, at] of dictEntries(data, dataStart(data, layout))) {
    // 固定部分 33 字节，接 8 字节标志位（1 iconID、2 locationID、4 position2d），再接在场字段的偏移
    const flags = data.readUInt32LE(at + 33);
    if (!(flags & 4)) continue;
    const present = [1, 2, 4].filter((bit) => flags & bit).length;
    const table = at + 41;
    const spot = table + present * 4 + data.readUInt32LE(table + (present - 1) * 4);
    out.set(id, [data.readDoubleLE(spot), data.readDoubleLE(spot + 8)]);
  }
  return out;
}

/** 小行星带 ID → [[矿石 typeID, 小行星数], …] */
export function parseBelts(data, layout = BELTS.layout) {
  const out = new Map();
  for (const [belt, at] of dictEntries(data, dataStart(data, layout), 12)) {
    out.set(
      belt,
      [...dictEntries(data, at)].map(([type, spot]) => [type, data.readUInt32LE(spot)]),
    );
  }
  return out;
}

/** 物品 typeID → 残骸 typeID */
export function parseWrecks(data, layout = TYPES.layout) {
  if (data.subarray(0, 16).toString('hex') !== layout) {
    throw new Error('types.fsdbinary has a new layout');
  }
  // 指针从 0x18 算起，0 是没有
  const at = (o) => {
    const to = Number(data.readBigUInt64LE(o));
    return to ? to + 0x18 : 0;
  };
  const count = (o) => Number(data.readBigUInt64LE(o));
  const out = new Map();
  const table = at(0x20);
  for (let k = 0; k < count(table); k++) {
    const bucket = at(table + 8 + 8 * k);
    if (!bucket) continue;
    for (let j = 0; j < count(bucket); j++) {
      const row = bucket + 8 + j * TYPES.size;
      const wreck = data.readUInt32LE(row + TYPES.wreck);
      if (wreck) out.set(data.readUInt32LE(row), wreck);
    }
  }
  return out;
}

export const STATIONS = {
  path: 'res:/staticdata/solarsystemcontent.static',
  layout: 'f139dfbb6c56435ac58bf74b6cdca2cdca13b8efbcdd8d59f57f059ab99349a2',
};
/** 对象的固定部分多长；后面依次是哪些长度不定的字段，数字是标志位，没有数字的总是有 */
const SYSTEM = [
  98,
  {
    descriptionID: 1,
    planets: 0,
    wormholeClassID: 2,
    secondarySun: 4,
    securityClass: 8,
    factionID: 16,
    sunTypeID: 32,
    sunFlareGraphicID: 64,
    star: 128,
    stargates: 0,
    disruptedStargates: 256,
    warpTunnelOverwrite: 512,
    systemWideCloud: 1024,
    visualEffect: 2048,
    disallowedAnchorGroups: 4096,
    disallowedAnchorCategories: 8192,
    dscanRange: 16384,
    disallowScanning: 32768,
    disallowCyno: 65536,
  },
];
const STAR = [12, { statistics: 1, npcStations: 2 }];
const PLANET = [
  40,
  {
    planetAttributes: 0,
    planetNameID: 1,
    statistics: 0,
    moons: 2,
    npcStations: 4,
    asteroidBelts: 8,
  },
];
const MOON = [
  36,
  {
    moonNameID: 1,
    npcStations: 2,
    planetAttributes: 0,
    statistics: 4,
    asteroidBelts: 8,
    miningBeacon: 16,
    environmentTemplateID: 32,
  },
];
const STATION = [
  58,
  { rotation: 1, graphicID: 0, stationName: 0, ignoredByCorporationDefenseDjinn: 2 },
];
const GATE = [32, { rotation: 1, ignoredByCorporationDefenseDjinn: 2, allowedShipsTypeListID: 4 }];

/** 一个字段从哪里开始；这一条没有写就是 undefined */
function fieldAt(data, at, [fixed, fields], name) {
  const flags = data.readUInt32LE(at + fixed);
  const present = Object.keys(fields).filter((key) => !fields[key] || flags & fields[key]);
  const index = present.indexOf(name);
  if (index < 0) return undefined;
  const table = at + fixed + 8;
  return table + present.length * 4 + data.readUInt32LE(table + index * 4);
}

/** 恒星、行星、卫星旁边的空间站：[ID, 从哪里开始] */
function* stationsOf(data, system) {
  function* around(at, kind) {
    const list = at !== undefined && fieldAt(data, at, kind, 'npcStations');
    if (list) yield* dictEntries(data, list, 12);
  }
  yield* around(fieldAt(data, system, SYSTEM, 'star'), STAR);
  for (const [, planet] of dictEntries(data, fieldAt(data, system, SYSTEM, 'planets'), 12)) {
    yield* around(planet, PLANET);
    const moons = fieldAt(data, planet, PLANET, 'moons');
    if (!moons) continue;
    for (const [, moon] of dictEntries(data, moons, 12)) yield* around(moon, MOON);
  }
}

/** 空间站 ID → graphicID：同一种空间站，各家公司的配色不同 */
export function parseStationLooks(data, layout = STATIONS.layout) {
  const out = new Map();
  for (const [, system] of dictEntries(data, dataStart(data, layout), 12)) {
    for (const [id, spot] of stationsOf(data, system)) {
      out.set(id, data.readUInt32LE(fieldAt(data, spot, STATION, 'graphicID')));
    }
  }
  return out;
}

/** 单独写了朝向的空间站和星门：ID → [偏航, 俯仰, 滚转]，单位度。多数没有写 */
export function parseFacings(data, layout = STATIONS.layout) {
  const out = new Map();
  const add = (kind, [id, spot]) => {
    const at = fieldAt(data, spot, kind, 'rotation');
    if (at !== undefined)
      out.set(
        id,
        [0, 8, 16].map((k) => data.readDoubleLE(at + k)),
      );
  };
  for (const [, system] of dictEntries(data, dataStart(data, layout), 12)) {
    for (const station of stationsOf(data, system)) add(STATION, station);
    const gates = dictEntries(data, fieldAt(data, system, SYSTEM, 'stargates'), 12);
    for (const gate of gates) add(GATE, gate);
  }
  return out;
}

const atLeast = (map, count, what) => {
  if (map.size < count) throw new Error(`only ${map.size} ${what}`);
  return map;
};
export const readLandmarks = async (client) =>
  atLeast(parseLandmarks(await client.read(LANDMARKS.path)), MIN_LANDMARKS, 'landmarks');
export const readBelts = async (client) =>
  atLeast(parseBelts(await client.read(BELTS.path)), MIN_BELTS, 'belts');
export const readWrecks = async (client) =>
  atLeast(parseWrecks(await client.read(TYPES.path)), MIN_WRECKS, 'wrecks');

/**
 * 写进索引的两份。
 * - systems：[星系 ID, 矿石组 ID, 小行星数, …]，同组的各级矿石加在一起
 * - belts：[小行星带 ID, 矿石 typeID, 小行星数, …]
 *
 * @param systemOf 小行星带 ID → 星系 ID
 * @param groupOf 矿石 typeID → 组 ID
 */
export function oreRows(belts, systemOf, groupOf) {
  const systems = new Map();
  for (const [belt, ores] of belts) {
    const system = systemOf.get(belt);
    if (!system) continue;
    if (!systems.has(system)) systems.set(system, new Map());
    const groups = systems.get(system);
    for (const [type, count] of ores) {
      const group = groupOf.get(type);
      if (group) groups.set(group, (groups.get(group) ?? 0) + count);
    }
  }
  const byID = (a, b) => a[0] - b[0];
  return {
    systems: [...systems]
      .sort(byID)
      .map(([system, groups]) => [system, ...[...groups].sort(byID).flat()]),
    belts: [...belts].sort(byID).map(([belt, ores]) => [belt, ...ores.flat()]),
  };
}
