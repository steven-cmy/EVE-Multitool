/** 虫洞的网格和贴图，都从客户端取；每个文件只下载一次 */
import type { DdsImage } from '../dds';
import { loadMesh, loadTexture } from '../modelApi';

/** 光晕按能通过的最大舰船分四种 */
export type HoleSize = 'small' | 'medium' | 'large' | 'xl';
export interface HoleLook {
  /** 对面的星云，客户端的文件名，例如 a01、wormhole_class_01 */
  sky: string;
  size: HoleSize;
  /** 剩余质量：0 充足，1 不到一半，2 濒临崩溃 */
  mass: 0 | 1 | 2;
  /** 剩余时间：0 充足，1 开始衰减，2 即将消失 */
  age: 0 | 1 | 2;
  /** 看对面的天空，不看虫洞 */
  through: boolean;
}

const caustic = (name: string) => `res:/texture/fx/caustics/caustic_${name}.dds`;
const gradient = (name: string) => `res:/texture/fx/gradients/${name}.dds`;

export const FUNNEL = 'res:/graphics/generic/vortex/wormhole_doublesidedfixeduvs.gr2#0';
export const FUNNEL_MAPS = {
  fade: 'res:/texture/sprite/wormholegradient.dds',
  waves: 'res:/texture/sprite/warptunnel3_n.dds',
};
export const HALO_MAPS = {
  first: caustic('13c2'),
  second: caustic('13b'),
  third: caustic('11f'),
  streakMask: gradient('squaremask_x8_02c'),
  glowMask: gradient('squaremask_x8_02d'),
};

export interface Halo {
  mesh: string;
  ramp: string;
  rotation: [number, number, number, number];
  /** 客户端的 DiffuseColor */
  color: [number, number, number];
  /** 客户端的 Brightness */
  brightness: number;
  /** 细丝、底光各自的亮度：照游戏截图调的，客户端的着色器读不到 */
  gains: [number, number];
  /** 第二层细丝用哪张贴图 */
  second: 'first' | 'second';
  /** 底光第一张贴图横向铺几遍 */
  repeat: number;
  /** 网格的两个分区，依次是细丝和底光 */
  areas: [number, number];
}
const filaments = (letter: string) =>
  `res:/graphics/generic/custom/wormholefilaments_01${letter}.gr2#0`;
export const HALOS: Record<HoleSize, Halo> = {
  small: {
    mesh: filaments('a'),
    ramp: gradient('wormholegrad_s_01a'),
    rotation: [0, 0.1243, 0, 0.9922],
    color: [0.1882, 0.3333, 0.5529],
    brightness: 0.125,
    gains: [0.7, 0.28],
    second: 'second',
    repeat: 0.42,
    areas: [0, 1],
  },
  medium: {
    mesh: filaments('b'),
    ramp: gradient('wormholegrad_m_01a'),
    rotation: [0, 0.1518, 0, 0.9884],
    color: [0.2824, 0.4902, 0.5294],
    brightness: 0.0828,
    gains: [0.7, 0.15],
    second: 'second',
    repeat: 1,
    areas: [0, 1],
  },
  large: {
    mesh: filaments('c'),
    ramp: gradient('wormholegrad_01c'),
    rotation: [0, 0.0727, 0, 0.9974],
    color: [0.4392, 0.451, 0.4157],
    brightness: 0.069,
    gains: [1.5, 0.22],
    second: 'first',
    repeat: 1,
    areas: [0, 1],
  },
  xl: {
    mesh: filaments('d'),
    ramp: gradient('wormholegrad_xl_01a'),
    rotation: [0, 0.1243, 0, 0.9922],
    color: [0.5804, 0.3255, 0.1725],
    brightness: 0.0828,
    gains: [0.8, 0.18],
    second: 'second',
    repeat: 1,
    areas: [1, 0],
  },
};

/** 这一侧的天空：用一张暗的，虫洞看得清楚 */
export const HERE = 'g11';

/** 星云的文件；席拉那张没有 `_cube` */
export const skyFile = (sky: string, kind: 'refl' | 'lowdetail'): string => {
  const folder = sky.startsWith('wormhole_') ? 'wormholes' : 'universe';
  const cube = sky === 'wormhole_class_00' ? '' : '_cube';
  return `res:/dx9/scene/${folder}/${sky}${cube}_${kind}.dds`;
};

/** 背景是衬托，用小图；看对面的天空用最大的 */
const BACKGROUND = 256;

export interface HoleFiles {
  meshes: Map<string, ArrayBuffer>;
  /** 键是路径 */
  textures: Map<string, DdsImage>;
}

const meshes = new Map<string, Promise<ArrayBuffer>>();
const textures = new Map<string, Promise<DdsImage>>();
const once = <T>(files: Map<string, Promise<T>>, key: string, load: () => Promise<T>) => {
  let job = files.get(key);
  if (!job) {
    job = load();
    files.set(key, job);
    // 失败的不留，下次重新下载
    job.catch(() => files.delete(key));
  }
  return job;
};

/** 这个样子要用到哪些文件 */
export const filesOf = ({ sky, size, through }: HoleLook): { meshes: string[]; maps: string[] } =>
  through
    ? { meshes: [], maps: [skyFile(sky, 'lowdetail')] }
    : {
        meshes: [FUNNEL, HALOS[size].mesh],
        maps: [
          ...Object.values(FUNNEL_MAPS),
          ...Object.values(HALO_MAPS),
          HALOS[size].ramp,
          skyFile(sky, 'refl'),
          skyFile(HERE, 'refl'),
        ],
      };

/** 背景单独一张：和对面的天空可能是同一个文件，大小不同 */
export const BACKGROUND_KEY = `${skyFile(HERE, 'lowdetail')}?${BACKGROUND}`;

export async function loadHole(look: HoleLook): Promise<HoleFiles> {
  const wanted = filesOf(look);
  const [models, images] = await Promise.all([
    Promise.all(
      wanted.meshes.map(
        async (key) => [key, await once(meshes, key, () => loadMesh(key))] as const,
      ),
    ),
    Promise.all([
      ...wanted.maps.map(
        async (path) => [path, await once(textures, path, () => loadTexture(path))] as const,
      ),
      once(textures, BACKGROUND_KEY, () =>
        loadTexture(skyFile(HERE, 'lowdetail'), undefined, BACKGROUND),
      ).then((image) => [BACKGROUND_KEY, image] as const),
    ]),
  ]);
  return { meshes: new Map(models), textures: new Map(images) };
}
