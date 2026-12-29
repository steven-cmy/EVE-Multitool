/**
 * 开发服务器上的 3D 模型预览接口，只在 `npm run dev` 时存在。
 *
 * 和后端的 models 模块（server/crates/mod-models）一样，开发时不用另外起后端：
 * - `/__model/folder?path=res:/…`：一个目录里有哪些文件、从哪里下载
 * - `/__model/files/<下载路径>.bin`：转发 CCP 资源服务器上的文件，贴图加 `?max=`（256、512、1024 或 2048）只要不超过这么大的几级
 *
 * 哪些物品有模型、用哪几份配方见 scripts/modelLists.mjs，和别的 SDE 索引一起生成。
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { buildModels, MODEL_TABLES } from './models.mjs';
import { createResources } from './resources.mjs';
import { loadTables } from './sde.mjs';
import { shrinkDds } from './balls.mjs';
import { buildSkins, lookOf, SKIN_TABLES } from './skins.mjs';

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

  return {
    resources,
    getModels,
    getSkins,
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
            const max = Number(url.searchParams.get('max'));
            res.end(max ? shrinkDds(body, max) : body);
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
