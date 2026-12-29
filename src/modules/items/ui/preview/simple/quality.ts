/** 地图上的模型在哪种画质、多大时用哪些文件（纯函数） */
import type { MapHull, MapLook } from '../../../../../../scripts/map-models/build.mjs';

export interface ModelQuality {
  detail: 'mid' | 'high';
  textures: 'small' | 'medium' | 'large';
  lights: boolean;
  particles: boolean;
  motion: boolean;
  /** 信息牌和海报 */
  boards: boolean;
  /** 泛光、光雾和空间站光片 */
  extras: boolean;
}

/** 最先下载的，几乎马上能看到 */
export const FIRST_TEXTURE = 256;
export const MOST_TEXTURE = { small: 256, medium: 1024, large: 2048 } as const;
/** 半径到了这么多实际像素，换更大的贴图 */
const TEXTURE_STEPS = [
  [1000, 2048],
  [500, 1024],
  [150, 512],
] as const;
/** 没有打包数据时，行星、恒星的贴图用这么大的 */
export const BALL_TEXTURE = 1024;
/** 半径不超过这么多实际像素的行星、恒星，256 的贴图和 1024 的看不出区别 */
const BALL_SMALL = 40;

/**
 * @param pixels 半径，屏幕的实际像素
 * @param side 客户端里最大的一张有多大
 */
export function textureSize(
  pixels: number,
  textures: ModelQuality['textures'],
  side = 2048,
): number {
  const wanted = TEXTURE_STEPS.find(([from]) => pixels >= from)?.[1] ?? FIRST_TEXTURE;
  return Math.max(FIRST_TEXTURE, Math.min(wanted, MOST_TEXTURE[textures], side));
}

export const ballTextureSize = (pixels: number, textures: ModelQuality['textures']): number => {
  if (pixels <= BALL_SMALL) return FIRST_TEXTURE;
  return textures === 'large' && pixels >= 1000 ? 2048 : BALL_TEXTURE;
};

/** 半径到了这么多像素才有灯光、粒子和动画 */
export const ALIVE_FROM = 100;
/** 特效的贴图最多用多大的 */
export const EFFECT_TEXTURE = 512;
/** 竖旗和海报 */
export const PICTURE_TEXTURE = 512;
/** 关掉动画时停在第几秒：一开始还没有粒子 */
export const STILL_AT = 20;
/** 再小就看不清牌子 */
export const BOARDS_FROM = 200;

export interface Wanted {
  mesh: string;
  texture: number;
  motion?: string;
  lights?: string;
  particles?: string;
  boards?: string;
  extras?: string;
}

/**
 * @param radius 画面上的半径，像素
 * @param flat 从正上方看，牌子只剩一条线
 */
export function wantedFor(
  { detail, textures, lights, particles, motion, boards, extras }: ModelQuality,
  { parts, side }: Pick<MapLook, 'parts' | 'side'>,
  hull: MapHull,
  radius: number,
  flat: boolean,
  ratio = 1,
): Wanted {
  const alive = radius >= ALIVE_FROM;
  return {
    mesh: hull[detail],
    texture: textureSize(radius * ratio, textures, side),
    motion: alive && motion ? hull.motion : undefined,
    lights: alive && lights ? parts.lights : undefined,
    particles: alive && particles ? parts.particles : undefined,
    boards: boards && !flat && radius >= BOARDS_FROM ? parts.boards : undefined,
    extras: alive && lights && extras ? parts.extras : undefined,
  };
}

/** 一个模型在这个设置下、这个大小时要哪些文件；贴图写成 `路径@大小` */
export function filesFor(
  quality: ModelQuality,
  look: Pick<MapLook, 'areas' | 'parts' | 'side'>,
  hull: MapHull,
  radius: number,
  flat: boolean,
): string[] {
  const { mesh, texture, ...parts } = wantedFor(quality, look, hull, radius, flat);
  const textures = new Set(look.areas.flatMap((area) => Object.values(area.textures)));
  return [
    mesh,
    ...Object.values(parts).filter((file) => file !== undefined),
    ...[...textures].map((path) => `${path}@${texture}`),
  ];
}
