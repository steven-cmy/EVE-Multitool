/** 从开发服务器读预览用的模型（见 scripts/model-preview/plugin.mjs） */
import type { Localized } from '@/core/sde';
import { parseDds, type DdsImage } from './dds';

export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];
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
  /** 涂装图案会不会画在这个分区上 */
  patterned: boolean;
  glow: Vec3;
  /** 帆板纹样：第一个数是重复几次，第三个数是起伏 */
  sails?: Vec4;
  textures: TexturePaths;
}

export interface Placement {
  position: Vec3;
  rotation: Quat;
  scaling: Vec3;
}

/** 涂装图案的一层：沿 x 轴投到船体上，贴图越亮越换成 `material` */
export interface PatternLayer extends Placement {
  texture: string;
  /** 左右对称，按左右两边各投一次 */
  mirrored: boolean;
  wrap: ['repeat' | 'clamp' | 'border', 'repeat' | 'clamp' | 'border'];
  /** 数字是用船体自己的第几种材质 */
  material: SurfaceMaterial | number;
  /** 船体四种材质里哪些会被图案盖住，1 是会 */
  targets: Vec4;
}

/** 涂装 */
export interface ModelSkin {
  id: number;
  name: Localized;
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

/** 徽标的全息投影 */
export interface Hologram {
  /** 干扰纹、从上往下的亮带、横向扫描线 */
  noise: string;
  pulse: string;
  lines: string;
  /** 前两个数是缩放，后两个数是偏移 */
  noiseScale: Vec4;
  pulseScale: Vec4;
  /** 每秒移动多少：前两个数是干扰纹，后两个数是亮带 */
  scroll: Vec4;
  color: Vec3;
}

/** 循环变化的量：一个周期里等间隔的采样 */
export type Loops = Record<string, { period: number; values: unknown[] }>;

export interface EffectLight {
  position: Vec3;
  direction: Vec3;
  color: Vec3;
  radius: number;
  innerRadius: number;
  /** 照射范围的外、内角度；没有的是点光源 */
  cone?: [number, number];
  /** 第几条配光曲线 */
  profile?: number;
  /** 明暗起伏的幅度和快慢 */
  noise?: [number, number];
  loops?: Loops;
}

export interface EffectFlare {
  position: Vec3;
  size: [number, number];
  color: Vec3;
  /** 朝着镜头才看得见；`shrink` 的转开时变小，其余的变暗 */
  facing?: Vec3;
  shrink?: boolean;
  loops?: Loops;
}

interface EffectMeshBase {
  /** 没有的是一块边长 1 的方片 */
  geometry: string | null;
  mesh: number;
  area: number;
  count: number;
  matrix: number[];
  blend: 'add' | 'over' | 'solid';
  /** 绕自己的 y 轴转向镜头 */
  billboard?: boolean;
  loops?: Loops;
}
export type EffectMesh = EffectMeshBase &
  (
    | {
        kind: 'layers';
        color: Vec3;
        fresnel: [number, number];
        /** 两层图案和遮罩 */
        maps: (string | null)[];
        /** 前两个数是偏移，后两个数是缩放 */
        transforms: Vec4[];
        /** 前两个数是每秒移动多少，后两个数是偏移 */
        scrolls: Vec4[];
      }
    | { kind: 'surface'; glow: Vec3; materials: SurfaceMaterial[]; textures: TexturePaths }
    | { kind: 'flipbook'; maps: (string | null)[]; frames: [number, number]; at: number }
  );

export interface EffectState {
  lights: EffectLight[];
  flares: EffectFlare[];
  meshes: EffectMesh[];
}

/** 附带的灯光和特效：停着和全速两种样子 */
/** 刚打开时的灯光，每秒 `rate` 格：亮度，和离最后停下的位置还差的角度（弧度） */
export interface ModelIntro {
  rate: number;
  light: number[];
  turn: number[];
}

export interface ModelEffects {
  still: EffectState;
  moving: EffectState;
  /** 配光曲线：从光束中心到正后方的亮度 */
  profiles: number[][];
}

export interface ModelRecipe {
  geometry: { vertices: number; indices: number; areas: { start: number; count: number }[] };
  areas: HullArea[];
  pattern: PatternLayer[];
  decals: HullDecal[];
  lights: HullLight[];
  banners: HullBanner[];
  hologram?: Hologram;
  engines?: HullEngines;
  effects: ModelEffects;
  intro?: ModelIntro;
  /** 星云背景，立方体贴图 */
  sky: string;
  /** 没登录时用的徽标 */
  logos: Record<HullBanner['kind'], string>;
}

export interface ModelData {
  recipe: ModelRecipe;
  geometry: ArrayBuffer;
  /** 特效用的面片，键见 `meshKey` */
  shapes: Map<string, ArrayBuffer>;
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

/** 预览哪艘船；涂装许可证还带着涂装 */
export interface ModelTarget {
  ship: number;
  skin?: number;
}

interface ModelList {
  ships: number[];
  licenses: Record<number, ModelTarget>;
}

let list: Promise<ModelList> | undefined;

/** 这个物品预览什么；没有预览、读不到清单时是 undefined */
export const modelTarget = async (typeID: number): Promise<ModelTarget | undefined> => {
  list ??= request(`${BASE}/types.json`)
    .then((response) => response.json() as Promise<ModelList>)
    .catch((error) => {
      console.warn('[model preview] cannot read the model list:', error);
      list = undefined;
      return { ships: [], licenses: {} };
    });
  const { ships, licenses } = await list;
  return ships.includes(typeID) ? { ship: typeID } : licenses[typeID];
};

export const loadSkins = async (ship: number): Promise<ModelSkin[]> =>
  (await request(`${BASE}/${ship}/skins.json`)).json() as Promise<ModelSkin[]>;

export const meshKey = ({ geometry, mesh }: Pick<EffectMeshBase, 'geometry' | 'mesh'>): string =>
  geometry ? `${geometry}#${mesh}` : '';

const effectMeshes = ({ effects }: ModelRecipe): EffectMesh[] => [
  ...effects.still.meshes,
  ...effects.moving.meshes,
];

/** 要用的贴图，同一张只取一次 */
export const texturePaths = (recipe: ModelRecipe): string[] => [
  ...new Set([
    ...[...recipe.areas, ...recipe.decals].flatMap(
      (part) => Object.values(part.textures) as string[],
    ),
    ...recipe.pattern.map((layer) => layer.texture),
    ...(recipe.engines ? [recipe.engines.shapes] : []),
    ...Object.values(recipe.logos),
    ...(recipe.hologram
      ? [recipe.hologram.noise, recipe.hologram.pulse, recipe.hologram.lines]
      : []),
    ...effectMeshes(recipe).flatMap((item) =>
      item.kind === 'surface'
        ? (Object.values(item.textures) as string[])
        : item.maps.filter((path) => path !== null),
    ),
    recipe.sky,
  ]),
];

export const loadModel = async (
  { ship, skin }: ModelTarget,
  signal?: AbortSignal,
): Promise<ModelData> => {
  // 两个请求一起发，服务器只解码一次
  const [recipe, geometry] = await Promise.all([
    request(`${BASE}/${ship}.json${skin ? `?skin=${skin}` : ''}`, signal).then(
      (r) => r.json() as Promise<ModelRecipe>,
    ),
    request(`${BASE}/${ship}.bin`, signal).then((r) => r.arrayBuffer()),
  ]);
  const textures = new Map(
    await Promise.all(
      texturePaths(recipe).map(async (path): Promise<[string, DdsImage]> => {
        const response = await request(`${BASE}/file?path=${encodeURIComponent(path)}`, signal);
        return [path, parseDds(await response.arrayBuffer())];
      }),
    ),
  );
  const shapes = new Map(
    await Promise.all(
      [...new Set(effectMeshes(recipe).map(meshKey))]
        .filter((key) => key)
        .map(async (key): Promise<[string, ArrayBuffer]> => {
          const [path, index] = key.split('#');
          const url = `${BASE}/mesh?path=${encodeURIComponent(path!)}&index=${index}`;
          return [key, await (await request(url, signal)).arrayBuffer()];
        }),
    ),
  );
  return { recipe, geometry, textures, shapes };
};
