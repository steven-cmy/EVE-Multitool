/** 恒星、行星、卫星的配方、网格和贴图；配方在 Worker 里解码（见 scripts/model-preview/celestials.mjs） */
import { getSdeRecord } from '@/core/sde/queries';
import type { Flare } from '../../../../../../scripts/model-preview/flares.mjs';
import type { DdsImage } from '../dds';
import { decode } from '../decoder';
import { loadMesh, loadTexture } from '../modelApi';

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
  /** 客户端里的外形文件 */
  file: string;
  /** 画在天空里的，只能从固定的方向看 */
  skyBound: boolean;
  layers: BodyLayer[];
  /** 恒星的镜头光晕 */
  flare?: Flare;
  /** 高度图的路径，和 `BodyLook.heights` 的顺序一样 */
  heights: (string | null)[];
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

/** 贴图最大多大；行星的原图有 4096，占显存太多，下载也慢 */
const MAX_TEXTURE = 2048;

const fileOf = async (graphicID?: number): Promise<string | undefined> =>
  graphicID ? (await getSdeRecord('graphics', graphicID))?.graphicFile : undefined;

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
  const [file, ...heights] = await Promise.all([look.recipe, ...(look.heights ?? [])].map(fileOf));
  signal?.throwIfAborted();
  const recipe = await decode('body', file, heights);
  signal?.throwIfAborted();
  recipe.layers = recipe.layers.filter(draws);
  if (look.star) {
    // 只要它的光晕；取不到不影响行星
    recipe.flare = await fileOf(look.star)
      .then((star) => decode('flare', star))
      .catch(() => undefined);
    signal?.throwIfAborted();
  }
  const { layers, flare } = recipe;
  const [meshes, textures] = await Promise.all([
    each([...layers.map(meshOf), ...(flare ? [`${flare.geometry}#0`] : [])], loadMesh),
    each(
      [
        ...[...layers, ...(flare?.parts ?? [])].flatMap(({ maps }) => Object.values(maps)),
        ...recipe.heights.filter((path) => path !== null),
      ],
      (path) => loadTexture(path, signal, MAX_TEXTURE),
    ),
  ]);
  return { recipe, meshes, textures };
}
