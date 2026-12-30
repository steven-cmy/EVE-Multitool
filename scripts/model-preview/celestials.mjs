/**
 * 恒星、行星、卫星的配方，和星系内地图用的低精度模型。不联网也不读 SDE：资源怎么取由调用的一方给，
 * 在浏览器的 Worker 里跑。参数里的文件名是 SDE graphics 的 graphicFile。
 */
import { ballFile, ballOf } from './balls.mjs';
import { bodyFile, isSkyBound, layersOf } from './bodies.mjs';
import { decodeBlack, decodeGeometry } from './decode.mjs';
import { flareFile, flareOf } from './flares.mjs';
import { buildSimple } from './simple.mjs';

/** @param tools read、has：按路径读资源、有没有这个资源；size：这些文件一共多少字节 */
export function createCelestials({ read, has, size }) {
  const need = async (name) => {
    const body = await read(name);
    if (!body) throw new Error(`not in the client resource list: ${name}`);
    return body;
  };
  /** 恒星的镜头光晕；没有的是 undefined */
  const flare = async (graphicFile) => {
    const file = flareFile(bodyFile(graphicFile));
    const body = file && (await read(file));
    return body ? flareOf(decodeBlack(body)) : undefined;
  };

  return {
    flare,
    /** 天体的精细配方 */
    async body(graphicFile, heightFiles = []) {
      const file = bodyFile(graphicFile);
      if (!file) throw new Error(`not a star, planet or moon: ${graphicFile}`);
      const [tree, light] = await Promise.all([need(file).then(decodeBlack), flare(graphicFile)]);
      const layers = layersOf(tree);
      // 有些配方写着客户端里已经没有的贴图
      await Promise.all(
        layers.flatMap(({ maps }) =>
          Object.entries(maps).map(async ([name, path]) => {
            if (!(await has(path))) delete maps[name];
          }),
        ),
      );
      return {
        file,
        skyBound: isSkyBound(tree),
        layers,
        ...(light && { flare: light }),
        heights: heightFiles.map((height) => ballFile(height) ?? null),
      };
    },
    /** 地图上的球用什么贴图和颜色 */
    async ball(graphicFile, patternFile) {
      const file = ballFile(graphicFile);
      const ball = file && ballOf(decodeBlack(await need(file)), ballFile(patternFile));
      if (!ball) throw new Error(`no texture for ${graphicFile}`);
      return ball;
    },
    /** 空间站、星门、小行星的低精度模型 */
    async simple(graphic, roomy) {
      if (!graphic.sofHullName) throw new Error('no hull recipe');
      const tools = { read, has, bytes: (name) => size([name]), decodeBlack, decodeGeometry };
      const found = await buildSimple(graphic, tools, roomy);
      if (!found) throw new Error('the model is too big');
      return found;
    },
  };
}
