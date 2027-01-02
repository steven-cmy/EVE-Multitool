/**
 * 虫洞工具「外观识别」的数据：从虫洞外面看到的对面天空。
 *
 * 图是客户端给低画质用的成品图（星云透过虫洞的样子），一张星云一张；哪个星域用哪张星云来自 SDE。
 * 只留 256×256 的一级，颜色仍是压缩块（BC1），放进 JSON 里，页面自己解开。
 */
import { skyNames } from './model-preview/skies.mjs';

/** 图按页面上一起出现的分开放，选了哪一类才下载哪一份 */
export const VIEW_FILES = {
  space: 'wormhole-views-space.json',
  empire: 'wormhole-views-empire.json',
  null: 'wormhole-views-null.json',
};
export const SKIES_FILE = 'wormhole-skies.json';

export const VIEW_SIZE = 256;
const FULL_SIZE = 1024;
const HEADER = 128;
/** 波赫文：信息窗口里是单独的去向 */
const POCHVEN = 10000070;
/** 同时下载几个文件 */
const PARALLEL = 6;
const SETS = ['space', 'empire', 'null'];

/** 星云 → 成品图；虫洞空间的星云是 wormhole_class_01 这样，已知空间的是 a01 */
const viewPath = (sky) =>
  sky.startsWith('wormhole_class_')
    ? `res:/dx9/scene/wormholes/lowquality/${sky}.dds`
    : `res:/dx9/scene/universe/lowquality/wormhole_${sky}.dds`;

/** BC3 的颜色块总是四种颜色，BC1 要第一种颜色的数值更大才是；换一下顺序，两种读法结果一样 */
function toBc1(from, at, to, out) {
  let first = from.readUInt16LE(at);
  let second = from.readUInt16LE(at + 2);
  let picks = from.readUInt32LE(at + 4);
  if (first < second) {
    [first, second] = [second, first];
    // 0↔1、2↔3，就是每两位的低位取反
    picks = (picks ^ 0x55555555) >>> 0;
  } else if (first === second) picks = 0;
  to.writeUInt16LE(first, out);
  to.writeUInt16LE(second, out + 2);
  to.writeUInt32LE(picks, out + 4);
}

/** 从 1024×1024 的 DXT5 里取 256×256 的一级，去掉透明度 */
export function shrinkView(data) {
  if (
    data.toString('latin1', 84, 88) !== 'DXT5' ||
    data.readUInt32LE(12) !== FULL_SIZE ||
    data.readUInt32LE(16) !== FULL_SIZE
  ) {
    throw new Error('the wormhole picture is not a 1024 DXT5 texture');
  }
  let at = HEADER;
  for (let size = FULL_SIZE; size > VIEW_SIZE; size /= 2) at += size * size;
  const blocks = (VIEW_SIZE / 4) ** 2;
  if (data.length < at + blocks * 16) throw new Error('the wormhole picture is cut short');
  const out = Buffer.alloc(blocks * 8);
  for (let i = 0; i < blocks; i += 1) toBc1(data, at + i * 16 + 8, out, i * 8);
  return out;
}

/** 安等显示为 0.5 以上是高安，大于 0 是低安 */
const kindOf = (security) => (security >= 0.45 ? 'high' : security > 0 ? 'low' : 'null');

export function createWormholeSkiesCollector() {
  const mapRegions = [];
  const graphics = [];
  return {
    addRegion({ regionID, name, nebulaID, wormholeClassID }) {
      mapRegions.push({ regionID, name, nebulaID, wormholeClassID });
    },
    addGraphic({ graphicID, graphicFile }) {
      if (/\/scene\//i.test(graphicFile)) graphics.push({ graphicID, graphicFile });
    },
    /**
     * @param systems [星系 ID, 英文名, 中文名, 星域 ID, 安等, …]，就是 systems-search.json 的行
     * @returns `classes`：虫洞等级 → 星云；`regions`：[星域 ID, 名称, 星云, 有哪些去向：high、low、null、pochven]
     */
    finish(systems) {
      const kinds = new Map();
      for (const [, , , regionID, security] of systems) {
        if (!kinds.has(regionID)) kinds.set(regionID, new Set());
        kinds.get(regionID).add(kindOf(security));
      }
      const classes = {};
      const regions = [];
      for (const region of mapRegions.sort((a, b) => a.regionID - b.regionID)) {
        const [sky] = Object.keys(skyNames({ mapRegions: [region], graphics }));
        if (!sky) continue;
        if (region.regionID >= 11_000_000 && region.regionID < 12_000_000) {
          // 1 级还有一个后加的星域，用的是席拉那张；以编号最小的星域为准
          if (region.wormholeClassID) classes[region.wormholeClassID] ??= sky;
        } else if (region.regionID < 11_000_000 && !/^[A-Z0-9]+-[A-Z0-9]+$/.test(region.name?.en)) {
          const has = kinds.get(region.regionID);
          // 扎尔扎克没有成品图，也没有虫洞通往那里
          if (!has || sky.startsWith('y')) continue;
          regions.push([
            region.regionID,
            region.name,
            sky,
            region.regionID === POCHVEN
              ? ['pochven']
              : ['high', 'low', 'null'].filter((kind) => has.has(kind)),
          ]);
        }
      }
      return { classes, regions };
    },
  };
}

/** 每份图里放哪些星云 */
export function viewSets({ classes, regions }) {
  const empire = new Set();
  const nullsec = new Set();
  for (const [, , sky, kinds] of regions) {
    if (kinds.some((kind) => kind !== 'null')) empire.add(sky);
    if (kinds.includes('null')) nullsec.add(sky);
  }
  return { space: new Set(Object.values(classes)), empire, null: nullsec };
}

/**
 * 下载并缩小成品图。上一份里文件没变的直接沿用。
 * @param previous 星云 → [客户端文件, base64]
 * @returns 每份的 星云 → [客户端文件, base64]
 */
export async function readViews(client, skies, previous = {}) {
  const sets = viewSets(skies);
  const wanted = [...new Set(SETS.flatMap((name) => [...sets[name]]))];
  const views = new Map();
  const next = wanted.values();
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (const sky of next) {
        const path = viewPath(sky);
        const file = client.fileOf(path);
        views.set(
          sky,
          previous[sky]?.[0] === file
            ? previous[sky]
            : [file, shrinkView(await client.read(path)).toString('base64')],
        );
      }
    }),
  );
  return Object.fromEntries(
    SETS.map((name) => [
      name,
      Object.fromEntries([...sets[name]].sort().map((sky) => [sky, views.get(sky)])),
    ]),
  );
}
