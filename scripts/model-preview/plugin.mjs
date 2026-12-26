/**
 * 开发服务器上的 3D 模型预览接口。只在 `npm run dev` 时存在，正式构建里没有。
 *
 * - `/__model/types.json`：有预览的舰船和涂装许可证；解码库没装时是空的，页面上就不显示“预览”
 * - `/__model/<typeID>.json`：配方，`?skin=<skinID>` 是换上涂装的；`/__model/<typeID>.bin`：模型
 * - `/__model/<typeID>/skins.json`：这艘船的涂装；`/__model/skies.json`：可以换的天空盒
 * - `/__model/body.json?graphic=<graphicID>`：恒星、行星、卫星的配方
 * - `/__model/simple/<graphicID>.json`、`.bin`：低精度模型，星系内地图用
 * - `/__model/ball/<graphicID>.json?pattern=<graphicID>`：行星、卫星、恒星的贴图和颜色，星系内地图用
 * - `/__model/file?path=res:/…dds`：贴图，`&max=512` 只要不超过这么大的几级；`/__model/mesh?path=res:/…gr2&index=0`：特效用的面片
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { backdropOf, previewNebula } from './backdrop.mjs';
import { bodyFile, isSkyBound, layersOf } from './bodies.mjs';
import { effectPaths, effectsOf, INTRO_FILE, introOf, lightProfile } from './effects.mjs';
import { buildRecipe, materialNames, variantPath, visibleGroups } from './recipe.mjs';
import { createResources } from './resources.mjs';
import { ballFile, ballOf, shrinkDds } from './balls.mjs';
import { flareFile, flareOf } from './flares.mjs';
import { buildSimple } from './simple.mjs';
import { buildSkies } from './skies.mjs';
import { loadSkins, loadTables } from './skins.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
/** 用算出来的地址导入：写成字面量会被打包进 vite 配置，没装解码库时配置就读不进来 */
const DECODER = pathToFileURL(path.join(HERE, 'decode.mjs')).href;
const FACTORY = 'res:/dx9/model/spaceobjectfactory';

/**
 * 物品 → 船体、势力、种族配方的名称（SDE graphics 的 sofHullName、sofFactionName、sofRaceName），
 * 和客户端两种默认背景的名称：预览场景（星云）、信息窗口（势力徽标）。第一步只有裂谷级。
 */
const MODELS = new Map([
  [587, { hull: 'mf4_t1', faction: 'minmatarbase', race: 'minmatar', backdrop: 'minmatar' }],
]);

const isInstalled = () =>
  existsSync(path.join(HERE, 'node_modules', '@carbonenginejs', 'runtime', 'package.json'));

function createModels(cacheDir) {
  const resources = createResources(cacheDir);
  const built = new Map();
  /** 换涂装时模型不变，不重复解码 */
  const shapes = new Map();
  const geometryOf = async (name, decode) => {
    if (!shapes.has(name)) shapes.set(name, decode(await need(name)));
    return shapes.get(name);
  };
  let skins;
  const getSkins = () =>
    (skins ??= loadSkins(cacheDir, [...MODELS.keys()]).catch((error) => {
      skins = undefined;
      throw error;
    }));

  let skies;
  const getSkies = () =>
    (skies ??= Promise.all([resources.list(), loadTables(cacheDir, ['mapRegions', 'graphics'])])
      .then(([files, tables]) => buildSkies(files, tables))
      .catch((error) => {
        skies = undefined;
        throw error;
      }));

  const need = async (name) => {
    const body = await resources.read(name);
    if (!body) {
      throw new Error(`not in the client resource list: ${name}`);
    }
    return body;
  };

  /** 换用涂装子目录里的贴图，没有的保持原样 */
  const variants = async (textures, folder) =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(textures).map(async ([name, file]) => {
          const variant = variantPath(file, folder);
          return [name, (await resources.has(variant)) ? variant : file];
        }),
      ),
    );

  async function build(typeID, skinID) {
    const model = MODELS.get(typeID);
    const { hull: hullName, race: raceName, backdrop } = model;
    const look = skinID ? (await getSkins()).skins.get(skinID)?.look : undefined;
    const factionName = look?.faction ?? model.faction;
    const { decodeBlack, decodeGeometry } = await import(DECODER);
    const black = async (folder, name) =>
      decodeBlack(await need(`${FACTORY}/${folder}/${name}.black`));
    const [hull, faction, race, generic, pattern] = await Promise.all([
      black('hulls', hullName),
      black('factions', factionName),
      black('races', raceName),
      need(`${FACTORY}/generic.black`).then(decodeBlack),
      look?.pattern && black('patterns', look.pattern),
    ]);
    const materials = Object.fromEntries(
      await Promise.all(
        materialNames(hull, faction, look).map(async (name) => [
          name,
          await black('materials', name),
        ]),
      ),
    );
    const scene = async (name) => decodeBlack(await need(`res:/dx9/scene/${name}.black`));
    const nebula = previewNebula(await scene(`preview/${backdrop}`));
    if (!nebula) throw new Error(`no nebula in the preview scene: ${backdrop}`);
    const recipe = buildRecipe(hull, faction, materials, {
      race,
      nebula,
      generic,
      look,
      pattern,
    });
    const folder = look?.folder ?? faction.resPathInsert;
    for (const part of [...recipe.areas, ...recipe.decals]) {
      part.textures = await variants(part.textures, folder);
    }
    const groups = visibleGroups(faction);
    const trees = await Promise.all(
      effectPaths(hull, groups).map(async (name) => decodeBlack(await need(name))),
    );
    const { data, info, rig } = await geometryOf(recipe.geometry, decodeGeometry);
    const effects = effectsOf(trees, hull, faction, groups, rig?.clips);
    // 灯具的配光曲线：路径换成编号
    const lights = Object.values(effects).flatMap((state) => state.lights);
    const files = [...new Set(lights.map((light) => light.profile).filter(Boolean))];
    for (const light of lights) {
      if (light.profile) light.profile = files.indexOf(light.profile);
    }
    effects.profiles = await Promise.all(
      files.map(async (name) => lightProfile(Buffer.from(await need(name)))),
    );
    const intro = introOf(decodeBlack(await need(INTRO_FILE)));
    return {
      json: JSON.stringify({
        ...recipe,
        effects,
        intro,
        rig,
        backdrop: backdropOf(await scene(`showinfo/showinfo_background_${backdrop}_01a`)),
        geometry: info,
      }),
      data,
    };
  }

  /** 低精度模型，按 graphicID；只有势力配方拼出来的那些才有 */
  let graphics;
  const simple = new Map();
  const graphicOf = async (graphicID) => {
    graphics ??= loadTables(cacheDir, ['graphics']).then(
      (tables) => new Map(tables.graphics.map((row) => [row.graphicID, row])),
    );
    const graphic = await graphics.catch((error) => {
      graphics = undefined;
      throw error;
    });
    return graphic.get(graphicID);
  };
  const getSimple = async (graphicID) => {
    const row = await graphicOf(graphicID);
    if (!row?.sofHullName) return undefined;
    if (!simple.has(graphicID)) {
      const job = import(DECODER)
        .then((decoder) => buildSimple(row, { ...resources, ...decoder }))
        .catch((error) => {
          simple.delete(graphicID);
          throw error;
        });
      simple.set(graphicID, job);
    }
    return simple.get(graphicID);
  };
  const getBall = async (graphicID, pattern) => {
    const file = ballFile((await graphicOf(graphicID))?.graphicFile);
    if (!file) return undefined;
    const { decodeBlack } = await import(DECODER);
    const map = pattern && ballFile((await graphicOf(pattern))?.graphicFile);
    return ballOf(decodeBlack(await need(file)), map);
  };
  /** 恒星的镜头光晕 */
  const getFlare = async (sunFile) => {
    const file = flareFile(sunFile);
    if (!file || !(await resources.has(file))) return undefined;
    const { decodeBlack } = await import(DECODER);
    return flareOf(decodeBlack(await need(file)));
  };
  /** 天体的配方；不是天体的返回 undefined */
  const getBody = async (graphicID) => {
    const file = bodyFile((await graphicOf(graphicID))?.graphicFile);
    const body = file && (await resources.read(file));
    if (!body) return undefined;
    const { decodeBlack } = await import(DECODER);
    const tree = decodeBlack(body);
    const layers = layersOf(tree);
    // 有些配方写着客户端里已经没有的贴图
    for (const { maps } of layers) {
      for (const [name, path] of Object.entries(maps)) {
        if (!(await resources.has(path))) delete maps[name];
      }
    }
    const flare = await getFlare(file);
    return { skyBound: isSkyBound(tree), layers, ...(flare && { flare }) };
  };

  return {
    resources,
    getBody,
    getSkins,
    getSkies,
    getSimple,
    getBall,
    /** 解码结果留在内存里；失败的不留，下次重试 */
    get(typeID, skinID) {
      const key = `${typeID}:${skinID ?? ''}`;
      let job = built.get(key);
      if (!job) {
        job = build(typeID, skinID).catch((error) => {
          built.delete(key);
          throw error;
        });
        built.set(key, job);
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
          if (url.pathname === '/types.json' && !isInstalled()) {
            send(req, res, 'application/json', JSON.stringify({ ships: [], licenses: {} }));
            return;
          }
          if (!isInstalled()) {
            fail(404, 'run: npm ci --prefix scripts/model-preview');
            return;
          }
          models ??= createModels(cacheDir);
          if (url.pathname === '/types.json') {
            // 涂装数据取不到时，舰船照样能看
            const licenses = await models.getSkins().then(
              (found) => found.licenses,
              (error) => {
                server.config.logger.error(`[model-preview] ${error?.stack ?? error}`);
                return {};
              },
            );
            send(
              req,
              res,
              'application/json',
              JSON.stringify({ ships: [...MODELS.keys()], licenses, bodies: true }),
            );
            return;
          }
          if (url.pathname === '/body.json') {
            const body = await models.getBody(Number(url.searchParams.get('graphic')));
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
              const { decodeEffectMesh } = await import(DECODER);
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
          const match = /^\/(\d+)(\.json|\.bin|\/skins\.json)$/.exec(url.pathname);
          const typeID = Number(match?.[1]);
          if (!match || !MODELS.has(typeID)) {
            fail(404, 'no model');
            return;
          }
          if (match[2] === '/skins.json') {
            const list = [...(await models.getSkins()).skins.values()]
              .filter((skin) => skin.ships.includes(typeID))
              .map(({ id, name }) => ({ id, name }));
            send(req, res, 'application/json', JSON.stringify(list));
            return;
          }
          const skinID = Number(url.searchParams.get('skin')) || undefined;
          if (skinID && !(await models.getSkins()).skins.get(skinID)?.ships.includes(typeID)) {
            fail(404, 'no such SKIN');
            return;
          }
          const model = await models.get(typeID, skinID);
          if (match[2] === '.json') {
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
