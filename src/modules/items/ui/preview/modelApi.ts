/** 从开发服务器读预览用的模型（见 scripts/model-preview/plugin.mjs） */
import { parseDds, type DdsImage } from './dds';

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export type TextureName =
  | 'albedo'
  | 'dirt'
  | 'glow'
  | 'material'
  | 'normal'
  | 'paintMask'
  | 'roughness'
  | 'sailsDetail'
  | 'fresnel'
  | 'transparency';
export type TexturePaths = Partial<Record<TextureName, string>>;

export interface SurfaceMaterial {
  diffuse: Vec3;
  fresnel: Vec3;
  dust: Vec3;
  gloss: number;
}

export interface HullArea {
  /** 模型里从第几个分区开始，连续几个 */
  index: number;
  count: number;
  type: string;
  heat: boolean;
  materials: SurfaceMaterial[];
  glow: Vec3;
  textures: TexturePaths;
}

export interface Placement {
  position: Vec3;
  rotation: Quat;
  scaling: Vec3;
}

export interface HullDecal extends Placement {
  name: string;
  kind: 'killmark' | 'logo' | 'marking';
  textures: TexturePaths;
  /** 贴在船体的哪些三角形上 */
  indices: number[];
  /** 击杀标记的颜色 */
  glow?: Vec3;
}

export interface HullBanner extends Placement {
  kind: 'corporation' | 'alliance';
  name: string;
}

export interface HullLight {
  position: Vec3;
  color: Vec3;
  blinkRate: number;
  blinkPhase: number;
  minScale: number;
  maxScale: number;
}

export interface HullEngines {
  /** `shape` 是喷口形状在图集里的编号 */
  nozzles: { transform: number[]; shape: number; trail: boolean }[];
  plume: [Vec3, Vec3];
  glow: { color: Vec3; size: number };
  halo: { color: Vec3; width: number; height: number };
  trail: Vec3;
  shapes: string;
  shapeCount: number;
}

export interface ModelRecipe {
  geometry: { vertices: number; indices: number; areas: { start: number; count: number }[] };
  areas: HullArea[];
  decals: HullDecal[];
  lights: HullLight[];
  banners: HullBanner[];
  engines?: HullEngines;
  /** 星云背景，立方体贴图 */
  sky: string;
  /** 没登录时用的徽标 */
  logos: Record<HullBanner['kind'], string>;
}

export interface ModelData {
  recipe: ModelRecipe;
  geometry: ArrayBuffer;
  textures: Map<string, DdsImage>;
}

const BASE = '/__model';

const request = async (url: string, signal?: AbortSignal): Promise<Response> => {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error((await response.text()).slice(0, 200) || `HTTP ${response.status}`);
  }
  return response;
};

let types: Promise<Set<number>> | undefined;

/** 这个物品有没有预览。读不到清单时当作没有 */
export const hasModel = async (typeID: number): Promise<boolean> => {
  types ??= request(`${BASE}/types.json`)
    .then(async (response) => new Set((await response.json()) as number[]))
    .catch((error) => {
      console.warn('[model preview] cannot read the model list:', error);
      types = undefined;
      return new Set<number>();
    });
  return (await types).has(typeID);
};

/** 要用的贴图，同一张只取一次 */
export const texturePaths = (recipe: ModelRecipe): string[] => [
  ...new Set([
    ...[...recipe.areas, ...recipe.decals].flatMap(
      (part) => Object.values(part.textures) as string[],
    ),
    ...(recipe.engines ? [recipe.engines.shapes] : []),
    ...Object.values(recipe.logos),
    recipe.sky,
  ]),
];

export const loadModel = async (typeID: number, signal?: AbortSignal): Promise<ModelData> => {
  // 两个请求一起发，服务器只解码一次
  const [recipe, geometry] = await Promise.all([
    request(`${BASE}/${typeID}.json`, signal).then((r) => r.json() as Promise<ModelRecipe>),
    request(`${BASE}/${typeID}.bin`, signal).then((r) => r.arrayBuffer()),
  ]);
  const textures = new Map(
    await Promise.all(
      texturePaths(recipe).map(async (path): Promise<[string, DdsImage]> => {
        const response = await request(`${BASE}/file?path=${encodeURIComponent(path)}`, signal);
        return [path, parseDds(await response.arrayBuffer())];
      }),
    ),
  );
  return { recipe, geometry, textures };
};
