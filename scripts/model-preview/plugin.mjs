/**
 * 开发服务器上的 3D 模型预览接口，只在 `npm run dev` 时存在。
 *
 * 前两个和后端的 models 模块（server/crates/mod-models）一样，开发时不用另外起后端：
 * - `/__model/folder?path=res:/…`：一个目录里有哪些文件、从哪里下载
 * - `/__model/files/<下载路径>.bin`：转发 CCP 资源服务器上的文件
 *
 * 其余的只有开发时有，正式构建里没有天体的精细预览和星系内地图的低精度模型：
 * - `/__model/body.json?graphic=<graphicID>`：恒星、行星、卫星的配方，`&heights=<graphicID>,<graphicID>` 加上高度图
 * - `/__model/simple/<graphicID>.json`、`.bin`：低精度模型，星系内地图用
 * - `/__model/ball/<graphicID>.json?pattern=<graphicID>`：行星、卫星、恒星的贴图和颜色，星系内地图用
 * - `/__model/file?path=res:/…dds`：贴图，`&max=512` 只要不超过这么大的几级
 *
 * 哪些物品有模型、用哪几份配方见 scripts/modelLists.mjs，和别的 SDE 索引一起生成。
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildModels, MODEL_TABLES } from './models.mjs';
import { bodyFile, isSkyBound, layersOf } from './bodies.mjs';
import { createResources } from './resources.mjs';
import { loadTables } from './sde.mjs';
import { ballFile, ballOf, shrinkDds } from './balls.mjs';
import { flareFile, flareOf } from './flares.mjs';
import { buildSimple } from './simple.mjs';
import { buildSkins, lookOf, SKIN_TABLES } from './skins.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
/** 用算出来的地址导入：写成字面量会把解码库打包进 vite 配置 */
const load = (file) => import(pathToFileURL(path.join(HERE, file)).href);
/** 内存里留几个解码好的低精度模型 */
const SIMPLE_KEPT = 100;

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
  const { recent } = await load('assemble.mjs');
  const resources = createResources(cacheDir);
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
    getSimple,
    getBall,
    optionsOf,
  };
}

/** @returns {import('vite').Plugin} */
export function modelPreviewPlugin() {
  return {
    name: 'model-preview',
    apply: 'serve',
    // Worker 用的解码库先打包好，不然第一次打开预览时整页会刷新一次
    config: () =>
      process.env.VITEST
        ? undefined
        : { optimizeDeps: { entries: ['scripts/model-preview/decode.mjs'] } },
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
          ready ??= createModels(cacheDir).catch((error) => {
            ready = undefined;
            throw error;
          });
          const models = await ready;
          if (url.pathname === '/body.json') {
            const body = await models.getBody(
              Number(url.searchParams.get('graphic')),
              url.searchParams.get('heights')?.split(',').filter(Boolean).map(Number),
            );
            if (body) send(req, res, 'application/json', JSON.stringify(body));
            else fail(404, 'not a star, planet or moon');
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
          if (url.pathname === '/folder') {
            const folder = await models.resources.folder(url.searchParams.get('path') ?? '');
            send(req, res, 'application/json', JSON.stringify(folder));
            return;
          }
          const file = /^\/files\/(.+)\.bin$/.exec(url.pathname)?.[1];
          if (file) {
            const body = await models.resources.raw(file);
            if (!body) {
              fail(404, 'not a resource file');
              return;
            }
            // 文件名就是内容哈希，不会变
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            res.end(body);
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
          fail(404, 'not found');
        } catch (error) {
          server.config.logger.error(`[model-preview] ${error?.stack ?? error}`);
          fail(502, error instanceof Error ? error.message : String(error));
        }
      });
    },
  };
}

/** 天体的精细预览和星系内地图的低精度模型靠开发服务器解码，不能进正式构建 */
const LOCAL_ONLY = /\/src\/modules\/items\/ui\/(preview\/(body|simple)\/|tabs\/BodyPreviewTab\.vue)/;

export const previewModules = (ids) =>
  ids.filter((id) => LOCAL_ONLY.test(id.replaceAll('\\', '/')));

/**
 * 正式构建里出现只在本地用的代码就让构建失败。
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
        this.error(`这些 3D 预览代码只在本地用，不能进正式构建：${found.join(', ')}`);
      }
    },
  };
}
