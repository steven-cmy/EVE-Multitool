/**
 * 把系内地图要用的模型打包成小文件：星门、NPC 空间站、小行星带的岩石，和天体的颜色。
 * 只重做客户端里改过的。资源、表格和解码都由调用的一方给，测试时换成假的。
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { parseStationLooks, STATIONS } from '../clientMap.mjs';
import { createAssembler } from '../model-preview/assemble.mjs';
import { ballFile, ballOf } from '../model-preview/balls.mjs';
import { decodeBlack, decodeLevels, decodeSpots, effectMeshOf } from '../model-preview/decode.mjs';
import { lowPath } from '../model-preview/simple.mjs';
import { lookOf } from '../model-preview/skins.mjs';
import { lightsFile, particlesFile } from './alive.mjs';
import { boardsFile, extrasFile } from './boards.mjs';
import { mapAreas, meshFile, pickLevels, pickRock, restOf, short, sideOf } from './model.mjs';
import { packSign, SIGN_FILES } from './signs.mjs';

export const PACK_TABLES = [
  'types',
  'graphics',
  'graphicMaterialSets',
  'mapStargates',
  'npcStations',
  'mapPlanets',
  'mapMoons',
  'mapStars',
];

/** 小行星带的岩石，和 src/modules/map/domain/beltRocks.ts 相同 */
export const ROCKS = [32509, 32510, 32511, 32512];
/** 下载要超过这么多字节的，换低精度的那份 */
const TOO_BIG = 12_000_000;
/** 低精度的还超过这么多就不打包。跨学科研究协会的两种空间站是 36 和 30 MB，解码要 2.3 GB 内存 */
const LOW_TOO_BIG = 40_000_000;

const DECODERS = {
  decodeLevels,
  decodeBlack,
  decodeSpots,
  effectMeshOf,
  parseStationLooks,
  createAssembler,
};

const readJson = async (file) => {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return undefined;
  }
};
const replaceJson = async (file, value) => {
  await writeFile(`${file}.tmp`, JSON.stringify(value));
  await rename(`${file}.tmp`, file);
};

/** 记下读过哪些文件：没有的也记，以后有了要重做 */
function track(resources) {
  const files = new Map();
  const note = async (name) => {
    const key = name.toLowerCase();
    if (!files.has(key)) files.set(key, (await resources.entry(key))?.file ?? null);
    return files.get(key) !== null;
  };
  return {
    files,
    has: note,
    read: async (name) => ((await note(name)) ? resources.read(name) : undefined),
  };
}

/** 几百个外观读的多半是同几个文件，存成编号 */
function fileTable() {
  const rows = [];
  const at = new Map();
  return {
    rows,
    add: (files) =>
      [...files].map((row) => {
        const key = row.join('|');
        if (!at.has(key)) at.set(key, rows.push(row) - 1);
        return at.get(key);
      }),
  };
}

const allSame = async (resources, files) => {
  for (const [name, file] of files) {
    if (((await resources.entry(name))?.file ?? null) !== file) return false;
  }
  return true;
};

/** 在用的外观：`graphicID` 的列表，和配方编号的列表 */
function wantedOf(tables, stations) {
  const graphicOf = new Map(tables.types.map((row) => [row.typeID, row.graphicID]));
  const gates = new Set(tables.mapStargates.map(({ typeID }) => graphicOf.get(typeID)));
  const looks = new Set(gates);
  const own = {};
  for (const { stationID, typeID } of tables.npcStations) {
    const usual = graphicOf.get(typeID);
    const graphicID = stations.get(stationID) ?? usual;
    looks.add(graphicID);
    if (graphicID !== usual) own[stationID] = graphicID;
  }
  for (const id of ROCKS) looks.add(id);
  const balls = new Set([
    ...[...tables.mapPlanets, ...tables.mapMoons].map(({ attributes }) => attributes?.shaderPreset),
    ...tables.mapStars.map(({ typeID }) => graphicOf.get(typeID)),
  ]);
  const ids = (set) => [...set].filter(Boolean).sort((a, b) => a - b);
  return { looks: ids(looks), balls: ids(balls), own, gates };
}

/**
 * @param resources 见 resources.mjs 的 createResources
 * @param tables 返回 `PACK_TABLES` 各表的内容
 * @param out 输出目录
 * @param generator 脚本的版本；变了就全部重做
 * @returns `unchanged` 或 `packed`；失败太多时抛错，原来的那份不动
 */
export async function buildPack({ resources, tables: load, out, generator, log, decoders }) {
  const tools = { ...DECODERS, ...decoders };
  const [indexFile, stateFile] = [path.join(out, 'index.json'), path.join(out, 'state.json')];
  const client = String(await resources.build());
  const [last, lastState] = [await readJson(indexFile), await readJson(stateFile)];
  const same = last?.generator === generator && lastState?.index === `${last.client}|${generator}`;
  if (same && last.client === client && !lastState.failed) return 'unchanged';

  const old = last && { ...last, state: lastState };
  const filesOf = (entry) => entry.files.map((n) => lastState.files[n]);
  const table = fileTable();
  /** 脚本和读过的文件都没变 */
  const reusable = async (entry) => same && entry && allSame(resources, filesOf(entry));
  await mkdir(path.join(out, 'files'), { recursive: true });

  const write = async (body) => {
    const packed = gzipSync(body, { level: 9 });
    const name = `${createHash('sha256').update(packed).digest('hex').slice(0, 16)}.bin`;
    const file = path.join(out, 'files', name);
    if (!(await stat(file).catch(() => undefined))) {
      await writeFile(`${file}.tmp`, packed);
      await rename(`${file}.tmp`, file);
    }
    return name;
  };
  const reasonOf = (error) => (error instanceof Error ? error.message : String(error));

  // ---- 每座空间站自己的外观 ----
  const loaded = await load();
  /** 上一份只写了和物品类型不同的，换脚本版本也不影响 */
  const before = new Map(
    Object.entries(last?.stations?.looks ?? {}).map(([k, v]) => [Number(k), v]),
  );
  let source = (await resources.entry(STATIONS.path))?.file ?? '';
  let looksOf = before;
  let failed = 0;
  if (!same || source !== last.stations.source) {
    try {
      looksOf = tools.parseStationLooks(await resources.read(STATIONS.path));
    } catch (error) {
      log(`station looks: ${reasonOf(error)}`);
      source = last?.stations?.source ?? '';
      failed += 1;
    }
  }
  const wanted = wantedOf(loaded, looksOf);

  // ---- 船体 ----
  const graphics = new Map(loaded.graphics.map((row) => [row.graphicID, row]));
  const sets = new Map(loaded.graphicMaterialSets.map((row) => [row.materialSetID, row]));
  const index = { client, generator, hulls: {}, looks: {}, balls: {} };
  const state = { index: `${client}|${generator}`, hulls: {}, looks: {} };
  /** 沿用上一份；`failing` 是因为这次没做成，下次还要再做 */
  const keep = (list, id, failing) => {
    if (old[list][id]) index[list][id] = old[list][id];
    const known = !failing && old.state?.[list]?.[id];
    if (known) state[list][id] = { ...known, files: table.add(filesOf(known)) };
  };

  const byHull = new Map();
  for (const id of wanted.looks) {
    const hull = graphics.get(id)?.sofHullName;
    if (!hull) {
      log(`graphic ${id}: no hull recipe`);
      continue;
    }
    if (!byHull.has(hull)) byHull.set(hull, []);
    byHull.get(hull).push(id);
  }

  /** 太大的没有 `entry` */
  async function packHull(hull, rock) {
    const seen = track(resources);
    const { geometryResFilePath, controllers } = await tools.createAssembler(seen).hull(hull);
    const full = geometryResFilePath.replaceAll('\\', '/');
    let found;
    for (const [name, most] of [
      [full, TOO_BIG],
      [lowPath(full), LOW_TOO_BIG],
    ]) {
      if (!(await seen.has(name))) continue;
      const entry = await resources.entry(name);
      if (entry.packed <= most) {
        found = { name, source: entry.file };
        break;
      }
    }
    if (!found) {
      if (!(await seen.has(full))) throw new Error(`not in the client resource list: ${full}`);
      return { files: seen.files };
    }
    const { rig, levels } = tools.decodeLevels(await seen.read(found.name));
    const rest = rig && restOf(rig, controllers);
    const picked = rock ? pickRock(levels) : undefined;
    const { high, mid } = rock ? { high: picked, mid: picked } : pickLevels(levels);
    const highFile = await write(meshFile(levels[high].read(), rest?.bones));
    return {
      entry: {
        high: highFile,
        mid: mid === high ? highFile : await write(meshFile(levels[mid].read(), rest?.bones)),
        ...(rest?.motion && !rock && { motion: await write(rest.motion) }),
        source: found.source,
      },
      // 配方里的骨骼编号按最高一级的来
      bones: rig?.info.bindings,
      files: seen.files,
    };
  }

  /** @param bones 配方里的骨骼编号 → 骨架里的编号 */
  async function packLook(id, hull, bones) {
    const seen = track(resources);
    const graphic = graphics.get(id);
    const set = sets.get(graphic.sofMaterialSetID);
    const assembler = tools.createAssembler(seen);
    const outline = await assembler.outline(
      {
        hull,
        faction: graphic.sofFactionName,
        race: graphic.sofRaceName ?? 'generic',
        backdrop: 'none',
      },
      // 宣传海报算活动特效，不说就不给；它的树另外处理
      { look: set && lookOf(set), events: ['propaganda'] },
    );
    const { recipe, trees, stillOf } = outline;
    const areas = mapAreas(recipe.areas);
    let bytes = 0;
    for (const name of new Set(areas.flatMap(({ textures }) => Object.values(textures)))) {
      if (await seen.has(name)) bytes = Math.max(bytes, (await resources.entry(name)).size);
    }
    const parts = {};
    if (!ROCKS.includes(id)) {
      const source = {
        ...outline,
        lights: recipe.lights,
        still: await stillOf(trees.filter(({ event }) => !event)),
        gate: wanted.gates.has(id),
        bones,
      };
      const using = { ...tools, ...seen, log: (text) => log(`graphic ${id}: ${text}`) };
      for (const [name, make] of [
        ['lights', lightsFile],
        ['particles', particlesFile],
        ['boards', boardsFile],
        ['extras', extrasFile],
      ]) {
        const body = await make(source, using);
        if (body) parts[name] = await write(body);
      }
    }
    return { entry: { hull, areas, side: sideOf(bytes), parts }, files: seen.files };
  }

  let [done, tooBig] = [0, 0];
  for (const [hull, ids] of byHull) {
    const rock = ids.some((id) => ROCKS.includes(id));
    /** 灯里写着骨骼编号，骨架变了要跟着重做 */
    let sameBones = true;
    try {
      if (await reusable(lastState?.hulls?.[hull])) keep('hulls', hull);
      else {
        const { entry, bones, files } = await packHull(hull, rock);
        if (entry) index.hulls[hull] = entry;
        state.hulls[hull] = { files: table.add(files), bones };
        sameBones = JSON.stringify(bones) === JSON.stringify(lastState?.hulls?.[hull]?.bones);
      }
      if (!index.hulls[hull]) {
        log(`hull ${hull}: too big, skipped (${ids.length} looks)`);
        tooBig += ids.length;
        continue;
      }
    } catch (error) {
      log(`hull ${hull}: ${reasonOf(error)}`);
      failed += ids.length;
      if (!old?.hulls[hull]) continue;
      keep('hulls', hull, true);
      for (const id of ids) keep('looks', id, true);
      continue;
    }
    for (const id of ids) {
      try {
        const usable = sameBones && old?.looks[id]?.hull === hull;
        if (usable && (await reusable(lastState?.looks?.[id]))) {
          keep('looks', id);
        } else {
          const made = await packLook(id, hull, state.hulls[hull].bones);
          index.looks[id] = made.entry;
          state.looks[id] = { files: table.add(made.files) };
        }
        done += 1;
      } catch (error) {
        log(`graphic ${id} (${hull}): ${reasonOf(error)}`);
        failed += 1;
        if (old?.looks[id]?.hull === hull) keep('looks', id, true);
      }
    }
  }
  if (done * 2 < wanted.looks.length - tooBig) {
    throw new Error(`only ${done} of ${wanted.looks.length} models worked`);
  }

  // ---- 天体的颜色 ----
  done = 0;
  for (const id of wanted.balls) {
    const file = ballFile(graphics.get(id)?.graphicFile);
    const from = file && (await resources.entry(file))?.file;
    if (!from) {
      // 不是出错，下次也一样
      log(`ball ${id}: no recipe in the client: ${graphics.get(id)?.graphicFile}`);
      done += 1;
      continue;
    }
    try {
      if (same && old.balls[id]?.source === from) index.balls[id] = old.balls[id];
      else {
        // 花纹每颗不同，由地图自己填
        const ball = ballOf(tools.decodeBlack(await resources.read(file)), ' ');
        if (!ball) throw new Error('not a star, planet or moon');
        const { kind, tints, map, ramp } = ball;
        index.balls[id] = {
          kind,
          tints: short(tints),
          ...(kind === 'star' && { map, ramp }),
          source: from,
        };
      }
      done += 1;
    } catch (error) {
      log(`ball ${id}: ${reasonOf(error)}`);
      failed += 1;
      if (old?.balls[id]) index.balls[id] = old.balls[id];
    }
  }
  if (done * 2 < wanted.balls.length) {
    throw new Error(`only ${done} of ${wanted.balls.length} balls worked`);
  }

  // ---- 牌子上的图 ----
  index.signs = {};
  state.signs = {};
  for (const [name, paths] of Object.entries(SIGN_FILES)) {
    const from = [];
    for (const file of paths) from.push((await resources.entry(file))?.file ?? '');
    try {
      const known = same && lastState.signs?.[name] === from.join('|');
      if (known) {
        if (old.signs?.[name]) index.signs[name] = old.signs[name];
      } else {
        const sign = await packSign(
          paths.filter((_, i) => from[i]),
          resources.read,
        );
        if (sign) {
          const { body, ...rest } = sign;
          index.signs[name] = { ...rest, file: await write(body) };
        } else log(`sign ${name}: not in the client`);
      }
      state.signs[name] = from.join('|');
    } catch (error) {
      log(`sign ${name}: ${reasonOf(error)}`);
      failed += 1;
      if (old?.signs?.[name]) index.signs[name] = old.signs[name];
    }
  }

  index.stations = { source, looks: wanted.own };
  await replaceJson(stateFile, { ...state, files: table.rows, failed });
  await replaceJson(indexFile, index);

  // ---- 新的和上一份都没有提到的删掉 ----
  const mentioned = JSON.stringify([index, last]);
  for (const name of await readdir(path.join(out, 'files'))) {
    if (!mentioned.includes(`"${name}"`)) await rm(path.join(out, 'files', name), { force: true });
  }
  log(
    `client ${client}: ${Object.keys(index.hulls).length} hulls, ${Object.keys(index.looks).length} looks, ` +
      `${Object.keys(index.balls).length} balls, ${failed} failed, ${tooBig} looks too big`,
  );
  return 'packed';
}
