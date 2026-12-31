/** 连线的颜色和粗细（纯函数），星图和星系里面共用 */
import { Color } from 'three';

/** 行星轨道，和没有别的颜色的连线 */
const PLAIN = { rgb: [150, 165, 190], alpha: 0.38, width: 1 } as const;
export const PLAIN_LINE = `rgba(${PLAIN.rgb.join(', ')}, ${PLAIN.alpha})`;
/** 星图上选中的星系，它的连线有多宽 */
const STAR_WIDTH = 1.6;

const WHITE = new Color('#ffffff');
/** 路线上的亮光：路线的颜色向白色混 */
export const brighten = (color: Color): Color => color.clone().lerp(WHITE, 0.75);
const hex = (color: Color) => `#${color.getHexString()}`;
export const brightOf = (color: string): string => hex(brighten(new Color(color)));
/** 变暗；和星图上堵门的明暗一样算 */
export const dimmed = (color: string, glow: number): string =>
  hex(new Color(color).multiplyScalar(glow));

export interface LineLook {
  width: number;
  /** 两头的颜色 */
  colors: [string, string];
  /** 实线和虚线各多浓，0 到 1 */
  solid: number;
  dashed: number;
}

/** 普通的星门连线。`plain`：0 是星图上的样子，1 是白色细线，过渡时在中间 */
export function lineLook(
  colors: readonly [string, string],
  crosses: boolean,
  plain: number,
): LineLook {
  const mix = (from: number, to: number) => from + (to - from) * plain;
  const tint = (color: string) => {
    const value = new Color(color).getHex();
    const parts = [value >> 16, (value >> 8) & 255, value & 255];
    const rgb = parts.map((part, i) => Math.round(mix(part, PLAIN.rgb[i]!)));
    return `rgba(${rgb.join(', ')}, ${mix(1, PLAIN.alpha)})`;
  };
  return {
    width: mix(STAR_WIDTH, PLAIN.width),
    colors: [tint(colors[0]), tint(colors[1])],
    solid: crosses ? plain : 1,
    dashed: crosses ? 1 - plain : 0,
  };
}
