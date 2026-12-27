/** 从开发服务器读恒星、行星、卫星的配方、网格和贴图（见 scripts/model-preview/bodies.mjs） */
import type { Flare } from '../../../../../../scripts/model-preview/flares.mjs';
import { parseDds, type DdsImage } from '../dds';
import { loadMesh } from '../modelApi';
import { request } from '../source';

/** 天体的一层：一个网格分区和它的着色器 */
export interface BodyLayer {
  name: string;
  /** 它上一级容器的名称 */
  group: string;
  /** 客户端着色器的文件名，不带扩展名 */
  shader: string;
  params: Record<string, number[]>;
  maps: Record<string, string>;
  options: Record<string, string>;
  geometry: string;
  mesh: number;
  area: number;
  count: number;
  blend: 'solid' | 'over' | 'add';
  matrix: number[];
  /** 正对镜头的：这是它的位置和大小，`matrix` 是转过来以后的 */
  facing?: number[];
}

export interface BodyRecipe {
  /** 画在天空里的，只能从固定的方向看 */
  skyBound: boolean;
  layers: BodyLayer[];
  /** 恒星的镜头光晕 */
  flare?: Flare;
  /** 高度图的路径，和请求时的顺序一样 */
  heights?: (string | null)[];
}

/** 一颗天体用什么画；编号都是 graphicID */
export interface BodyLook {
  recipe: number;
  /** 行星、卫星的两张高度图 */
  heights?: (number | undefined)[];
  /** 照着它的恒星 */
  star?: number;
  /** 有城市灯光 */
  populated?: boolean;
  /** 天体的 ID，让用同一套配方的长得不一样 */
  seed?: number;
}

/** 贴图最大多大；行星的原图有 4096，占显存太多，由开发服务器去掉更大的几级 */
const MAX_TEXTURE = 2048;

const loadTexture = async (path: string, signal?: AbortSignal): Promise<DdsImage> => {
  const url = `/__model/file?path=${encodeURIComponent(path)}&max=${MAX_TEXTURE}`;
  return parseDds(await (await request(url, signal)).arrayBuffer());
};

export interface BodyData {
  recipe: BodyRecipe;
  /** 键见 `meshOf` */
  meshes: Map<string, ArrayBuffer>;
  textures: Map<string, DdsImage>;
}

export const meshOf = ({ geometry, mesh }: BodyLayer): string => `${geometry}#${mesh}`;

const each = async <T>(keys: Iterable<string>, load: (key: string) => Promise<T>) =>
  new Map(
    await Promise.all([...new Set(keys)].map(async (key) => [key, await load(key)] as const)),
  );

/**
 * @param draws 画不画这一层；不画的不用下载
 */
export async function loadBody(
  look: BodyLook,
  draws: (layer: BodyLayer) => boolean,
  signal?: AbortSignal,
): Promise<BodyData> {
  const recipe = (await (
    await request(
      `/__model/body.json?graphic=${look.recipe}&heights=${(look.heights ?? []).map((id) => id ?? '').join()}`,
      signal,
    )
  ).json()) as BodyRecipe;
  recipe.layers = recipe.layers.filter(draws);
  if (look.star) {
    // 只要它的光晕；取不到不影响行星
    const star = await request(`/__model/body.json?graphic=${look.star}`, signal)
      .then((response) => response.json() as Promise<BodyRecipe>)
      .catch(() => undefined);
    signal?.throwIfAborted();
    recipe.flare = star?.flare;
  }
  const { layers, flare } = recipe;
  const [meshes, textures] = await Promise.all([
    each([...layers.map(meshOf), ...(flare ? [`${flare.geometry}#0`] : [])], loadMesh),
    each(
      [
        ...[...layers, ...(flare?.parts ?? [])].flatMap(({ maps }) => Object.values(maps)),
        ...(recipe.heights ?? []).filter((path) => path !== null),
      ],
      (path) => loadTexture(path, signal),
    ),
  ]);
  return { recipe, meshes, textures };
}
