/** 预览用的模型：清单见 lists.ts，文件的下载见 source.ts，解码在 Worker 里 */
import { modelsReady } from '@/core/backend/models';
import type { Localized } from '@/core/sde';
import type { ModelQuality } from '@/shared/quality/quality';
import type { Live, LiveInput } from '../../../../../scripts/model-preview/live.mjs';
import type { ShowPlace } from '../../../../../scripts/model-preview/shows.mjs';
import { shrinkDds } from '../../../../../scripts/model-preview/balls.mjs';
import { buildSkies, SKY_FOLDERS } from '../../../../../scripts/model-preview/skies.mjs';
import { parseDds, type DdsImage } from './dds';
import { source } from './clientFiles';
import { decode, type Chosen } from './decoder';
import { loadModelRecipes, loadModelTypes, modelIn, positionIn, sourceIn, wreckIn } from './lists';
import { readRoutes, spotsKey, type TrafficData } from './traffic';

export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];
export type Quat = [number, number, number, number];
export type TextureName =
  | 'albedo'
  | 'alphaThreshold'
  | 'detail1'
  | 'detail2'
  | 'detail3'
  | 'dirt'
  | 'glow'
  | 'hole'
  | 'insideCube'
  | 'material'
  | 'normal'
  | 'oilFilmLookup'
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
  /** 不写的是不透明的；`clip` 有镂空，`glass` 半透明 */
  surface?: 'clip' | 'glass';
  heat: boolean;
  materials: SurfaceMaterial[];
  /** 涂装图案会不会画在这个分区上 */
  patterned: boolean;
  glow: Vec3;
  /** 炮台埋在船体里的底座不画：比这个高度低的部分 */
  cut?: number;
  /** 帆板纹样：第一个数是重复几次，第三个数是起伏 */
  sails?: Vec4;
  /** 重复铺开的细节，每层是 [重复几次, 强度, 转多少弧度]；`selector` 是四种材质各用多少 */
  details?: { layers: Vec3[]; selector: number[]; albedo: Vec3; fresnel: Vec3 };
  /** 烧痕：烟灰贴图重复几次，烧得多重，最多盖掉多少，烟灰的颜色 */
  burn?: { repeat: number; strength: number; most: number; color: Vec3 };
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
  look: SkinLook;
}

/** 换掉配方里的哪些东西；没写的用原来的 */
export interface SkinLook {
  faction?: string;
  materials: (string | null | undefined)[];
  pattern?: string;
  patternMaterials: (string | null | undefined)[];
  folder?: string;
}

/** 一件物品用哪份船体、势力、种族配方 */
export interface ModelSource {
  /** 炮台、发射器这类装备的配方；它们没有船体配方，`hull` 是空的 */
  turret?: string;
  /** 导弹、炸弹的弹体 */
  missile?: string;
  hull: string;
  faction: string;
  race: string;
  backdrop: string;
  /** 能跃迁 */
  warps?: boolean;
  /** NPC：没有击杀标记和徽标 */
  npc?: boolean;
  /** 有的特别版自己带一套材质 */
  look?: SkinLook;
  /** 只有三级战略巡洋舰有：四个子系统位各有哪几种 */
  slots?: { name: Localized; options: { id: number; variant: number; name: Localized }[] }[];
  /** 能换的涂装 */
  skins: ModelSkin[];
}

/** 护盾、电弧这类只发光的分区 */
export interface EnergyArea {
  index: number;
  count: number;
  textures: Partial<Record<'layer1' | 'layer2' | 'layerMask', string>>;
  color: Vec3;
  /** 正对着看时的亮度，和越斜越亮的次方 */
  fresnel: [number, number];
  layers: { scale: [number, number]; scroll: [number, number] }[];
}

/** 盖在整艘船上的一层冰霜，见 scripts/model-preview/overlay.mjs */
export interface HullOverlay {
  center: Vec3;
  reach: Vec3;
  color: Vec3;
  /** 次方、强度、底子；强度是负数的正对着看最亮 */
  fresnel: Vec3;
  /** 立体贴图重复几次 */
  scales: [number, number];
  /** 离 `center` 多远的地方有冰，换算到遮罩贴图上 */
  mask: { center: Vec3; scale: [number, number]; offset: [number, number] };
  textures: Partial<Record<'volume' | 'mask', string>>;
}

export interface HullDecal extends Placement {
  name: string;
  /** 跟着哪根骨骼动，`ModelRig.bindings` 里的编号，没有的固定不动；位置都是船体没变形时的 */
  bone?: number;
  kind: 'killmark' | 'logo' | 'marking' | 'glow' | 'hole';
  /** 贴在哪个分区上 */
  area: number;
  textures: TexturePaths;
  /** 贴在船体的哪些三角形上 */
  indices: number[];
  /** 击杀标记、发光贴花和破洞边缘余烬的颜色 */
  glow?: Vec3;
  /** 涂装的破洞里，灯的颜色 */
  lamp?: Vec3;
}

export interface HullBanner extends Placement {
  kind: 'corporation' | 'alliance';
  name: string;
  bone?: number;
}

export interface HullLight {
  bone?: number;
  position: Vec3;
  color: Vec3;
  blinkRate: number;
  blinkPhase: number;
  minScale: number;
  maxScale: number;
}

/** 一层火焰的颜色和噪声。频率的前三个数是空间里的，第四个乘速度；幅度分喷口处和末端 */
export interface PlumeLayer {
  color: Vec3;
  speed: number;
  frequency: Vec4;
  start: Vec4;
  end: Vec4;
}

export interface HullEngines {
  /** `shapes` 是两层火焰的喷口形状在图集里的编号 */
  nozzles: { transform: number[]; shapes: [number, number]; trail: boolean; lamp: number }[];
  /** 火焰一直全开，不看航速：无人机 */
  alwaysOn: boolean;
  plume: [PlumeLayer, PlumeLayer];
  glow: { color: Vec3; size: number };
  /** `round` 是圆的那团的大小，`width`、`height` 是横着拉长的那条 */
  halo: { color: Vec3; round: number; width: number; height: number };
  /** 每个喷口带一盏灯，照亮附近的船体；两个数或两种颜色分别是平时和跃迁 */
  lamp?: { radius: [number, number]; color: [Vec3, Vec3]; offset: number; noise: [number, number] };
  /** 跃迁时换成这些颜色 */
  warp: { plume: [PlumeLayer, PlumeLayer]; glow: Vec3; halo: Vec3 };
  trail: Vec3;
  shapes: string;
  shapeCount: number;
  /** 两层火焰沿长度变化的渐变图，上面四行平时用，下面四行跃迁用 */
  gradients: [string, string];
  /** 立体噪声图 */
  noise: string;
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

/** 灯、光斑、面片共有的：跟着哪根骨骼动，这一刻显示不显示（默认显示） */
export interface EffectPart {
  bone?: number;
  /** 骨骼的移动发生在这个变换之前 */
  around?: number[];
  shown?: boolean;
  loops?: Loops;
  /** 跟着引擎亮：颜色乘出力的几次方，见 live.mjs */
  thrust?: number;
}

export interface EffectLight extends EffectPart {
  position: Vec3;
  direction: Vec3;
  color: Vec3;
  radius: number;
  innerRadius: number;
  /** 照射范围的外、内角度；没有的是点光源 */
  cone?: [number, number];
  /** 配光曲线的路径，见 `ModelEffects.profiles` */
  profile?: string;
  /** 明暗起伏的幅度和快慢 */
  noise?: [number, number];
  /** 喷口的灯：跃迁时的半径和颜色，平时的写在上面；半径再乘火焰的强度 */
  engine?: { radius: number; color: Vec3 };
}

export interface EffectFlare extends EffectPart {
  position: Vec3;
  size: [number, number];
  color: Vec3;
  /** 朝着镜头才看得见；`shrink` 的转开时变小，其余的变暗 */
  facing?: Vec3;
  shrink?: boolean;
  /** 往外暗得更快，中心正好是 `color` 的颜色 */
  soft?: boolean;
  /** 探照灯的光斑：中心很亮，往外很快变暗 */
  sharp?: boolean;
  /** 比船体大得多，画在船体后面 */
  behind?: boolean;
}

interface EffectMeshBase extends EffectPart {
  /** 没有的是一块边长 1 的方片 */
  geometry: string | null;
  mesh: number;
  area: number;
  count: number;
  matrix: number[];
  blend: 'add' | 'over' | 'solid';
  /** 绕自己的 y 轴转向镜头 */
  billboard?: boolean;
}
export type EffectMesh = EffectMeshBase &
  (
    | {
        kind: 'layers';
        /** 贴图是屏幕上的颜色，要换成亮度 */
        srgb?: boolean;
        color: Vec3;
        fresnel: [number, number];
        /** 边缘的明暗再加多少，负数是压暗 */
        floor?: number;
        /** 两层图案，遮罩，第三层图案 */
        maps: (string | null)[];
        /** 前两个数是偏移，后两个数是缩放 */
        transforms: Vec4[];
        /** 前两个数是每秒移动多少，后两个数是偏移 */
        scrolls: Vec4[];
      }
    | {
        /** 发光的椭球 */
        kind: 'haze';
        color: Vec3;
        /** 越大越往中间收 */
        falloff: number;
        /** 中间的光源：占椭球多大，多亮 */
        source: [number, number];
        /** 只照亮船体，空处不亮 */
        onHull?: boolean;
      }
    | {
        kind: 'surface';
        /** 和船体一样不透明；不写的是玻璃 */
        opaque?: boolean;
        glow: Vec3;
        materials: SurfaceMaterial[];
        textures: TexturePaths;
      }
    | {
        /** 不受光的一张贴图；没有贴图的是圆形光斑 */
        kind: 'flat';
        color: Vec3;
        /** 光斑外圈的颜色 */
        outer?: Vec3;
        /** 横着的颜色条从中心读到边缘 */
        round?: boolean;
        /** 盖住后面多少 */
        cover: number;
        maps: (string | null)[];
        transform: Vec4;
      }
    | {
        /** 立体贴图裹着的壳：两次取样相乘，再乘边缘明暗和遮罩 */
        kind: 'shell';
        color: Vec3;
        /** 盖住后面多少 */
        cover: number;
        /** 快慢、强弱、打底 */
        fresnel: Vec3;
        /** 第一个数是缩放，后三个是偏移 */
        layers: Vec4[];
        /** 每秒移动多少 */
        drifts: Vec3[];
        /** 按离 `center` 的远近取遮罩；`scroll` 前两个数是每秒移动多少，后两个是偏移 */
        mask: { center: Vec3; scale: [number, number]; scroll: Vec4 };
        /** 立体贴图，遮罩 */
        maps: (string | null)[];
      }
    | {
        kind: 'flipbook';
        maps: (string | null)[];
        frames: [number, number];
        at: number;
        fresnel: [number, number];
      }
  );

/** 往外冒烟或火花的一处。受力都是每秒改变多少速度 */
export interface ParticleEmitter extends EffectPart {
  position: Vec3;
  direction: Vec3;
  /** 每秒几颗 */
  rate: number;
  radius: number;
  /** 偏离方向的内、外角度，弧度 */
  angles: [number, number];
  speed: [number, number];
  /** 活几秒 */
  life: [number, number];
  /** 刚出来、中间和消失时的大小；`variance` 是最多再大几倍 */
  sizes: Vec3;
  variance: number;
  /** 一生里的四个颜色和透明度，连着排 */
  colors: number[];
  midpoint: number;
  /** 用第几张图，见 `PARTICLE_ATLAS` */
  tile: number;
  drag: number;
  gravity: number;
  turbulence: number;
  frequency: number;
  /** 正数是每秒转多少弧度，负数是沿速度方向拉长多少 */
  spin: number;
  /** 强度是负数的往外推 */
  attractor?: { position: Vec3; strength: number };
  /**
   * 发射器自己在动时按走了多远冒：每米几颗、一次最多几颗；一次走得比 `farthest` 还远的是换了地方，不冒。
   * `carry` 是带上发射器速度的几成
   */
  trail?: { density: number; densest: number; farthest: number; carry: number };
}

/** 星门核心射出的光束：一条条顺着自己 z 轴往外飞的光丝。范围都是 [最小, 最大] */
export interface EffectBeam extends EffectPart {
  matrix: number[];
  /** 每秒几条 */
  rate: number;
  /** 活几秒 */
  life: [number, number];
  size: [number, number];
  /** 从多远的地方出来，散在多大的圆盘里 */
  start: number;
  radius: number;
  force: number;
  drag: number;
  color: Vec3;
  /** 长度是速度的多少倍 */
  stretch: number;
  /** 两层图案和遮罩 */
  maps: (string | null)[];
  scales: [number, number][];
  /** 图案每秒移动多少 */
  speeds: [number, number][];
}

type Range<T> = [T, T];
/** 老式粒子的一处发射，见 scripts/model-preview/dust.mjs */
export interface DustSource {
  /** 往哪一组里加，是 `EffectDust.number` */
  into: number;
  /** 每秒几颗；`most` 是一共最多几颗 */
  rate: number;
  most?: number;
  /** 每个量的最小、最大值；有第三项的取整数 */
  ranges: Partial<Record<'life' | 'mass' | 'size' | 'spin' | 'turn' | 'tile' | 'shift', Vec4[]>>;
  /** 从一段球壳上往外冒，角度单位是度；两个位置的在它们之间随机挑 */
  shape: {
    at: Vec3[];
    turned: Quat[];
    phi: Range<number>;
    theta: Range<number>;
    radius: Range<number>;
    exponent: number;
    speed: Range<number>;
    /** 带走多少原来那颗的速度 */
    carry: number;
  };
}
/** 从一颗老式粒子身上冒出来的烟和火花；`density` 是每走一米几颗 */
export type DustSpray = ParticleEmitter & { carry: number; density: number; densest: number };

export type DustForce =
  | { kind: 'drag' | 'fluid'; by: number }
  | { kind: 'direct'; by: Vec3 }
  | { kind: 'attractor' | 'spring'; by: number; at: Vec3 }
  | { kind: 'vortex'; by: number; at: Vec3; axis: Vec3 }
  | { kind: 'turbulence'; by: Vec3; often: Vec4; layers: number; ratio: number };

interface DustLookBase {
  blend: 'add' | 'over';
  scaled: boolean;
  stretch: number;
  maps: (string | null)[];
}
export type DustLook = DustLookBase &
  (
    | {
        /** 一两层贴图乘遮罩 */
        kind: 'sprite';
        grid: number;
        /** 刚出来、中间和消失时的颜色 */
        colors: Vec4[];
        middle: number;
        tint: Vec4;
        ready: boolean;
        sharp: number;
        scales: [number, number][];
        speeds: [number, number][];
      }
    | {
        /** 立体贴图，厚度方向是活了多久 */
        kind: 'volume';
        colors: Vec4[];
        middle: number;
      }
    | {
        /** 按活了多久放的序列帧，按明暗上色 */
        kind: 'film';
        grid: number[];
        starts: number;
        looped: boolean;
        range: Vec4;
        glow: Vec4;
        opacity: number;
        colors?: Vec4[];
        middle?: number;
      }
  );

/** 摆好了不动的一颗；转角是度 */
export interface StillGrain {
  at: Vec3;
  size: number;
  spin: number;
  color: Vec4;
}

/** 一组老式粒子，在节点自己的坐标里运动 */
export interface EffectDust extends EffectPart {
  matrix: number[];
  /** 一颗的形状，写法同 `EffectMesh` */
  geometry: string | null;
  mesh: number;
  area: number;
  count: number;
  number: number;
  /** 换了就是从头再放一次 */
  round: number;
  /** 同时最多几颗 */
  most: number;
  sorted: boolean;
  ages: boolean;
  moves: boolean;
  forces: DustForce[];
  emitters: DustSource[];
  /** 消失时、活着时另外冒出来的 */
  death?: DustSource | DustSpray;
  along?: DustSource | DustSpray;
  still?: StillGrain[];
  looks: DustLook[];
}

/** 一组沿路线走的光点：空间站周围的小飞船，感染的船身上爬动的光 */
export interface EffectTraffic extends EffectPart {
  matrix: number[];
  /** 路线贴图，和每个点所在的模型、第几个网格；格式见 traffic.ts */
  routes: string;
  spots: string;
  mesh: number;
  /** 一个点的样子 */
  dot?: string;
  /** 每个点的颜色在这两种之间 */
  tints: [Vec3, Vec3];
  /** 再乘每个点自己的大小，是边长 */
  size: number;
  /** 每秒走几圈，再乘每个点自己的快慢 */
  speed: number;
  /** 每个点离路线的偏移乘多少倍 */
  spread: number;
  /** 最小也有离镜头多远的这个比例大 */
  least: number;
}

/** 受损星门周围的体积云，见 scripts/model-preview/cloud.mjs。云自己的坐标从 -0.5 到 0.5 */
export interface EffectCloud extends EffectPart {
  matrix: number[];
  /** 浓度和温度 */
  volumes: [string, string];
  /** 温度换成颜色 */
  ramp: string;
  density: number;
  /** 小于 0 的往回散射得多 */
  phase: number;
  steps: number;
  /** 温度先加第一个数、乘第二个数，再取第三个数的次方 */
  heat: Vec3;
  albedo: Vec3;
  lamps: { position: Vec3; radius: number; inner: number; color: Vec3 }[];
}

/** 解好的立体数据 */
export interface CloudVolume {
  size: Vec3;
  /** 每格两个数：浓度、温度 */
  cells: Uint8Array;
  shadeSize: Vec3;
  /** 从正上方到这里穿过了多厚的云 */
  shade: Uint8Array;
  thickest: number;
}

/** 烟和火花共用的贴图，横着排 8 张 */
export const PARTICLE_ATLAS = 'res:/fisfx/gpuparticles/systematlas.dds';

export interface EffectState {
  lights: EffectLight[];
  flares: EffectFlare[];
  meshes: EffectMesh[];
  emitters: ParticleEmitter[];
  beams: EffectBeam[];
  dust: EffectDust[];
  traffic: EffectTraffic[];
  clouds: EffectCloud[];
}

/** 刚打开时的灯光，每秒 `rate` 格：亮度，和离最后停下的角度 `last` 还差多少（弧度） */
export interface ModelIntro {
  rate: number;
  last: number;
  light: number[];
  turn: number[];
}

/** 跃迁的三段：展开、跃迁中、收回 */
export type WarpStage = 'toWarp' | 'warp' | 'toNormal';

/** 模型自带的骨骼动画。采样排在模型数据的最后，按片段、骨骼、格的顺序，每格是位置 3、旋转 4、缩放 3 */
export interface ModelRig {
  /** 只有炮台的安装位置带名称 */
  bones: {
    parent: number;
    name?: string;
    position: Vec3;
    rotation: Quat;
    scale?: Vec3;
    /** 模型没变形时这根骨骼的世界变换的逆；不写的照上面几项算 */
    inverse?: number[];
  }[];
  /** 模型和配方里的骨骼编号 → `bones` 里的第几根 */
  bindings: number[];
  /** 姿势 → 循环的一段，`normal>siege` 这样的是过渡；`layer` 始终叠加，机库门另算。见 rig.mjs */
  clips: Record<string, { duration: number; tracks: { bone: number; frames: number }[] }>;
  /** 刚打开时的姿势，不写的是 `normal` */
  start?: Pose;
}

/** 战术驱逐舰的三种模式：防御、推进、狙击 */
export type Stance = 'defense' | 'speed' | 'sniper';

/** 能选的姿势，按菜单里的顺序：收起、平时、启动、触发、会战、攻击、边会战边攻击、三种模式、开火 */
export const POSES = [
  'packed',
  'normal',
  'active',
  'trigger',
  'siege',
  'attack',
  'siegeAttack',
  'defense',
  'speed',
  'sniper',
  'fire',
] as const;
export type Pose = (typeof POSES)[number];

/** 星门和空间站的活动特效，按菜单里的顺序，见 scripts/model-preview/events.mjs */
export const EVENTS = [
  'corruption',
  'suppression',
  'disconnectedTriglavian',
  'disconnectedEmpire',
  'propaganda',
  'winterFireworks',
  'valentineFireworks',
] as const;
export type EventId = (typeof EVENTS)[number];

/** 附带的灯光和特效：交给 live.mjs 实时运行的那一份 */
export interface ModelEffects extends LiveInput {
  /** 能启动、关掉的星门 */
  gate: boolean;
  /** 配光曲线的路径 → 从光束中心到正后方的亮度 */
  profiles: Record<string, number[]>;
}

/** 信息窗口背景的一层，位置和大小是视线的正切值，见 scripts/model-preview/backdrop.mjs */
interface BackdropLayer {
  at: [number, number];
  size: number;
  color: Vec3;
}
export interface ModelBackdrop {
  logo?: BackdropLayer & { map: string };
  glow?: BackdropLayer;
}

/** 不开天空盒时映在船体上的星云，和灯光摆多远。见 scripts/model-preview/backdrop.mjs */
export interface ModelReflection {
  map: string;
  strength: number;
  /** 船体的半径，灯光的位置和范围都按它算 */
  radius: number;
}

/** 一个天空盒；没有星域在用的没有名称，只有文件名 `id` */
export interface ModelSky {
  path: string;
  id: string;
  kind: 'region' | 'wormhole' | 'abyssal' | 'other';
  names: Localized[];
}

/** 船上的一个安装位置：`locator_turret_3a` 是第 3 个高槽的第一门 */
export interface TurretMount {
  name: string;
  /** `locator_turret_` 这一段 */
  prefix: string;
  number: number;
  transform: number[];
}

/** 展示场景地面上的一层 */
export interface StageLayer {
  color: Vec4;
  map: string;
  /** 图案重复几次 */
  repeat: number;
  /** 从中间往外淡出 */
  fade: string;
}

/** 单独看一件装备时的场景：背景和带网格的地面 */
export interface ModelStage {
  sky: string;
  tint: Vec3;
  /** 映在装备上的环境 */
  reflection: string;
  size: number;
  plane: StageLayer;
  grid: StageLayer;
}

export interface ModelRecipe {
  geometry: {
    vertices: number;
    indices: number;
    areas: { start: number; count: number }[];
    /** 带着每个顶点烧到多少 */
    burnt?: boolean;
  };
  areas: HullArea[];
  energy: EnergyArea[];
  overlays: HullOverlay[];
  pattern: PatternLayer[];
  decals: HullDecal[];
  lights: HullLight[];
  banners: HullBanner[];
  hologram?: Hologram;
  engines?: HullEngines;
  effects: ModelEffects;
  intro?: ModelIntro;
  rig?: ModelRig;
  /** 不开星云时的背景；装备用 `stage` */
  backdrop?: ModelBackdrop;
  /** 装备没有 */
  reflection?: ModelReflection;
  stage?: ModelStage;
  /** 能装炮台的位置 */
  mounts: TurretMount[];
  /** 能打开哪些活动特效 */
  events: EventId[];
  /** 默认的星云背景，立方体贴图 */
  sky: string;
  /** 没登录时用的徽标；装备没有 */
  logos: Partial<Record<HullBanner['kind'], string>>;
}

export interface ModelData {
  recipe: ModelRecipe;
  /** 正在运行的特效 */
  live: Live;
  geometry: ArrayBuffer;
  /** 特效用的面片，键见 `meshKey` */
  shapes: Map<string, ArrayBuffer>;
  traffic: TrafficData;
  /** 体积云；没有的、没下载的是空的 */
  cloud?: CloudVolume;
  textures: Map<string, DdsImage>;
}

/** 按按钮才放的一段特效 */
export interface ShowData {
  live: Live;
  shapes: Map<string, ArrayBuffer>;
  /** 要用的贴图 */
  paths: string[];
  /** 放多少秒 */
  lasts: number;
}

/** 装在船上的一种炮台 */
export interface TurretData {
  recipe: Pick<ModelRecipe, 'geometry' | 'areas' | 'rig'> & {
    /** 装在哪种位置上，`locator_turret_` 这样的名称 */
    locator: string;
  };
  geometry: ArrayBuffer;
  textures: Map<string, DdsImage>;
}

/** 预览哪件物品 */
export interface ModelTarget {
  ship: number;
  skin?: number;
  /** 三级战略巡洋舰四个子系统位各用第几种外形，例如 `3122` */
  parts?: string;
  /** 打开的活动特效；这个模型没有的不起作用 */
  events?: EventId[];
}

/** 物品页预览什么。涂装许可证带着涂装；适用几艘船的，`ships` 是全部能选的 */
export interface ModelSubject {
  ships: { id: number; name?: Localized }[];
  skin?: number;
}

/** 三级战略巡洋舰能选的子系统 */
export interface ModelParts {
  slots: NonNullable<ModelSource['slots']>;
  /** 默认模型用的 */
  chosen: number[];
}

/** 有没有预览；只读很小的那份清单，读不到时当作没有 */
export const hasModel = async (typeID: number): Promise<boolean> => {
  if (!(await modelsReady())) return false;
  try {
    const { ids, licenses } = await loadModelTypes();
    return typeID in licenses || positionIn(ids, typeID) !== undefined;
  } catch (error) {
    console.error('[model preview] cannot read model-types.json, hiding the preview:', error);
    return false;
  }
};

/** 这个物品预览什么；没有预览时是 undefined */
export const modelSubject = async (typeID: number): Promise<ModelSubject | undefined> => {
  if (!(await hasModel(typeID))) return undefined;
  const skin = (await loadModelTypes()).licenses[typeID];
  if (skin === undefined) return { ships: [{ id: typeID }] };
  const { skins, ships: names } = await loadModelRecipes();
  const [, ships] = skins.find(([id]) => id === skin) ?? [];
  return ships && { skin, ships: ships.map((id) => ({ id, name: names[id] })) };
};

const sourceOf = async (ship: number): Promise<ModelSource> => {
  const model = sourceIn(await loadModelRecipes(), ship);
  if (!model) throw new Error(`no model: ${ship}`);
  return model;
};

/** 换上涂装和子系统，打开活动特效；没换涂装时用这艘船自己的材质 */
export function chosenOf(
  { look, skins }: ModelSource,
  { skin, parts, events }: ModelTarget,
): Chosen {
  const worn = skins.find(({ id }) => id === skin);
  if (skin && !worn) throw new Error(`no such SKIN: ${skin}`);
  return {
    look: worn?.look ?? look,
    parts: parts ? [...parts].map(Number) : undefined,
    ...(events && events.length > 0 && { events }),
  };
}

/** 要下载多少字节 */
export const modelSize = async (target: ModelTarget): Promise<number> => {
  const model = await sourceOf(target.ship);
  return decode('size', model, chosenOf(model, target));
};

/** 打开这个模型要下载的文件，都写成打开时用的同一个地址；模型在前，贴图在后 */
export const modelUrls = async (
  target: ModelTarget,
  size: ModelQuality['textures'],
): Promise<string[]> => {
  const model = await sourceOf(target.ship);
  const { files, recipe } = await decode('files', model, chosenOf(model, target));
  const most = textureLimit(recipe, size);
  const [models, textures] = [true, false].map((first) =>
    files.filter((path) => path.toLowerCase().endsWith('.gr2') === first),
  );
  const urls = await Promise.all(
    [...models!, ...textures!].map((path) => source.urlOf(path, most(path))),
  );
  return urls.filter((url) => url !== undefined);
};

/** 不是三级战略巡洋舰的没有 */
export const loadParts = async (ship: number): Promise<ModelParts | null> => {
  const model = await sourceOf(ship);
  return model.slots ? { slots: model.slots, chosen: await decode('parts', model) } : null;
};

/** 这艘船被击毁后的残骸；没有时是 undefined */
export const loadWreck = async (
  typeID: number,
): Promise<{ id: number; name: Localized } | undefined> =>
  wreckIn(await loadModelRecipes(), typeID);

/** 有的涂装用的势力配方已经不在客户端里，不列出来 */
export const loadSkins = async (ship: number): Promise<ModelSkin[]> => {
  const { skins } = await sourceOf(ship);
  const listed = await Promise.all(
    skins.map(
      ({ look }) =>
        !look.faction ||
        source.has(`res:/dx9/model/spaceobjectfactory/factions/${look.faction}.black`),
    ),
  );
  return skins.filter((_, index) => listed[index]);
};

export const loadSkies = async (): Promise<ModelSky[]> => {
  const [{ skies }, ...folders] = await Promise.all([
    loadModelRecipes(),
    ...SKY_FOLDERS.map(source.list),
  ]);
  return buildSkies(folders.flat(), skies);
};

/** @param max 只要不超过这么大的几级，256、512、1024 或 2048 */
export const loadTexture = async (
  path: string,
  signal?: AbortSignal,
  max?: number,
): Promise<DdsImage> => {
  const body = await source.read(path, signal, max);
  if (!body) throw new Error(`not in the client resource list: ${path}`);
  // 不压缩的、没有小图的，后端照原样给
  const small = max ? shrinkDds(body, max) : body;
  return parseDds(small.buffer as ArrayBuffer);
};

/** 特效用的面片；`key` 见 `meshKey` */
export const loadMesh = (key: string): Promise<ArrayBuffer> => {
  const [path, index] = key.split('#');
  return decode('mesh', path!, Number(index));
};

export const meshKey = ({ geometry, mesh }: Pick<EffectMeshBase, 'geometry' | 'mesh'>): string =>
  geometry ? `${geometry}#${mesh}` : '';

/** 画质里的贴图大小各是多少；“大”用客户端里最大的 */
const HULL_TEXTURE = { small: 512, medium: 1024, large: undefined } as const;

const areaTextures = (areas: { textures: TexturePaths }[]): string[] =>
  areas.flatMap((part) => Object.values(part.textures));

/** 每张贴图最多用多大的，不限的是 undefined。只管船体、涂装和贴花的；特效的本来就小 */
export const textureLimit = (
  { areas, decals, pattern }: Pick<ModelRecipe, 'areas' | 'decals' | 'pattern'>,
  size: ModelQuality['textures'],
): ((path: string) => number | undefined) => {
  const hull = new Set([
    ...areaTextures([...areas, ...decals]),
    ...pattern.map(({ texture }) => texture),
  ]);
  return (path) => (hull.has(path) ? HULL_TEXTURE[size] : undefined);
};

/** 特效要用的贴图 */
const effectTextures = (effects: EffectState): string[] => [
  ...effects.meshes.flatMap((item) =>
    item.kind === 'surface'
      ? (Object.values(item.textures) as string[])
      : item.kind === 'haze'
        ? []
        : item.maps.filter((path) => path !== null),
  ),
  ...effects.beams.flatMap(({ maps }) => maps.filter((path) => path !== null)),
  ...effects.dust.flatMap(({ looks }) =>
    looks.flatMap(({ maps }) => maps.filter((path) => path !== null)),
  ),
  ...effects.traffic.flatMap(({ dot }) => (dot ? [dot] : [])),
  ...(effects.emitters.length > 0 || effects.dust.some(({ death, along }) => death || along)
    ? [PARTICLE_ATLAS]
    : []),
];

/** 要用的贴图，同一张只取一次 */
export const texturePaths = (recipe: ModelRecipe, effects: EffectState): string[] => [
  ...new Set([
    ...[...recipe.areas, ...recipe.energy, ...recipe.overlays, ...recipe.decals].flatMap(
      (part) => Object.values(part.textures) as string[],
    ),
    ...recipe.pattern.map((layer) => layer.texture),
    ...(recipe.engines
      ? [recipe.engines.shapes, ...recipe.engines.gradients, recipe.engines.noise]
      : []),
    ...Object.values(recipe.logos),
    ...(recipe.hologram
      ? [recipe.hologram.noise, recipe.hologram.pulse, recipe.hologram.lines]
      : []),
    ...effectTextures(effects),
    ...(recipe.backdrop?.logo ? [recipe.backdrop.logo.map] : []),
    ...(recipe.reflection ? [recipe.reflection.map] : []),
    ...(recipe.stage
      ? [
          recipe.stage.sky,
          recipe.stage.reflection,
          ...[recipe.stage.plane, recipe.stage.grid].flatMap(({ map, fade }) => [map, fade]),
        ]
      : []),
    recipe.sky,
  ]),
];

/** 缺了就画不出来的贴图 */
const requiredTextures = ({ sky, engines, stage }: ModelRecipe): string[] => [
  sky,
  ...(engines ? [engines.shapes, ...engines.gradients, engines.noise] : []),
  ...(stage ? [stage.sky, stage.reflection] : []),
];

/** 客户端里没有的贴图先空着，不让整个模型打不开；`required` 里的除外 */
const loadTextures = async (
  paths: string[],
  required: string[] = [],
  signal?: AbortSignal,
  /** 这一张最多用多大的，见 `loadTexture`；不限的是 undefined */
  most: (path: string) => number | undefined = () => undefined,
): Promise<Map<string, DdsImage>> => {
  const loaded = await Promise.all(
    paths.map(async (path): Promise<[string, DdsImage] | undefined> => {
      if (!required.includes(path) && !(await source.has(path))) {
        console.error('[model preview] texture not in the client, drawing without it:', path);
        return undefined;
      }
      return [path, await loadTexture(path, signal, most(path))];
    }),
  );
  return new Map(loaded.filter((entry) => entry !== undefined));
};

/** 同一个文件只取一次；读不懂的不画，不影响模型 */
const loadEach = async <T>(
  keys: string[],
  read: (key: string) => Promise<T>,
): Promise<Map<string, T>> => {
  const loaded = await Promise.all(
    [...new Set(keys)].map(async (key): Promise<[string, T] | undefined> => {
      try {
        return [key, await read(key)];
      } catch (error) {
        console.error(
          '[model preview] cannot read the moving lights, drawing without them:',
          error,
        );
        return undefined;
      }
    }),
  );
  return new Map(loaded.filter((entry) => entry !== undefined));
};

const loadTraffic = async (
  { traffic: items }: EffectState,
  signal?: AbortSignal,
): Promise<TrafficData> => {
  const [routes, spots] = await Promise.all([
    loadEach(
      items.map((item) => item.routes),
      async (path) => {
        const body = await source.read(path, signal);
        if (!body) throw new Error(`not in the client resource list: ${path}`);
        return readRoutes(body);
      },
    ),
    loadEach(items.map(spotsKey), async (key) => {
      const [path, index] = key.split('#');
      return new Float32Array(await decode('spots', path!, Number(index)));
    }),
  ]);
  signal?.throwIfAborted();
  return { routes, spots };
};

/** 装备的模型文件；不是装在外面的装备、没有模型时是 undefined。同一种模型的装备文件相同 */
export const turretModel = async (typeID: number): Promise<string | undefined> =>
  modelIn(await loadModelRecipes(), typeID)?.turret;

/** 装在这艘船上的一种炮台，配色跟着船 */
export const loadTurret = async (typeID: number, target: ModelTarget): Promise<TurretData> => {
  const [turret, ship] = await Promise.all([sourceOf(typeID), sourceOf(target.ship)]);
  const { recipe, geometry } = await decode('turret', turret, ship, chosenOf(ship, target));
  return {
    recipe,
    geometry,
    textures: await loadTextures([...new Set(areaTextures(recipe.areas))]),
  };
};

/** 特效用的面片 */
const loadShapes = async ({ meshes, dust }: EffectState): Promise<Map<string, ArrayBuffer>> =>
  new Map(
    await Promise.all(
      [...new Set([...meshes, ...dust].map(meshKey))]
        .filter((key) => key)
        .map(async (key): Promise<[string, ArrayBuffer]> => [key, await loadMesh(key)]),
    ),
  );

/** 只有受损星门有。旧后端不转发 `.vta`，那时和下载失败一样不画云 */
const loadCloud = async ({ clouds: [cloud] }: EffectState): Promise<CloudVolume | undefined> =>
  cloud && decode('cloud', cloud.volumes).catch(() => undefined);

/**
 * @param size 船体、涂装和贴花用多大的贴图
 * @param clouds 要不要下载体积云
 */
export const loadModel = async (
  target: ModelTarget,
  signal?: AbortSignal,
  size: ModelQuality['textures'] = 'large',
  clouds = false,
): Promise<ModelData> => {
  const model = await sourceOf(target.ship);
  const [{ recipe, geometry }, { createLive }] = await Promise.all([
    decode('model', model, chosenOf(model, target)),
    import('../../../../../scripts/model-preview/live.mjs'),
  ]);
  signal?.throwIfAborted();
  // 清单从头到尾项数不变，藏着的也在里面，要下载什么都从这一份里找
  const live = createLive(recipe.effects);
  const effects = live.read();
  const textures = await loadTextures(
    texturePaths(recipe, effects),
    requiredTextures(recipe),
    signal,
    textureLimit(recipe, size),
  );
  const shapes = await loadShapes(effects);
  const traffic = await loadTraffic(effects, signal);
  const cloud = clouds ? await loadCloud(effects) : undefined;
  return { recipe, live, geometry, textures, shapes, traffic, cloud };
};

/** 按按钮才放的特效，见 shows.mjs；贴图按用的地方各自读成要的大小 */
export const loadShow = async (places: ShowPlace[], signal?: AbortSignal): Promise<ShowData> => {
  const [effects, { createLive }] = await Promise.all([
    decode('show', places),
    import('../../../../../scripts/model-preview/live.mjs'),
  ]);
  signal?.throwIfAborted();
  const live = createLive(effects);
  const all = live.read();
  return {
    live,
    shapes: await loadShapes(all),
    paths: [...new Set(effectTextures(all))],
    lasts: Math.max(...places.map(({ lasts }) => lasts)),
  };
};

export const loadShowTextures = (
  { paths }: ShowData,
  signal?: AbortSignal,
): Promise<Map<string, DdsImage>> => loadTextures(paths, [], signal);
