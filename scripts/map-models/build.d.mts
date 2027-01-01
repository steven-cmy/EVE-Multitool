import type { PackedHead } from './packed.mjs';

interface Entry {
  file: string;
  size: number;
  packed: number;
}

type Vec3 = [number, number, number];

/** 一个分区怎么上色；只有画的时候要的 */
export interface MapArea {
  index: number;
  count: number;
  /** 有镂空 */
  clip?: boolean;
  materials: { diffuse: Vec3; fresnel: Vec3 }[];
  glow: Vec3;
  textures: Partial<Record<'albedo' | 'normal' | 'material' | 'glow' | 'cutout', string>>;
}
/** 值是 files/ 里的文件名 */
export interface MapHull {
  high: string;
  mid: string;
  motion?: string;
  /** 最远的一点离原点多远（米） */
  reach: number;
  source: string;
}
export interface MapLook {
  hull: string;
  areas: MapArea[];
  /** 最大的一张贴图多大 */
  side: number;
  parts: { lights?: string; particles?: string; boards?: string; extras?: string };
}
export interface MapBall {
  kind: 'height' | 'lava' | 'bands' | 'star';
  tints: Vec3[];
  /** 只有恒星有：表面和颜色条 */
  map?: string;
  ramp?: string;
  source: string;
}
export interface MapPackIndex {
  client: string;
  generator: string;
  hulls: Record<string, MapHull>;
  looks: Record<number, MapLook>;
  balls: Record<number, MapBall>;
  /** 牌子上的图；`raw` 是 R、G、B、A 的像素 */
  signs?: Record<string, { file: string; kind: 'raw' | 'png'; width?: number; height?: number }>;
  /** 每座空间站自己的外观，只有和物品类型不同的 */
  stations: { source: string; looks: Record<number, number> };
}
/** dungeons.json：只有副本地图用的；星系内地图也用的在 index.json 里 */
export type DungeonPackIndex = Pick<MapPackIndex, 'client' | 'generator' | 'hulls' | 'looks'>;
/** 网格文件的头 */
export interface MeshHead extends PackedHead {
  areas: { start: number; count: number }[];
  rig?: { bones: RestBone[]; bindings: number[] };
}
export interface RestBone {
  parent: number;
  position: Vec3;
  rotation: [number, number, number, number];
  scale: Vec3;
  inverse: number[];
}
/** 动画文件的头：只有平时那一段 */
export interface MotionHead {
  clips: Record<string, { duration: number; tracks: { bone: number; frames: number }[] }>;
}

export const PACK_TABLES: string[];
export const ROCKS: number[];
/** 见 build.mjs；资源、表格和解码由调用的一方给 */
export function buildPack(tools: {
  resources: {
    build(): Promise<string>;
    entry(name: string): Promise<Entry | undefined>;
    read(name: string): Promise<Uint8Array | undefined>;
  };
  tables(): Promise<Record<string, unknown[]>>;
  /** 副本里的摆放物用到的外观 */
  dungeons?: readonly number[];
  out: string;
  generator: string;
  log(message: string): void;
  /** 测试用的假解码器 */
  decoders?: object;
}): Promise<'unchanged' | 'packed'>;
