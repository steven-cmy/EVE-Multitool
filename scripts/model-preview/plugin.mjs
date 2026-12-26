/**
 * 开发服务器上的 3D 模型预览接口。只在 `npm run dev` 时存在，正式构建里没有。
 *
 * - `/__model/types.json`：有预览的物品 ID；解码库没装时是空列表，页面上就不显示“预览”
 * - `/__model/<typeID>.json`：配方；`/__model/<typeID>.bin`：模型
 * - `/__model/file?path=res:/…dds`：贴图
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildRecipe, materialNames } from './recipe.mjs';
import { createResources } from './resources.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
/** 用算出来的地址导入：写成字面量会被打包进 vite 配置，没装解码库时配置就读不进来 */
const DECODER = pathToFileURL(path.join(HERE, 'decode.mjs')).href;
const FACTORY = 'res:/dx9/model/spaceobjectfactory';

/**
 * 物品 → 船体、势力、种族配方的名称（SDE graphics 的 sofHullName、sofFactionName、sofRaceName），
 * 和背景用的星云：势力首都星系所在星域的那一张（SDE mapRegions 的 nebulaID）。第一步只有裂谷级。
 */
const MODELS = new Map([
  [587, { hull: 'mf4_t1', faction: 'minmatarbase', race: 'minmatar', nebula: 'm02' }],
]);

const isInstalled = () =>
  existsSync(path.join(HERE, 'node_modules', '@carbonenginejs', 'runtime', 'package.json'));

function createModels(cacheDir) {
  const resources = createResources(cacheDir);
  const built = new Map();

  const need = async (name) => {
    const body = await resources.read(name);
    if (!body) {
      throw new Error(`not in the client resource list: ${name}`);
    }
    return body;
  };

  async function build(typeID) {
    const { hull: hullName, faction: factionName, race: raceName, nebula } = MODELS.get(typeID);
    const { decodeBlack, decodeGeometry } = await import(DECODER);
    const black = async (folder, name) =>
      decodeBlack(await need(`${FACTORY}/${folder}/${name}.black`));
    const [hull, faction, race, generic] = await Promise.all([
      black('hulls', hullName),
      black('factions', factionName),
      black('races', raceName),
      need(`${FACTORY}/generic.black`).then(decodeBlack),
    ]);
    const materials = Object.fromEntries(
      await Promise.all(
        materialNames(hull, faction).map(async (name) => [name, await black('materials', name)]),
      ),
    );
    const recipe = buildRecipe(hull, faction, materials, {
      race,
      nebula,
      logos: { corporation: generic.resPathDefaultCorp, alliance: generic.resPathDefaultAlliance },
    });
    const { data, info } = decodeGeometry(await need(recipe.geometry));
    return { json: JSON.stringify({ ...recipe, geometry: info }), data };
  }

  return {
    resources,
    /** 解码结果留在内存里；失败的不留，下次重试 */
    get(typeID) {
      let job = built.get(typeID);
      if (!job) {
        job = build(typeID).catch((error) => {
          built.delete(typeID);
          throw error;
        });
        built.set(typeID, job);
      }
      return job;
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
      let models;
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
          if (url.pathname === '/types.json') {
            send(
              req,
              res,
              'application/json',
              JSON.stringify(isInstalled() ? [...MODELS.keys()] : []),
            );
            return;
          }
          if (!isInstalled()) {
            fail(404, 'run: npm ci --prefix scripts/model-preview');
            return;
          }
          models ??= createModels(cacheDir);
          if (url.pathname === '/file') {
            const name = url.searchParams.get('path') ?? '';
            const body = /\.dds$/i.test(name) ? await models.resources.read(name) : undefined;
            if (body) {
              send(req, res, 'application/octet-stream', body);
            } else {
              fail(404, `not in the client resource list: ${name}`);
            }
            return;
          }
          const match = /^\/(\d+)\.(json|bin)$/.exec(url.pathname);
          if (!match || !MODELS.has(Number(match[1]))) {
            fail(404, 'no model');
            return;
          }
          const model = await models.get(Number(match[1]));
          if (match[2] === 'json') {
            send(req, res, 'application/json', model.json);
          } else {
            send(req, res, 'application/octet-stream', model.data);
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
