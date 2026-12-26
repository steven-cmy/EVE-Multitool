/** 从开发服务器读恒星、行星、卫星的配方、网格和贴图（见 scripts/model-preview/bodies.mjs） */
import type { Flare } from '../../../../../../scripts/model-preview/flares.mjs';
import type { DdsImage } from '../dds';
import { loadTexture, request } from '../modelApi';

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
}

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
 * @param graphicID SDE 里这个天体的外形
 * @param draws 画不画这一层；不画的不用下载
 */
export async function loadBody(
  graphicID: number,
  draws: (layer: BodyLayer) => boolean,
  signal?: AbortSignal,
): Promise<BodyData> {
  const recipe = (await (
    await request(`/__model/body.json?graphic=${graphicID}`, signal)
  ).json()) as BodyRecipe;
  recipe.layers = recipe.layers.filter(draws);
  const { layers, flare } = recipe;
  const [meshes, textures] = await Promise.all([
    each([...layers.map(meshOf), ...(flare ? [`${flare.geometry}#0`] : [])], async (key) => {
      const [path, index] = key.split('#');
      const url = `/__model/mesh?path=${encodeURIComponent(path!)}&index=${index}`;
      return (await request(url, signal)).arrayBuffer();
    }),
    each(
      [...layers, ...(flare?.parts ?? [])].flatMap(({ maps }) => Object.values(maps)),
      (path) => loadTexture(path, signal),
    ),
  ]);
  return { recipe, meshes, textures };
}
