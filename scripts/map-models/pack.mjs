/**
 * 打包系内地图和副本地图用的模型，见 build.mjs。正式站由 sde-index 容器每天检查时跑；本机用 `npm run map:models`。
 *
 * 环境变量：`MAP_MODELS_DIR` 是输出目录，默认 public/map-models；`SDE_INDEX_DIR` 是放着副本房间的目录，默认 public/sde；`MODEL_CACHE_DIR` 是下载缓存，
 * 不写就用系统临时目录，跑完删掉。`--check` 只看解码器能不能载入。
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generatorVersion } from '../../deploy/docker/sde-index/lib.mjs';
import { createResources } from '../model-preview/resources.mjs';
import { ROOM_FILES } from '../dungeons.mjs';
import { loadTables } from '../model-preview/sde.mjs';
import { buildPack, PACK_TABLES } from './build.mjs';

const AGENT = 'EVE-Multitool map models';
/** 同时下载几个，不给资源服务器添负担 */
const DOWNLOADS = 6;

/** 同时最多进行几件 */
function limiter(most) {
  let running = 0;
  const queue = [];
  return async (work) => {
    if (running >= most) await new Promise((resolve) => queue.push(resolve));
    else running += 1;
    try {
      return await work();
    } finally {
      const next = queue.shift();
      if (next) next();
      else running -= 1;
    }
  };
}

/** 副本里的摆放物用到的外观；读不到的文件跳过，以后有了再打包 */
async function dungeonLooks(dir, log) {
  const looks = new Set();
  let missing = 0;
  for (const name of ROOM_FILES) {
    try {
      const { types } = JSON.parse(await readFile(path.join(dir, name), 'utf8'));
      for (const [, , , , graphicID] of types) if (graphicID) looks.add(graphicID);
    } catch {
      missing += 1;
    }
  }
  if (missing) log(`${missing} dungeon room files are missing in ${dir}`);
  return [...looks];
}

if (process.argv.includes('--check')) {
  console.log('[map-models] decoder loaded');
} else {
  const started = Date.now();
  const log = (message) => console.log(`[map-models] ${message}`);
  const out = path.resolve(process.env.MAP_MODELS_DIR || path.join('public', 'map-models'));
  const kept = process.env.MODEL_CACHE_DIR;
  const cache = kept ? path.resolve(kept) : await mkdtemp(path.join(tmpdir(), 'map-models-'));
  try {
    const client = createResources(cache, undefined, AGENT);
    const limit = limiter(DOWNLOADS);
    const resources = {
      build: client.build,
      entry: client.entry,
      read: (name) => limit(() => client.read(name)),
    };
    const result = await buildPack({
      resources,
      tables: async () => {
        const tables = {};
        // 一张一张来：最大的有 200 MB
        for (const name of PACK_TABLES) {
          Object.assign(tables, await loadTables(cache, [name], AGENT));
        }
        return tables;
      },
      dungeons: await dungeonLooks(
        path.resolve(process.env.SDE_INDEX_DIR || path.join('public', 'sde')),
        log,
      ),
      out,
      generator: generatorVersion(fileURLToPath(import.meta.url)),
      log,
    });
    const memory = Math.round(process.resourceUsage().maxRSS / 1024);
    log(`${result} in ${Math.round((Date.now() - started) / 1000)} s, peak ${memory} MB`);
  } finally {
    if (!kept) await rm(cache, { recursive: true, force: true });
  }
}
