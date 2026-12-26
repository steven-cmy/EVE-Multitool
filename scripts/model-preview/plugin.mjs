/**
 * 开发服务器上的 3D 模型预览接口。只在 `npm run dev` 时存在，正式构建里没有。
 *
 * - `/__model/types.json`：有预览的物品和涂装许可证；解码库没装时是空的，页面上就不显示“预览”
 * - `/__model/<typeID>.json`：配方；`/__model/<typeID>.bin`：模型；`/__model/<typeID>/size.json`：要下载多少字节。
 *   都可以带 `?skin=<skinID>`（换上涂装）和 `&parts=3122`（三级战略巡洋舰四个子系统位各用第几种外形）
 * - `/__model/<typeID>/skins.json`：这艘船的涂装；`/__model/<typeID>/parts.json`：能选的子系统
 * - `/__model/skies.json`：可以换的天空盒
 * - `/__model/body.json?graphic=<graphicID>`：恒星、行星、卫星的配方，`&heights=<graphicID>,<graphicID>` 加上高度图
 * - `/__model/simple/<graphicID>.json`、`.bin`：低精度模型，星系内地图用
 * - `/__model/ball/<graphicID>.json?pattern=<graphicID>`：行星、卫星、恒星的贴图和颜色，星系内地图用
 * - `/__model/file?path=res:/…dds`：贴图，`&max=512` 只要不超过这么大的几级；`/__model/mesh?path=res:/…gr2&index=0`：特效用的面片
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildModels, MODEL_TABLES } from './models.mjs';
import { bodyFile, isSkyBound, layersOf } from './bodies.mjs';
import { createResources } from './resources.mjs';
import { loadTables } from './sde.mjs';
import { ballFile, ballOf, shrinkDds } from './balls.mjs';
import { flareFile, flareOf } from './flares.mjs';
import { buildSimple } from './simple.mjs';
import { buildSkies } from './skies.mjs';
import { buildSkins, lookOf, SKIN_TABLES } from './skins.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
/** 用算出来的地址导入：写成字面量会被打包进 vite 配置，没装解码库时配置就读不进来 */
const load = (file) => import(pathToFileURL(path.join(HERE, file)).href);
/** 内存里留几个解码好的模型 */
const KEPT = 6;
/** 低精度的很小，多留一些 */
const SIMPLE_KEPT = 100;

const isInstalled = () =>
  existsSync(path.join(HERE, 'node_modules', '@carbonenginejs', 'runtime', 'package.json'));

/** 读一次就留着；失败的不留，下次重试 */
const once = (make) => {
  let job;
  return () =>
    (job ??= make().catch((error) => {
      job = undefined;
      throw error;
    }));
};

export async function createModels(cacheDir) {
  const { createAssembler, recent } = await load('assemble.mjs');
  const resources = createResources(cacheDir);
  const assembler = createAssembler(resources);
  const built = recent(KEPT);
  const getModels = once(async () => buildModels(await loadTables(cacheDir, MODEL_TABLES)));
  const getSets = once(async () => {
    const { graphicMaterialSets } = await loadTables(cacheDir, ['graphicMaterialSets']);
    return new Map(graphicMaterialSets.map((row) => [row.materialSetID, row]));
  });
  const getSkins = once(async () => {
    const tables = await loadTables(cacheDir, SKIN_TABLES);
    // 有的涂装用的势力配方已经不在客户端里，不列出来
    const sets = await Promise.all(
      tables.graphicMaterialSets.map(async (row) => {
        const name = row.sofFactionName;
        const file = `res:/dx9/model/spaceobjectfactory/factions/${name}.black`;
        return (!name || (await resources.has(file))) && row;
      }),
    );
    tables.graphicMaterialSets = sets.filter(Boolean);
    return buildSkins(tables, (await getModels()).keys());
  });
  const getSkies = once(async () =>
    buildSkies(await resources.list(), await loadTables(cacheDir, ['mapRegions', 'graphics'])),
  );
  /** 换上涂装；没换时用这艘船自己的材质（有的特别版是这样上色的） */
  const optionsOf = async (model, { skin, parts }) => ({
    look: skin
      ? (await getSkins()).skins.get(skin).look
      : model.set && lookOf((await getSets()).get(model.set)),
    parts,
  });

  /** 低精度模型，按 graphicID；只有势力配方拼出来的那些才有 */
  const getGraphics = once(
    async () =>
      new Map(
        (await loadTables(cacheDir, ['graphics'])).graphics.map((row) => [row.graphicID, row]),
      ),
  );
  const graphicOf = async (graphicID) => (await getGraphics()).get(graphicID);
  const simple = recent(SIMPLE_KEPT);
  const getSimple = async (graphicID) => {
    const row = await graphicOf(graphicID);
    if (!row?.sofHullName) return undefined;
    return simple(graphicID, async () =>
      buildSimple(row, { ...resources, ...(await load('decode.mjs')) }),
    );
  };
  const getBall = async (graphicID, pattern) => {
    const file = ballFile((await graphicOf(graphicID))?.graphicFile);
    if (!file) return undefined;
    const body = await resources.read(file);
    if (!body) throw new Error(`not in the client resource list: ${file}`);
    const { decodeBlack } = await load('decode.mjs');
    const map = pattern && ballFile((await graphicOf(pattern))?.graphicFile);
    return ballOf(decodeBlack(body), map);
  };
  /** 恒星的镜头光晕 */
  const getFlare = async (sunFile) => {
    const file = flareFile(sunFile);
    const body = file && (await resources.has(file)) && (await resources.read(file));
    if (!body) return undefined;
    const { decodeBlack } = await load('decode.mjs');
    return flareOf(decodeBlack(body));
  };
  /** 天体的配方；不是天体的返回 undefined */
  const getBody = async (graphicID, heightIDs = []) => {
    const file = bodyFile((await graphicOf(graphicID))?.graphicFile);
    const body = file && (await resources.read(file));
    if (!body) return undefined;
    const { decodeBlack } = await load('decode.mjs');
    const tree = decodeBlack(body);
    const layers = layersOf(tree);
    // 有些配方写着客户端里已经没有的贴图
    for (const { maps } of layers) {
      for (const [name, path] of Object.entries(maps)) {
        if (!(await resources.has(path))) delete maps[name];
      }
    }
    const flare = await getFlare(file);
    const heights = await Promise.all(
      heightIDs.map(async (id) => ballFile((await graphicOf(id))?.graphicFile) ?? null),
    );
    return {
      skyBound: isSkyBound(tree),
      layers,
      ...(flare && { flare }),
      ...(heights.length && { heights }),
    };
  };

  return {
    resources,
    getModels,
    getBody,
    getSkins,
    getSkies,
    getSimple,
    getBall,
    assembler,
    optionsOf,
    /** 换涂装、换子系统以后各是一份 */
    get(typeID, chosen) {
      return built(JSON.stringify([typeID, chosen]), async () => {
        const model = (await getModels()).get(typeID);
        const { json, data } = await assembler.build(model, await optionsOf(model, chosen));
        return { json: JSON.stringify(json), data };
      });
    },
    async size(typeID, chosen) {
      const model = (await getModels()).get(typeID);
      const files = await assembler.files(model, await optionsOf(model, chosen));
      return resources.size(files);
    },
    /** 有预览的物品。涂装数据取不到时，舰船照样能看 */
    async types(onError) {
      const models = await getModels();
      const { licenses } = await getSkins().catch((error) => {
        onError(error);
        return { licenses: {} };
      });
      const shared = Object.values(licenses).flatMap(({ ships }) => (ships[1] ? ships : []));
      return {
        models: [...models.keys()],
        bodies: true,
        licenses,
        // 一款涂装适用几艘船时，要让人选
        names: Object.fromEntries(shared.map((typeID) => [typeID, models.get(typeID).name])),
      };
    },
  };
}

/** @returns {import('vite').Plugin} */
export function modelPreviewPlugin() {
  return {
    name: 'model-preview',
    apply: 'serve',
    configureServer(server) {
      if (process.env.VITEST) {
        return;
      }
      const cacheDir =
        process.env.MODEL_CACHE_DIR ?? path.join(server.config.root, '.tmp-build', 'model-cache');
      let ready;
      const send = (req, res, type, body) => {
        const tag = `"${createHash('sha1').update(body).digest('hex')}"`;
        res.setHeader('Content-Type', type);
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('ETag', tag);
        if (req.headers['if-none-match'] === tag) {
          res.statusCode = 304;
          res.end();
          return;
        }
        res.end(body);
      };

      server.middlewares.use('/__model/', async (req, res) => {
        const fail = (status, message) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(message);
        };
        try {
          const url = new URL(req.url ?? '/', 'http://localhost');
          if (url.pathname === '/types.json' && !isInstalled()) {
            send(
              req,
              res,
              'application/json',
              JSON.stringify({ models: [], licenses: {}, names: {} }),
            );
            return;
          }
          if (!isInstalled()) {
            fail(404, 'run: npm ci --prefix scripts/model-preview');
            return;
          }
          ready ??= createModels(cacheDir).catch((error) => {
            ready = undefined;
            throw error;
          });
          const models = await ready;
          if (url.pathname === '/types.json') {
            const types = await models.types((error) =>
              server.config.logger.error(`[model-preview] ${error?.stack ?? error}`),
            );
            send(req, res, 'application/json', JSON.stringify(types));
            return;
          }
          if (url.pathname === '/body.json') {
            const body = await models.getBody(
              Number(url.searchParams.get('graphic')),
              url.searchParams.get('heights')?.split(',').filter(Boolean).map(Number),
            );
            if (body) send(req, res, 'application/json', JSON.stringify(body));
            else fail(404, 'not a star, planet or moon');
            return;
          }
          if (url.pathname === '/skies.json') {
            send(req, res, 'application/json', JSON.stringify(await models.getSkies()));
            return;
          }
          if (url.pathname === '/file') {
            const name = url.searchParams.get('path') ?? '';
            const body = /\.dds$/i.test(name) ? await models.resources.read(name) : undefined;
            if (body) {
              const max = Number(url.searchParams.get('max'));
              send(req, res, 'application/octet-stream', max ? shrinkDds(body, max) : body);
            } else {
              fail(404, `not in the client resource list: ${name}`);
            }
            return;
          }
          if (url.pathname === '/mesh') {
            const name = url.searchParams.get('path') ?? '';
            const body = /\.gr2$/i.test(name) ? await models.resources.read(name) : undefined;
            if (body) {
              const { decodeEffectMesh } = await load('decode.mjs');
              const index = Number(url.searchParams.get('index')) || 0;
              send(req, res, 'application/octet-stream', decodeEffectMesh(body, index));
            } else {
              fail(404, `not in the client resource list: ${name}`);
            }
            return;
          }
          const ball = /^\/ball\/(\d+)\.json$/.exec(url.pathname);
          if (ball) {
            const pattern = Number(url.searchParams.get('pattern')) || undefined;
            const found = await models.getBall(Number(ball[1]), pattern);
            if (found) send(req, res, 'application/json', JSON.stringify(found));
            else fail(404, 'no texture');
            return;
          }
          const low = /^\/simple\/(\d+)\.(json|bin)$/.exec(url.pathname);
          if (low) {
            const found = await models.getSimple(Number(low[1]));
            if (!found) fail(404, 'no model');
            else if (low[2] === 'bin') send(req, res, 'application/octet-stream', found.data);
            else send(req, res, 'application/json', JSON.stringify(found.json));
            return;
          }
          const match = /^\/(\d+)(\.json|\.bin|\/(?:skins|parts|size)\.json)$/.exec(url.pathname);
          const typeID = Number(match?.[1]);
          const model = match && (await models.getModels()).get(typeID);
          if (!model) {
            fail(404, 'no model');
            return;
          }
          const json = (value) => send(req, res, 'application/json', JSON.stringify(value));
          if (match[2] === '/skins.json') {
            const list = [...(await models.getSkins()).skins.values()]
              .filter((skin) => skin.ships.includes(typeID))
              .map(({ id, name }) => ({ id, name }));
            json(list);
            return;
          }
          if (match[2] === '/parts.json') {
            const chosen = model.slots && (await models.assembler.defaultParts(model));
            json(chosen ? { slots: model.slots, chosen } : null);
            return;
          }
          const skin = Number(url.searchParams.get('skin')) || undefined;
          if (skin && !(await models.getSkins()).skins.get(skin)?.ships.includes(typeID)) {
            fail(404, 'no such SKIN');
            return;
          }
          const parts = url.searchParams.get('parts') ?? undefined;
          if (parts && !(model.slots && /^[1-9]{4}$/.test(parts))) {
            fail(404, 'no such subsystems');
            return;
          }
          const chosen = { skin, parts: parts && [...parts].map(Number) };
          if (match[2] === '/size.json') {
            json(await models.size(typeID, chosen));
            return;
          }
          const found = await models.get(typeID, chosen);
          if (match[2] === '.json') {
            send(req, res, 'application/json', found.json);
          } else {
            send(req, res, 'application/octet-stream', found.data);
          }
        } catch (error) {
          server.config.logger.error(`[model-preview] ${error?.stack ?? error}`);
          fail(502, error instanceof Error ? error.message : String(error));
        }
      });
    },
  };
}

/** 只在本地用的预览代码，不能进正式构建 */
const LOCAL_ONLY = /\/src\/modules\/items\/ui\/(preview\/|tabs\/PreviewTab\.vue)/;

export const previewModules = (ids) =>
  ids.filter((id) => LOCAL_ONLY.test(id.replaceAll('\\', '/')));

/**
 * 正式构建里出现预览代码就让构建失败。
 * @returns {import('vite').Plugin}
 */
export function modelPreviewGuard() {
  return {
    name: 'model-preview-guard',
    apply: 'build',
    generateBundle(_options, bundle) {
      const found = Object.values(bundle).flatMap((file) =>
        file.type === 'chunk' ? previewModules(file.moduleIds) : [],
      );
      if (found.length > 0) {
        this.error(`3D 预览只在本地用，不能进正式构建：${found.join(', ')}`);
      }
    },
  };
}
